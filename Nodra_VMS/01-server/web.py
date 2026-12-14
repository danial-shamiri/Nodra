"""Browser HTTP interface and access control."""

import json
import logging
import ipaddress
import re
import secrets
import psycopg
import ssl
import struct
import subprocess
import threading
import time
from contextlib import contextmanager
from functools import lru_cache
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib import parse
from zipfile import ZipFile

import mfa
import backups
import health
import live_mp4
import yolo
from integrations import discover, recorder_disks, rtsp_path, uri
from media import LIVE_INPUT, archive_path, export_job, ingest, kill, media_slots
from security import (
    MANAGED_ROLES,
    PASSWORD_ROUNDS,
    ROLES,
    SESSION_SECONDS,
    UserError,
    allow_login,
    check_password,
    clear_login_attempts,
    create_session,
    field,
    hashpw,
    password_slots,
    protect,
    require,
    revoke_session,
    revoke_user,
    session_user,
)
from settings import (
    BIND,
    DATA,
    FF,
    HIDE,
    HOSTS,
    LOCAL,
    PORT,
    PUBLIC,
    SCHEME,
    log,
    recent_logs,
    tls_context,
)
from storage import audit, camera, db, rows

PUBLIC_FILES = {
    "/application.js": ("application.js", "application/javascript; charset=utf-8"),
    "/dashboard.js": ("dashboard.js", "application/javascript; charset=utf-8"),
    "/application.css": ("application.css", "text/css; charset=utf-8"),
    "/login.js": ("login.js", "application/javascript; charset=utf-8"),
    "/language.js": ("language.js", "application/javascript; charset=utf-8"),
    "/brand.png": ("brand.png", "image/png"),
    "/login-camera.webp": ("login-camera.webp", "image/webp"),
}
MAP_MODELS = {
    "factory": PUBLIC.parent / "06-design" / "nodra-factory.png",
    **{
        str(floors): PUBLIC.parent / "06-design" / "model-01" / f"nodra-{floors:02}.png"
        for floors in range(1, 11)
    },
}
for model, asset in MAP_MODELS.items():
    PUBLIC_FILES[f"/map-model-{model}.png"] = (asset, "image/png")
CACHE_ATLAS = "iran-counties.pack"
ASSET_REFERENCE = re.compile(rb'(src|href)="(/[^"?#]+)"')
MAX_REPLAY_SECONDS = 2 * 24 * 60 * 60


def file_version(info):
    return f"{info.st_mtime_ns:x}-{info.st_size:x}"


def cache_policy(scope, revision, query):
    if query.get("v") == [revision]:
        return f"{scope}, max-age=31536000, immutable"
    return f"{scope}, no-cache"


@lru_cache(maxsize=2)
def atlas_members(path, revision):
    with ZipFile(path) as atlas:
        return frozenset(atlas.namelist())

# Keep the first source frame in each 1/30-second timestamp interval.
LIVE_FILTER = (
    "select='isnan(prev_selected_t)+"
    "gt(floor(t*30+0.001),floor(prev_selected_t*30+0.001))',"
    "scale=w='min(iw,800)':h=-2"
)


wall_sessions = {}
wall_lock = threading.Lock()
disk_check_slots = threading.BoundedSemaphore(4)


class Web(BaseHTTPRequestHandler):
    server_version = "Nodra VMS"
    sys_version = ""
    disable_nagle_algorithm = True

    def log_message(self, *a):
        pass

    def end_headers(self, cache_control="no-store"):
        self.send_header("Cache-Control", cache_control)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; "
            "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
        )
        super().end_headers()

    def session_key(self):
        cookies = SimpleCookie()
        try:
            cookies.load(self.headers.get("Cookie", ""))
        except CookieError:
            return ""
        return cookies["sess"].value if "sess" in cookies else ""

    @staticmethod
    def session_cookie(key, age):
        secure = "; Secure" if SCHEME == "https" else ""
        return f"sess={key}; Max-Age={age}; HttpOnly; SameSite=Strict; Path=/{secure}"

    def send_response(self, status, message=None):
        path = self.path.split("?", 1)[0]
        if (
            path.startswith("/api/")
            and path not in ["/api/session", "/api/state", "/api/logs"]
            and (path != "/api/healthcheck" or self.command == "POST")
        ) or status >= 400:
            route = path if re.fullmatch(r"/api/[a-z]+", path) else "(other)"
            level = logging.WARNING if status >= 400 else logging.INFO
            log.log(level, "%s %s → %s", self.command, route, status)
        super().send_response(status, message)

    def reply(self, obj, status=200, cookie=None):
        data = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def user(self):
        return session_user(self.session_key())

    def send_cache_metadata(self, etag, vary=None):
        self.send_header("ETag", etag)
        if vary:
            self.send_header("Vary", vary)

    def cached(self, etag, policy, vary=None):
        validators = self.headers.get("If-None-Match", "").split(",")
        if not any(value.strip().removeprefix("W/") in ("*", etag.removeprefix("W/")) for value in validators):
            return False
        self.send_response(304)
        self.send_cache_metadata(etag, vary)
        self.end_headers(policy)
        return True

    def page(self, filename):
        def version_asset(match):
            attribute, path = match.groups()
            asset = PUBLIC_FILES.get(path.decode("utf-8"))
            if not asset:
                return match.group()
            try:
                version = file_version((PUBLIC / asset[0]).stat()).encode("ascii")
            except FileNotFoundError:
                return match.group()
            reference = attribute + b'="' + path + b"?v=" + version + b'"'
            if path == b"/dashboard.js":
                try:
                    atlas_version = file_version((PUBLIC / CACHE_ATLAS).stat()).encode("ascii")
                except FileNotFoundError:
                    return reference
                reference += b' data-atlas-version="' + atlas_version + b'"'
            return reference

        data = ASSET_REFERENCE.sub(version_asset, (PUBLIC / filename).read_bytes())
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def file(self, p, mime, asset_query=None):
        info = p.stat()
        size = info.st_size
        start = 0
        end = size - 1
        match = re.fullmatch(r"bytes=(\d{1,20})-(\d{0,20})", self.headers.get("Range", ""))
        policy = "no-store"
        etag = None
        if asset_query is not None and not match:
            revision = file_version(info)
            policy = cache_policy("public", revision, asset_query)
            etag = f'W/"{revision}"'
            if self.cached(etag, policy):
                return
        if match:
            start = int(match[1])
            end = min(int(match[2]) if match[2] else end, end)
            if start > end:
                return self.reply({}, 416)
        self.send_response(206 if match else 200)
        self.send_header("Content-Type", mime)
        self.send_header("Accept-Ranges", "bytes")
        if etag:
            self.send_cache_metadata(etag)
        if match:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers(policy)
        with p.open("rb") as f:
            f.seek(start)
            remaining = end - start + 1
            while remaining:
                chunk = f.read(min(65536, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)

    def handle_api(self, post):
        parsed = parse.urlsplit(self.path)
        route = parsed.path
        q = parse.parse_qs(parsed.query)
        host = self.headers.get("Host")
        if host not in HOSTS or parsed.netloc or parsed.scheme:
            return self.reply({}, 403)
        if not post and route in PUBLIC_FILES:
            name, mime = PUBLIC_FILES[route]
            return self.file(PUBLIC / name, mime, q)
        if post:
            origin = f"{SCHEME}://{host}"
            if (
                self.headers.get("Content-Type", "").split(";")[0] != "application/json"
                or self.headers.get("Origin") != origin
            ):
                return self.reply({}, 403)
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length < 64000 or self.headers.get("Transfer-Encoding"):
                return self.reply({}, 400)
            d = json.loads(self.rfile.read(length))
            if not isinstance(d, dict):
                return self.reply({}, 400)
        else:
            d = {}
        with db() as c:
            user = self.user()
            if user:
                account = c.execute("SELECT u.*,m.generation FROM users u JOIN user_mfa m ON m.user_id=u.id AND m.secret IS NOT NULL WHERE u.name=%s", (user["name"],)).fetchone()
                if not account or account["generation"] != user.get("mfa_generation") or account["role"] != user["role"] or account["salt"] != user.get("credential"):
                    revoke_session(self.session_key())
                    user = None
            pending = bool(
                user and (account["must_change_password"] or user.get("must_change_password"))
            )
            if not user and (route.startswith("/api/mfa/") or route in ("/api/session", "/api/password", "/api/logout")):
                challenge = mfa.challenge(c, self.session_key())
                if route == "/api/session" and challenge and not post:
                    return self.reply({"user":None,"setup":False,"phase":challenge["phase"],"must_change_password":challenge["phase"]=="password"})
                if route.startswith("/api/mfa/") or (post and challenge):
                    action = route.rsplit("/",1)[-1]
                    if post or action == "status":
                        return mfa.process(self,c,challenge,"cancel" if action=="logout" else action,d)
                    return self.reply({},405)
            if route == "/" and not post:
                page = "index.html" if user and not pending else "login.html"
                return self.page(page)
            if route == "/api/session" and not post:
                return self.reply(
                    {
                        "user": {key: user[key] for key in ("name", "role")} if user else None,
                        "must_change_password": pending,
                        "mfa": bool(user and not pending),
                        "setup": LOCAL and not c.execute("SELECT 1 FROM users LIMIT 1").fetchone(),
                    }
                )
            if post and route in ("/api/setup", "/api/login"):
                return self.authenticate(c, route, d)
            if not user:
                return self.reply({"error": "ابتدا وارد شوید"}, 401)
            if route == "/api/logout" and post:
                revoke_session(self.session_key())
                return self.reply({}, cookie=self.session_cookie("", 0))
            if pending:
                if route == "/api/password" and post and account["must_change_password"]:
                    return self.change_initial_password(c, account, d)
                return self.reply({"error": "ابتدا رمز عبور خود را تغییر دهید."}, 403)
            if route == "/api/change-password" and post:
                return self.change_account_password(c, account, d)
            if route == "/api/counties" and not post:
                record = q.get("id", ["index"])[0]
                if record != "index" and not re.fullmatch(r"[0-9]{1,4}", record):
                    return self.reply({}, 404)
                try:
                    atlas_path = PUBLIC / CACHE_ATLAS
                    revision = file_version(atlas_path.stat())
                    member = record + ".json"
                    if member not in atlas_members(atlas_path, revision):
                        return self.reply({}, 404)
                    policy = cache_policy("private", revision, q)
                    etag = f'W/"{revision}-{record}"'
                    if self.cached(etag, policy, "Cookie"):
                        return
                    with ZipFile(atlas_path) as atlas:
                        data = atlas.read(member)
                except (FileNotFoundError, KeyError):
                    return self.reply({}, 404)
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.send_cache_metadata(etag, "Cookie")
                self.end_headers(policy)
                self.wfile.write(data)
                return
            if route == "/api/account/mfa/regenerate" and post:
                return mfa.regenerate(self,c,account,d)
            if route == "/api/admin/mfa":
                return mfa.administration(self,c,account,post,d,q)
            role = user["role"]
            if route == "/api/backups/folders" and post:
                if role != "superadmin":
                    return self.reply({}, 403)
                if d.get("native") is True:
                    same_host = self.client_address[0] == self.connection.getsockname()[0]
                    return self.reply(backups.native_folder() if same_host else {"native": False})
                target = d.get("path", "")
                require(isinstance(target, str), "مسیر کامل پوشه را وارد کنید.")
                return self.reply(backups.local_folders(target.strip()))
            if route == "/api/backups":
                if role != "superadmin":
                    return self.reply({}, 403)
                if not post:
                    return self.reply(backups.history())
                target = d.get("path", "")
                require(isinstance(target, str), "مسیر کامل پوشه را وارد کنید.")
                job = backups.start(d.get("kind"), target.strip(), user["name"])
                audit(c, user["name"], "شروع پشتیبان‌گیری پایگاه داده")
                return self.reply(job, 202)
            admin = role in MANAGED_ROLES
            if route == "/api/yolo":
                if not admin:
                    return self.reply({"error": "دسترسی کافی ندارید"}, 403)
                if post:
                    yolo.configure(c, d.get("channels"))
                    audit(c, user["name"], "تغییر دوربین‌های تحلیل YOLO")
                    c.commit()
                return self.reply(yolo.analysis.report(c))
            can_export = admin or role == "operator"
            if (
                (route == "/api/logs" and role != "superadmin")
                or (
                    route
                    in (
                        "/api/healthcheck",
                        "/api/channelcheck",
                        "/api/user",
                        "/api/role",
                        "/api/audit",
                        "/api/device",
                        "/api/test",
                        "/api/diskhealth",
                        "/api/map-layout",
                        "/api/remove",
                        "/api/rename",
                        "/api/ack",
                    )
                    and not admin
                )
                or (route in ("/api/clip", "/api/export", "/api/case") and not can_export)
            ):
                return self.reply({"error": "دسترسی کافی ندارید"}, 403)
            if route == "/api/map-layout" and post:
                items = d.get("items")
                require(isinstance(items, list) and len(items) <= 200, "حداکثر ۲۰۰ سازه مجاز است.")
                require(type(d.get("revision")) is int, "نسخه نقشه نامعتبر است.")
                device_ids = {row["id"] for row in c.execute("SELECT id FROM devices")}
                assigned = set()
                for item in items:
                    require(
                        isinstance(item, dict) and set(item) == {"model", "x", "z", "name", "recorders"}
                        and isinstance(item["model"], str) and item["model"] in MAP_MODELS
                        and isinstance(item["name"], str) and 0 < len(item["name"].strip()) <= 80
                        and isinstance(item["recorders"], list)
                        and all(type(item[key]) in (int, float) and -4 <= item[key] <= 4
                                for key in ("x", "z")),
                        "مشخصات سازه نامعتبر است.",
                    )
                    item["name"] = item["name"].strip()
                    for recorder in item["recorders"]:
                        require(type(recorder) is int and recorder in device_ids and recorder not in assigned,
                                "رکوردر نامعتبر یا تکراری است.")
                        assigned.add(recorder)
                saved = c.execute(
                    "UPDATE dashboard_map SET items=%s::jsonb, revision=revision+1 "
                    "WHERE id=1 AND revision=%s RETURNING revision, items",
                    (json.dumps(items), d["revision"]),
                ).fetchone()
                if not saved:
                    return self.reply({"error": "نقشه تغییر کرده است. صفحه را تازه کنید."}, 409)
                audit(c, user["name"], "ذخیرهٔ نقشه")
                c.commit()
                return self.reply(dict(saved))
            if route == "/api/diskhealth":
                if not post:
                    return self.reply({}, 405)
                device = c.execute(
                    "SELECT ip, port, scheme, username, secret FROM devices WHERE id=%s",
                    (int(d["id"]),),
                ).fetchone()
                require(device, "رکوردر یافت نشد")
                c.commit()
                if not disk_check_slots.acquire(blocking=False):
                    return self.reply({"error": "ظرفیت بررسی هارد پر است. کمی بعد دوباره تلاش کنید."}, 429)
                try:
                    return self.reply(recorder_disks(device, protect(device["secret"], True)))
                finally:
                    disk_check_slots.release()
            if route == "/api/channelcheck" and post:
                channel = camera(int(d["id"]))
                checked_at = time.time()
                ping = health.ping_camera(channel["camera_ip"]) if channel["camera_ip"] else ""
                if ping:
                    health.save_ping({channel["camera_ip"]: ping}, checked_at)
                return self.reply(
                    {"ping": ping, "video": health.check_video(channel["channel_id"]) or "skipped"}
                )
            if route == "/api/logs" and not post:
                return self.reply({"entries": recent_logs()})
            if route == "/api/audit" and not post:
                return self.reply({"entries": rows(c, "SELECT * FROM audit ORDER BY id DESC LIMIT 50")})
            if route == "/api/healthcheck":
                if post:
                    health.start_manual_check()
                return self.reply({"check": health.manual_snapshot()})
            if route == "/api/state" and not post:
                channels = rows(
                    c,
                    """SELECT channels.id, device, name, (length(sub_path)>0) AS has_sub, camera_ip,
                       CASE WHEN ping_ip=camera_ip THEN COALESCE(ping_status,'') ELSE '' END AS ping_status,
                       CASE WHEN mac_ip=camera_ip THEN COALESCE(camera_mac,'') ELSE '' END AS camera_mac,
                       CASE WHEN video_ip=camera_ip AND video_path=path AND video_sub_path=sub_path
                            THEN COALESCE(video_status,'') ELSE '' END AS video_status
                       FROM channels LEFT JOIN channel_monitoring ON channel_id=channels.id
                       ORDER BY channels.id""",
                )
                for channel in channels:
                    if not admin:
                        channel["camera_ip"] = channel["camera_mac"] = ""
                return self.reply(
                    {
                        "mapLayout": dict(c.execute("SELECT revision, items FROM dashboard_map WHERE id=1").fetchone()),
                        "devices": rows(
                            c,
                            "SELECT id,name,site,kind,"
                            + (
                                "ip,port,rtsp,scheme,username,path,archive,sub_path"
                                if admin
                                else "'' AS ip"
                            )
                            + " FROM devices",
                        ),
                        "channels": channels,
                        "events": rows(c, "SELECT * FROM events ORDER BY id DESC LIMIT 200")
                        if admin
                        else [],
                        "cases": rows(c, "SELECT * FROM cases ORDER BY id DESC") if can_export else [],
                        "clips": rows(c, "SELECT * FROM clips ORDER BY id DESC") if can_export else [],
                        "users": rows(c, "SELECT name,role FROM users") if admin else [],
                    }
                )
            if route == "/api/live" and not post:
                mode = q.get("stream", ["auto"])[0]
                require(mode in ("auto", "main", "sub"), "نوع جریان نامعتبر است")
                return self.live(camera(int(q["id"][0])), mode)
            if route == "/api/wall" and not post:
                feeds = q.get("feed", [])
                require(1 <= len(feeds) <= 25, "تعداد تصاویر نامعتبر است")
                channels = {}
                for default_index, feed in enumerate(feeds):
                    parts = feed.split(":")
                    if len(parts) == 3:
                        index, channel, mode = parts
                    else:
                        (channel, mode), index = parts, default_index
                    index = int(index)
                    require(0 <= index < 25 and mode in ("main", "sub"), "جریان نامعتبر است")
                    channels[index] = (index, camera(int(channel)), mode)
                wall_id = q.get("wall", [""])[0]
                require(
                    not wall_id or re.fullmatch(r"[a-f0-9-]{36}", wall_id), "شناسهٔ دیوار نامعتبر است"
                )
                prefer_mp4 = q.get("format", ["jpeg"])[0] == "mp4"
                return self.wall(channels, wall_id, q.get("dense", ["0"])[0] == "1", prefer_mp4)
            if route == "/api/wallslot" and post:
                index, key = int(d["index"]), int(d["key"])
                mode = d["mode"]
                stream_format = d.get("format", "")
                require(
                    0 <= index < 25
                    and 0 <= key < 65535
                    and mode in ("main", "sub")
                    and stream_format in ("", "mp4", "jpeg"),
                    "جریان نامعتبر است",
                )
                with wall_lock:
                    replace = wall_sessions.get((self.session_key(), d["wall"]))
                if replace is None:
                    return self.reply({}, 404)
                replace(index, key, camera(int(d["channel"])), mode, stream_format)
                return self.reply({})
            if route == "/api/replay" and not post:
                start = int(q["start"][0])
                end = int(q["end"][0])
                duration = end - start
                require(1 <= duration <= MAX_REPLAY_SECONDS, "بازهٔ بازپخش باید بین یک ثانیه و ۲ روز باشد.")
                dev = camera(int(q["id"][0]))
                return self.replay(uri(dev, archive_path(dev, start, end)), duration)
            if route == "/api/clip" and not post:
                n = int(q["id"][0])
                require(
                    c.execute("SELECT id FROM clips WHERE id=%s AND state='آماده'", (n,)).fetchone(),
                    "فایل آماده نیست",
                )
                return self.file(DATA / (str(n) + ".mp4"), "video/mp4")
            if not post:
                return self.reply({}, 404)
            if route in ("/api/user", "/api/role"):
                c.execute("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE")
                current = c.execute("SELECT role FROM users WHERE name=%s", (user["name"],)).fetchone()
                allowed = (
                    MANAGED_ROLES.get(current["role"], ()) if current and current["role"] == role else ()
                )
                desired = field(d, "role")
                if desired not in ROLES:
                    raise UserError("نقش انتخابی معتبر نیست")
                if desired not in allowed:
                    return self.reply({"error": "دسترسی کافی ندارید"}, 403)
            if route == "/api/user":
                self.adduser(
                    c,
                    field(d, "name"),
                    field(d, "password"),
                    desired,
                    d.get("must_change_password") is True,
                )
            elif route == "/api/remove":
                n = int(d["id"])
                c.execute("DELETE FROM channels WHERE device=%s", (n,))
                c.execute("DELETE FROM devices WHERE id=%s", (n,))
            elif route == "/api/rename":
                c.execute("UPDATE channels SET name=%s WHERE id=%s", (field(d, "name"), int(d["id"])))
            elif route == "/api/role":
                name = field(d, "name")
                target = c.execute("SELECT role FROM users WHERE name=%s", (name,)).fetchone()
                require(target and name != user["name"], "کاربر انتخابی معتبر نیست")
                if target["role"] not in allowed:
                    return self.reply({"error": "دسترسی کافی ندارید"}, 403)
                if target["role"] == desired:
                    return self.reply({"ok": True})
                c.execute("UPDATE users SET role=%s WHERE name=%s", (desired, name))
            elif route == "/api/device":
                ip = str(ipaddress.ip_address(field(d, "ip")))
                port = int(d["port"])
                rtsp = int(d["rtsp"])
                require(
                    0 < port < 65536
                    and 0 < rtsp < 65536
                    and d["scheme"] in ["http", "https"]
                    and d["kind"] in ["ONVIF", "RTSP"],
                    "تنظیمات اتصال نامعتبر است",
                )
                manual = rtsp_path(d["path"]) if d["kind"] == "RTSP" else ""
                sub_path = d.get("sub_path", "").strip() if manual else ""
                if sub_path:
                    rtsp_path(sub_path)
                vals = [
                    field(d, "name"),
                    field(d, "site"),
                    ip,
                    port,
                    rtsp,
                    d["scheme"],
                    field(d, "username"),
                    d["kind"],
                    manual,
                    d.get("archive", ""),
                ]
                if vals[-1]:
                    rtsp_path(vals[-1])
                n = int(d.get("id") or 0)
                previous = None
                if n:
                    previous = c.execute(
                        "SELECT path,sub_path FROM devices WHERE id=%s", (n,)
                    ).fetchone()
                    require(previous, "رکوردر یافت نشد")
                    c.execute(
                        "UPDATE devices SET name=%s,site=%s,ip=%s,port=%s,rtsp=%s,scheme=%s,username=%s,kind=%s,path=%s,archive=%s WHERE id=%s",
                        (*vals, n),
                    )
                    if d.get("password"):
                        c.execute(
                            "UPDATE devices SET secret=%s WHERE id=%s", (protect(d["password"]), n)
                        )
                else:
                    n = c.execute(
                        "INSERT INTO devices(name,site,ip,port,rtsp,scheme,username,kind,path,archive,secret) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id",
                        (*vals, protect(field(d, "password"))),
                    ).fetchone()["id"]
                c.execute("UPDATE devices SET sub_path=%s WHERE id=%s", (sub_path, n))
                if manual:
                    count = int(d.get("count", 1))
                    require(
                        1 <= count <= 128 and (count == 1 or "{n}" in manual),
                        "برای چند کانال از {n} در مسیر استفاده کنید",
                    )
                    require(
                        count == 1 or not sub_path or "{n}" in sub_path,
                        "برای چند کانال، مسیر Sub Stream باید شامل {n} باشد.",
                    )
                    for i in range(1, count + 1):
                        token = "manual-" + str(i)
                        c.execute(
                            """INSERT INTO channels(device,token,name,path,sub_path) VALUES(%s,%s,%s,%s,%s)
                                  ON CONFLICT(device,token) DO UPDATE SET
                                  path=CASE WHEN %s THEN channels.path ELSE excluded.path END,
                                  sub_path=CASE WHEN %s THEN channels.sub_path ELSE excluded.sub_path END""",
                            (
                                n,
                                token,
                                vals[0] + " · " + str(i),
                                manual.replace("{n}", str(i)),
                                sub_path.replace("{n}", str(i)),
                                bool(previous and previous["path"] == manual),
                                bool(previous and previous["sub_path"] == sub_path),
                            ),
                        )
                    c.execute(
                        "DELETE FROM channels WHERE device=%s AND (token NOT LIKE 'manual-%%' OR CAST(substr(token,8) AS INTEGER)>%s)",
                        (n, count),
                    )
                else:
                    c.execute("DELETE FROM channels WHERE device=%s AND token LIKE 'manual-%%'", (n,))
            elif route == "/api/test":
                n = int(d["id"])
                r = c.execute("SELECT * FROM devices WHERE id=%s", (n,)).fetchone()
                require(r, "رکوردر یافت نشد")
                try:
                    if r["kind"] == "ONVIF":
                        channels = discover(r, protect(r["secret"], True))
                        for tok, name, path, sub_path, camera_ip in channels:
                            c.execute(
                                "INSERT INTO channels(device,token,name,path,sub_path,camera_ip) VALUES(%s,%s,%s,%s,%s,%s) ON CONFLICT(device,token) DO UPDATE SET path=excluded.path,sub_path=excluded.sub_path,camera_ip=excluded.camera_ip",
                                (n, tok, name, path, sub_path, camera_ip),
                            )
                        current = {v[0] for v in channels}
                        for old in c.execute(
                            "SELECT token FROM channels WHERE device=%s", (n,)
                        ).fetchall():
                            if old["token"] not in current:
                                c.execute(
                                    "DELETE FROM channels WHERE device=%s AND token=%s",
                                    (n, old["token"]),
                                )
                    else:
                        self.probe(r, r["path"])
                        if r["sub_path"] and r["sub_path"] != r["path"]:
                            self.probe(r, r["sub_path"])
                except Exception:
                    c.execute("INSERT INTO events(msg) VALUES(%s)", ("خطای اتصال به " + r["name"],))
                    c.commit()
                    raise UserError(
                        "اتصال تأیید نشد. IP، پورت، حساب رکوردر، مسیر و فعال بودن پروتکل را بررسی کنید."
                    )
                c.execute("INSERT INTO events(msg) VALUES(%s)", ("تأیید اتصال " + r["name"],))
            elif route == "/api/case":
                c.execute(
                    "INSERT INTO cases(name,note) VALUES(%s,%s)",
                    (field(d, "name"), str(d.get("note", ""))[:3000]),
                )
            elif route == "/api/ack":
                c.execute("UPDATE events SET ack=1 WHERE id=%s", (int(d["id"]),))
            elif route == "/api/export":
                start = int(d["start"])
                end = int(d["end"])
                duration = end - start
                require(1 <= duration <= 1800, "بازه باید بین یک ثانیه و ۳۰ دقیقه باشد")
                case = int(d.get("case_id") or 0)
                require(
                    not case or c.execute("SELECT id FROM cases WHERE id=%s", (case,)).fetchone(),
                    "پرونده یافت نشد",
                )
                try:
                    channel = int(d["channel"])
                except (TypeError, ValueError):
                    raise UserError("یک کانال ثبت‌شده را انتخاب کنید") from None
                dev = camera(channel)
                source = uri(dev, archive_path(dev, start, end))
                require(media_slots.acquire(False), "ظرفیت پردازش تکمیل است")
                try:
                    n = c.execute(
                        "INSERT INTO clips(case_id,name,file,state) VALUES(%s,%s,%s,%s) RETURNING id",
                        (case, field(d, "name"), "", "در حال آماده‌سازی"),
                    ).fetchone()["id"]
                    audit(c, user["name"], "درخواست کلیپ")
                    c.commit()
                    threading.Thread(target=export_job, args=(n, source, duration), daemon=True).start()
                except Exception:
                    media_slots.release()
                    raise
                return self.reply({"id": n})
            else:
                return self.reply({}, 404)
            audit(
                c,
                user["name"],
                {
                    "/api/remove": "حذف رکوردر",
                    "/api/rename": "نام‌گذاری کانال",
                    "/api/role": "تغییر نقش",
                    "/api/user": "تعریف کاربر",
                    "/api/device": "ذخیرهٔ رکوردر",
                    "/api/test": "تست اتصال",
                    "/api/case": "ثبت پرونده",
                    "/api/ack": "تأیید رویداد",
                }[route],
            )
            c.commit()
            if route == "/api/role":
                revoke_user(name)
            self.reply({"ok": True})

    def authenticate(self, connection, route, data):
        address = self.client_address[0]
        if route == "/api/setup" and (not LOCAL or not ipaddress.ip_address(address).is_loopback):
            return self.reply({}, 403)
        if not allow_login(address) or not password_slots.acquire(False):
            return self.reply({"error": "تعداد تلاش‌های ورود زیاد است. کمی بعد دوباره تلاش کنید."}, 429)
        try:
            name = field(data, "name")
            password = field(data, "password")
            must_change = False
            if route == "/api/setup":
                connection.execute("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE")
                if connection.execute("SELECT 1 FROM users LIMIT 1").fetchone():
                    return self.reply({}, 409)
                role = "superadmin"
                salt = self.adduser(connection, name, password, role)
            else:
                row = connection.execute("SELECT * FROM users WHERE name=%s", (name,)).fetchone()
                if not check_password(password, row):
                    return self.reply({"error": "نام کاربری یا رمز عبور صحیح نیست."}, 401)
                role = row["role"]
                must_change = bool(row["must_change_password"])
                salt = row["salt"]
                if row["rounds"] < PASSWORD_ROUNDS:
                    salt = secrets.token_hex(16)
                    updated = connection.execute(
                        "UPDATE users SET salt=%s,pw=%s,rounds=%s WHERE id=%s AND pw=%s",
                        (salt, hashpw(password, salt), PASSWORD_ROUNDS, row["id"], row["pw"]),
                    )
                    require(updated.rowcount == 1, "لطفاً دوباره وارد شوید.")
            clear_login_attempts(address)
            return mfa.begin(self,connection,name,salt,must_change)
        finally:
            password_slots.release()

    def adduser(self, c, name, password, role, must_change=False):
        require(role in ROLES, "نقش انتخابی معتبر نیست")
        require(len(password) >= 12, "رمز عبور باید حداقل ۱۲ کاراکتر باشد.")
        salt = secrets.token_hex(16)
        c.execute(
            "INSERT INTO users(name,role,salt,pw,rounds,must_change_password) VALUES(%s,%s,%s,%s,%s,%s)",
            (name, role, salt, hashpw(password, salt), PASSWORD_ROUNDS, int(must_change)),
        )
        return salt

    def change_initial_password(self, c, account, data):
        password = field(data, "password")
        require(len(password) >= 12, "رمز عبور باید حداقل ۱۲ کاراکتر باشد.")
        if not password_slots.acquire(False):
            return self.reply({"error": "کمی بعد دوباره تلاش کنید."}, 429)
        try:
            require(not check_password(password, account), "رمز جدید باید با رمز اولیه متفاوت باشد.")
            salt = secrets.token_hex(16)
            updated = c.execute(
                "UPDATE users SET salt=%s,pw=%s,rounds=%s,must_change_password=0 "
                "WHERE id=%s AND pw=%s AND must_change_password=1",
                (salt, hashpw(password, salt), PASSWORD_ROUNDS, account["id"], account["pw"]),
            )
            require(updated.rowcount == 1, "لطفاً دوباره وارد شوید.")
            audit(c, account["name"], "تغییر رمز اولیه")
            c.commit()
            revoke_user(account["name"])
            return mfa.begin(self,c,account["name"],salt)
        finally:
            password_slots.release()

    def change_account_password(self, c, account, data):
        old = field(data, "current_password")
        password = field(data, "password")
        require(password == field(data, "confirm_password"), "تکرار رمز جدید با رمز جدید یکسان نیست.")
        require(len(password) >= 12, "رمز عبور باید حداقل ۱۲ کاراکتر باشد.")
        require(old != password, "رمز جدید باید با رمز فعلی متفاوت باشد.")
        attempt = ("change-password", account["name"], self.client_address[0])
        if not allow_login(attempt) or not password_slots.acquire(False):
            return self.reply({"error": "کمی بعد دوباره تلاش کنید."}, 429)
        try:
            if not check_password(old, account):
                return self.reply({"error": "رمز فعلی صحیح نیست."}, 400)
            salt = secrets.token_hex(16)
            updated = c.execute(
                "UPDATE users SET salt=%s,pw=%s,rounds=%s WHERE id=%s AND pw=%s AND must_change_password=0",
                (salt, hashpw(password, salt), PASSWORD_ROUNDS, account["id"], account["pw"]),
            )
            require(updated.rowcount == 1, "لطفاً دوباره وارد شوید.")
            audit(c, account["name"], "تغییر رمز عبور")
            c.commit()
            clear_login_attempts(attempt)
            revoke_user(account["name"])
            key = create_session({"name": account["name"], "role": account["role"], "credential": salt, "mfa_generation": account["generation"]})
            return self.reply({"ok": True}, cookie=self.session_cookie(key, SESSION_SECONDS))
        finally:
            password_slots.release()

    def replay(self, url, duration):
        require(media_slots.acquire(False), "ظرفیت پخش تکمیل است")
        vl = ff = timer = None
        try:
            vl = ingest(url)
            ff = subprocess.Popen(
                [FF, *live_mp4.replay_options(duration)],
                stdin=vl.stdout,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                creationflags=HIDE,
            )
            vl.stdout.close()
            timer = threading.Timer(25, vl.kill)
            timer.start()
            packets = live_mp4.packets(ff.stdout)
            try:
                initialization = next(packets, b"")
                first = next(packets, b"")
            except ValueError:
                initialization = first = b""
            timer.cancel()
            require(
                initialization.startswith(live_mp4.INIT) and first.startswith((live_mp4.SYNC, live_mp4.DELTA)),
                "رکوردر برای این بازه تصویر ضبط‌شده‌ای برنگرداند.",
            )
            codec, start = initialization[1:].split(b"\0", 1)
            timer = threading.Timer(duration + 25, vl.kill)
            timer.start()
            self.send_response(200)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("X-Video-Codec", codec.decode("ascii"))
            self.end_headers()
            self.wfile.write(start)
            self.wfile.write(first[1:])
            # Initialization and first fragment validated. Relay the rest verbatim.
            while self.user() and (chunk := ff.stdout.read1(65536)):
                self.wfile.write(chunk)
        finally:
            if timer:
                timer.cancel()
            kill(ff)
            kill(vl)
            media_slots.release()

    def probe(self, r, path):
        vl = ingest(uri(r, path.replace("{n}", "1")))
        try:
            subprocess.run(
                [
                    FF,
                    "-loglevel",
                    "error",
                    "-i",
                    "pipe:0",
                    "-map",
                    "0:v:0",
                    "-frames:v",
                    "1",
                    "-f",
                    "null",
                    "-",
                ],
                stdin=vl.stdout,
                stderr=subprocess.DEVNULL,
                check=True,
                timeout=14,
                creationflags=HIDE,
            )
        finally:
            kill(vl)

    @contextmanager
    def live_feed(self, d, mode, dense=False, copy=False):
        main = mode == "main" or (mode == "auto" and not d["sub_stream"])
        path = d["stream"] if main else d["sub_stream"]
        require(path, "Sub Stream برای این کانال ثبت نشده است.")
        require(media_slots.acquire(False), "ظرفیت نمایش زنده تکمیل است")
        vl = ff = None
        try:
            vl = ingest(uri(d, path), live=True)
            input_options = [FF, "-loglevel", "error", *LIVE_INPUT]
            output_options = live_mp4.COPY_OPTIONS
            if not copy:
                worker_options = ["-threads", "1" if dense else "2"]
                width = (1280 if dense else 1920) if main else (416 if dense else 800)
                quality = "4" if main else ("8" if dense else "5")
                video_filter = LIVE_FILTER.replace("iw,800", f"iw,{width}")
                if dense:
                    video_filter = video_filter.replace("t*30", "t*12")
                    if not main:
                        video_filter += ":flags=fast_bilinear"
                input_options.extend(["-filter_threads", "1", *worker_options])
                output_options = [
                    "-vf",
                    video_filter,
                    "-fps_mode",
                    "passthrough",
                    "-enc_time_base",
                    "filter",
                    *worker_options,
                    "-q:v",
                    quality,
                    "-flush_packets",
                    "1",
                    "-f",
                    "mpjpeg",
                    "-boundary_tag",
                    "nodra",
                ]
            ff = subprocess.Popen(
                [*input_options, "-i", "pipe:0", "-map", "0:v:0", "-an", *output_options, "pipe:1"],
                stdin=vl.stdout,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                creationflags=HIDE,
            )
            yield ff, vl
        finally:
            kill(ff)
            kill(vl)
            media_slots.release()

    def live(self, d, mode="auto"):
        with self.live_feed(d, mode) as (ff, vl):
            timer = threading.Timer(18, vl.kill)
            timer.start()
            try:
                first = ff.stdout.read1(16384)
            finally:
                timer.cancel()
            require(first, "تصویری از این کانال دریافت نشد")
            self.send_response(200)
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=nodra")
            self.end_headers()
            self.wfile.write(first)
            while self.user() and (chunk := ff.stdout.read1(16384)):
                self.wfile.write(chunk)

    def wall(self, channels, wall_id="", dense=False, prefer_mp4=False):
        condition = threading.Condition()
        stopped = threading.Event()
        pending = {}
        slots = {}
        workers = {}
        dense = dense or len(channels) > 6
        session = (self.session_key(), wall_id)

        def jpeg_frames(stream):
            while line := stream.readline():
                if not line.lower().startswith(b"content-length:"):
                    continue
                size = int(line.partition(b":")[2])
                if not 0 < size <= 2_000_000:
                    return
                stream.readline()
                frame = stream.read(size)
                if len(frame) != size:
                    return
                yield frame

        def capture(index, key, channel, mode, copy):
            delay = 2
            reported = False
            while not stopped.is_set():
                with condition:
                    if slots.get(index) != key:
                        return
                first_frame = True
                try:
                    started = time.monotonic()
                    with self.live_feed(channel, mode, dense, copy) as (ff, vl):
                        with condition:
                            if stopped.is_set() or slots.get(index) != key:
                                return
                            workers[index] = ff
                        watchdog = threading.Event()
                        last_frame = time.monotonic()

                        def expire_stalled_feed():
                            while not watchdog.wait(2):
                                if time.monotonic() - last_frame >= 18:
                                    if ff.poll() is None:
                                        ff.kill()
                                    return

                        timer = threading.Thread(target=expire_stalled_feed, daemon=True)
                        timer.start()
                        try:
                            packets = live_mp4.packets(ff.stdout) if copy else jpeg_frames(ff.stdout)
                            for frame in packets:
                                last_frame = time.monotonic()
                                with condition:
                                    if copy:
                                        condition.wait_for(
                                            lambda: (
                                                stopped.is_set()
                                                or slots.get(index) != key
                                                or len(pending.get(key, ())) < 4
                                            )
                                        )
                                    if stopped.is_set() or slots.get(index) != key:
                                        return
                                    if copy:
                                        pending.setdefault(key, []).append(frame)
                                    else:
                                        pending[key] = [frame]
                                    condition.notify_all()
                                if first_frame and (not copy or frame[:1] == live_mp4.SYNC):
                                    log.info(
                                        "Live channel %d first frame (%s, %s) in %.2fs",
                                        channel["channel_id"],
                                        mode,
                                        "mp4 copy" if copy else "jpeg",
                                        last_frame - started,
                                    )
                                    first_frame = False
                                reported = False
                                delay = 2
                        finally:
                            watchdog.set()
                            with condition:
                                if workers.get(index) is ff:
                                    workers.pop(index)
                except (OSError, ValueError, UserError, struct.error):
                    pass
                with condition:
                    if stopped.is_set() or slots.get(index) != key:
                        return
                    if copy and first_frame:
                        copy = False
                        pending.pop(key, None)
                        continue
                    if not reported:
                        log.warning(
                            "Live channel %d unavailable (%s); retrying", channel["channel_id"], mode
                        )
                        reported = True
                    pending[key] = [b""]
                    condition.notify_all()
                    condition.wait_for(
                        lambda: stopped.is_set() or slots.get(index) != key, timeout=delay
                    )
                delay = min(delay * 2, 20)

        def replace(index, key, channel, mode, stream_format=""):
            with condition:
                if stopped.is_set():
                    return
                previous = slots.get(index)
                if previous is not None and key <= previous:
                    return
                pending.pop(previous, None)
                worker = workers.pop(index, None)
                slots[index] = key
                if worker is not None and worker.poll() is None:
                    worker.kill()
                condition.notify_all()
                copy = prefer_mp4 and stream_format != "jpeg"
                threading.Thread(
                    target=capture, args=(index, key, channel, mode, copy), daemon=True
                ).start()

        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        if wall_id:
            with wall_lock:
                wall_sessions[session] = replace
        try:
            self.end_headers()
            for index, (key, channel, mode) in channels.items():
                replace(index, key, channel, mode)
            while self.user():
                with condition:
                    condition.wait_for(lambda: bool(pending), timeout=1)
                    batch = [(key, frame) for key, frames in pending.items() for frame in frames]
                    pending.clear()
                    condition.notify_all()
                for key, frame in batch or [(65535, b"")]:
                    self.wfile.write(struct.pack("!HI", key, len(frame)))
                    if frame:
                        self.wfile.write(frame)
        finally:
            if wall_id:
                with wall_lock:
                    if wall_sessions.get(session) is replace:
                        wall_sessions.pop(session)
            stopped.set()
            with condition:
                for worker in workers.values():
                    if worker.poll() is None:
                        worker.kill()
                condition.notify_all()

    def dispatch(self, post):
        try:
            self.handle_api(post)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError):
            pass
        except psycopg.IntegrityError:
            self.reply({"error": "نام یا شناسه تکراری است"}, 409)
        except psycopg.OperationalError as error:
            log.error("Database operation failed (SQLSTATE %s)", error.sqlstate or "unavailable")
            self.reply({"error": "ارتباط با پایگاه داده برقرار نشد. دوباره تلاش کنید."}, 503)
        except Exception as e:
            if not isinstance(e, (UserError, ValueError, KeyError)):
                log.error("Request failed (%s)", type(e).__name__)
            self.reply(
                {
                    "error": str(e)
                    if isinstance(e, UserError)
                    else "درخواست انجام نشد. تنظیمات و دسترسی به منبع را بررسی کنید."
                },
                400,
            )

    def do_GET(self):
        self.dispatch(False)

    def do_POST(self):
        self.dispatch(True)


class Server(ThreadingHTTPServer):
    """Bound concurrent sockets and perform TLS handshakes in worker threads."""

    def __init__(self, address, handler, context=None):
        self.context = context
        self.slots = threading.BoundedSemaphore(64)
        super().__init__(address, handler)

    def process_request(self, connection, address):
        if not self.slots.acquire(False):
            self.shutdown_request(connection)
            return
        try:
            super().process_request(connection, address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, connection, address):
        try:
            connection.settimeout(15)
            if self.context:
                try:
                    connection = self.context.wrap_socket(connection, server_side=True)
                except (OSError, ssl.SSLError):
                    self.shutdown_request(connection)
                    return
            super().process_request_thread(connection, address)
        finally:
            self.slots.release()


def run(on_ready=None):
    with Server((str(BIND), PORT), Web, tls_context()) as service:
        threading.Thread(target=health.network_loop, daemon=True).start()
        threading.Thread(target=health.mac_loop, daemon=True).start()
        threading.Thread(target=health.video_loop, daemon=True).start()
        yolo.analysis.thread.start()
        log.info("Nodra VMS started on port %d", PORT)
        if on_ready:
            threading.Thread(target=on_ready, daemon=True).start()
        try:
            service.serve_forever()
        finally:
            yolo.analysis.closed.set()
            yolo.analysis.thread.join(timeout=8)
            log.info("Nodra VMS stopped")
