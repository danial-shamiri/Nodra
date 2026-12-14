"""Verify account migration, access rules, private assets and video processing."""

import base64
import gzip
import http.client
import io
import json
import os
import re
import secrets
import shutil
import sqlite3
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from unittest.mock import patch
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "01-server"))


def verify_disk_health():
    import integrations

    hikvision = b"""<hddList xmlns="http://www.hikvision.com/ver20/XMLSchema">
    <hdd><id>1</id><status>ok</status><freeSpace>75</freeSpace></hdd>
    <hdd><id>2</id><status>error</status><smartStatus>Fail</smartStatus>
    <healthPercent>15%</healthPercent><temperature>42</temperature></hdd></hddList>"""
    dahua = b"list[0].Name=/dev/sda\r\nlist[0].State=Running\r\nlist[0].Detail[0].FreeBytes=30\r\n"
    nested = integrations.dahua_disks(
        b"list[0].Detail[0].IsError=false\nlist[1].Detail[0].IsError=true\n"
    )
    assert [disk["status"] for disk in nested] == ["No error reported", "Error reported"]
    assert all(not disk["smart"] for disk in nested)
    device = {"scheme": "https", "ip": "192.0.2.20", "port": 443, "username": "device"}
    for vendor, response, paths in (
        ("Hikvision", [io.BytesIO(hikvision)], ["/ISAPI/ContentMgmt/Storage/hdd"]),
        ("Dahua", [io.BytesIO(b"<html/>"), io.BytesIO(dahua)],
         ["/ISAPI/ContentMgmt/Storage/hdd", "/cgi-bin/storageDevice.cgi?action=getDeviceAllInfo"]),
    ):
        with patch.object(integrations.request, "build_opener") as build:
            opener = build.return_value
            opener.open.side_effect = response
            report = integrations.recorder_disks(device, "test-secret")
            assert [call.args[0] for call in opener.open.call_args_list] == [
                "https://192.0.2.20:443" + path for path in paths
            ]
            assert report["status"] == "ok" and report["vendor"] == vendor
            assert report["disks"][0]["health_percent"] is None
            assert report["disks"][0]["smart"] == ""
            if vendor == "Hikvision":
                assert report["disks"][1] == {
                    "slot": "2", "status": "error", "smart": "Fail",
                    "health_percent": 15, "temperature_c": 42,
                }
            else:
                assert report["disks"][0]["status"] == "Running"
    with patch.object(integrations.request, "build_opener") as build:
        build.return_value.open.side_effect = TimeoutError
        assert integrations.recorder_disks(device, "test-secret") == {"status": "unavailable", "disks": []}


def fixture_encoder():
    from settings import FF, HIDE

    result = subprocess.run(
        [FF, "-hide_banner", "-encoders"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        check=True,
        timeout=5,
        creationflags=HIDE,
    )
    encoders = {
        fields[1]
        for line in result.stdout.splitlines()
        if len(fields := line.split()) > 1 and fields[0].startswith("V")
    }
    if "libx264" in encoders:
        return ["-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency"]
    if "h264_mf" in encoders:
        return ["-c:v", "h264_mf", "-b:v", "2500k", "-bf", "0"]
    raise RuntimeError("Test fixture requires an H.264 encoder")


def verify_live_mp4():
    import live_mp4
    from media import LIVE_INPUT
    from settings import FF

    if not shutil.which(FF):
        print("SKIP live MP4: FFmpeg is unavailable.")
        return
    command = [FF, "-nostdin", "-loglevel", "error"]
    source = subprocess.check_output(
        [
            *command,
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=320x180:rate=15",
            "-t",
            "2",
            *fixture_encoder(),
            "-pix_fmt",
            "yuv420p",
            "-g",
            "15",
            "-f",
            "mpegts",
            "pipe:1",
        ],
        timeout=10,
    )
    output = subprocess.check_output(
        [
            *command,
            *LIVE_INPUT,
            "-i",
            "pipe:0",
            "-map",
            "0:v:0",
            "-an",
            *live_mp4.COPY_OPTIONS,
            "pipe:1",
        ],
        input=source,
        timeout=10,
    )
    # A two-second archive must preserve the same encoded frames as live copy.
    replay = subprocess.check_output(
        [FF, *live_mp4.replay_options(2)], input=source, timeout=10,
    )
    assert replay == output
    init, *fragments = live_mp4.packets(io.BytesIO(output))
    codec, _, header = init.partition(b"\0")
    assert codec.startswith(live_mp4.INIT + b"avc1.")
    assert fragments[0].startswith(live_mp4.SYNC)
    assert any(part.startswith(live_mp4.DELTA) for part in fragments)
    assert header + b"".join(part[1:] for part in fragments) == output


def verify(directory):
    data = Path(directory)
    os.environ["NODRA_DATA"] = directory
    os.environ["NODRA_PG_ROOT"] = str(data / "database")
    if os.name != "nt":
        os.environ.setdefault("LOCALAPPDATA", directory)
        subprocess.CREATE_NO_WINDOW = 0
    os.environ["NODRA_BIND"] = "127.0.0.1"
    for name in ("NODRA_TLS_CERT", "NODRA_TLS_KEY"):
        os.environ.pop(name, None)
    from security import hashpw, PASSWORD_ROUNDS, protect

    password = secrets.token_urlsafe(24)
    camera_password = secrets.token_urlsafe(24)
    salt = secrets.token_hex(16)
    old_hash = hashpw(password, salt, 250_000)
    with sqlite3.connect(data / "vms.sqlite") as old:
        old.execute(
            "CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT UNIQUE,role TEXT,salt TEXT,pw TEXT)"
        )
        old.execute(
            "INSERT INTO users(name,role,salt,pw) VALUES(?,?,?,?)", ("legacy", "admin", salt, old_hash)
        )
    old.close()

    import web
    from storage import camera, db
    from settings import handler

    try:
        native_dpapi = os.name == "nt"
        if native_dpapi:
            assert protect(protect(camera_password), True) == camera_password
    except OSError as error:
        if error.winerror != 2:
            raise
        native_dpapi = False
        print("SKIP native DPAPI: Windows user profile unavailable; using a mock for API checks.")

    cert = os.environ.get("NODRA_TEST_TLS_CERT")
    key = os.environ.get("NODRA_TEST_TLS_KEY")
    context = None
    if cert and key:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        web.SCHEME = "https"

    with web.Server(("127.0.0.1", 0), web.Web, context) as server:
        port = server.server_port
        host = f"127.0.0.1:{port}"
        origin = f"{web.SCHEME}://{host}"
        web.HOSTS = {host}
        worker = threading.Thread(target=server.serve_forever)
        worker.start()

        def raw_request(path, data=None, cookie="", request_origin=origin, if_none_match=None):
            if context:
                trust = ssl.create_default_context(cafile=cert)
                connection = http.client.HTTPSConnection("127.0.0.1", port, timeout=15, context=trust)
            else:
                connection = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
            headers = {"Cookie": cookie}
            if if_none_match:
                headers["If-None-Match"] = if_none_match
            if data is not None:
                headers["Content-Type"] = "application/json"
                if request_origin:
                    headers["Origin"] = request_origin
            try:
                connection.request(
                    "GET" if data is None else "POST",
                    path,
                    None if data is None else json.dumps(data),
                    headers,
                )
                response = connection.getresponse()
                return response.status, dict(response.getheaders()), response.read()
            finally:
                connection.close()

        import pyotp
        recovery_codes = {}
        enrolled_keys = {}
        def request(path, data=None, cookie="", request_origin=origin, if_none_match=None):
            result = raw_request(path,data,cookie,request_origin,if_none_match)
            if path not in ("/api/login","/api/password") or result[0] != 200:
                return result
            payload = json.loads(result[2])
            if payload["phase"] == "password":
                return result
            restricted = result[1]["Set-Cookie"].split(";")[0]
            assert raw_request("/api/state",cookie=restricted)[0] == 401
            status = json.loads(raw_request("/api/mfa/status",cookie=restricted)[2])
            if status["phase"] == "verify":
                return raw_request("/api/mfa/recovery",{"code":recovery_codes[data["name"]].pop()},restricted)
            assert status["key"] == json.loads(raw_request("/api/mfa/status",cookie=restricted)[2])["key"]
            code = pyotp.TOTP(status["key"]).now()
            confirmed = raw_request("/api/mfa/otp",{"code":code},restricted)
            assert confirmed[0] == 200 and raw_request("/api/mfa/otp",{"code":code},restricted)[0] == 401
            pending = confirmed[1]["Set-Cookie"].split(";")[0]
            batch = json.loads(confirmed[2])["codes"]
            assert len(set(batch)) == 10 and raw_request("/api/state",cookie=pending)[0] == 401
            enrolled_keys[data.get("name","view")] = status["key"]
            recovery_codes[data.get("name","view")] = batch
            return raw_request("/api/mfa/acknowledge",{"stored":True},pending)

        try:
            status, headers, body = request("/")
            assert status == 200 and b"/login.js" in body and b"/dashboard.js" not in body
            camera_url = re.search(rb'src="(/login-camera\.webp\?v=[^"]+)"', body)[1].decode()
            asset_status, asset_headers, image = request(camera_url)
            assert asset_status == 200 and image == (ROOT / "02-web" / "login-camera.webp").read_bytes()
            assert asset_headers["Cache-Control"] == "public, max-age=31536000, immutable"
            assert request(camera_url, if_none_match=asset_headers["ETag"])[::2] == (304, b"")
            assert request("/login-camera.webp?v=old")[1]["Cache-Control"] == "public, no-cache"
            assert headers["Cache-Control"] == "no-store"
            assert "frame-ancestors" in headers["Content-Security-Policy"]
            for filename in (
                "application.css",
                "application.js",
                "dashboard.js",
                "login.js",
                "brand.png",
            ):
                assert request("/" + filename)[0] == 200
            login = {"name": "legacy", "password": password}
            assert request("/api/login", login, request_origin=None)[0] == 403
            assert request("/api/login", login, request_origin="https://invalid.example")[0] == 403
            assert request("/api/setup", login)[0] == 409
            status, headers, _ = request("/api/login", login)
            assert status == 200 and "HttpOnly" in headers["Set-Cookie"]
            assert ("; Secure" in headers["Set-Cookie"]) == bool(context)
            cookie = headers["Set-Cookie"].split(";")[0]
            status, _, body = request("/", cookie=cookie)
            assert status == 200 and b"/dashboard.js" in body and b"/login.js" not in body
            atlas_version = re.search(rb'data-atlas-version="([^"]+)"', body)[1].decode()
            assert request("/api/session", cookie=cookie)[1]["Cache-Control"] == "no-store"
            initial = json.loads(request("/api/state", cookie=cookie)[2])
            assert initial["mapLayout"] == {"revision": 0, "items": []}
            for model in [str(number) for number in range(1, 11)] + ["factory"]:
                status, _, image = request(f"/map-model-{model}.png")
                assert status == 200 and image.startswith(b"\x89PNG")
            layout = {"revision": 0, "items": [
                {"model": "10", "x": -0.2, "z": 0.4, "name": "برج", "recorders": []},
                {"model": "factory", "x": 0.1, "z": -0.9, "name": "کارخانه", "recorders": []},
            ]}
            assert request("/api/map-layout", layout)[0] == 401
            assert request("/api/map-layout", {"revision": 0, "items": [
                {"model": "11", "x": 0, "z": 0, "name": "برج", "recorders": []},
            ]}, cookie)[0] == 400
            assert request("/api/map-layout", layout, cookie)[0] == 200
            assert request("/api/map-layout", layout, cookie)[0] == 409
            assert not any(initial[key] for key in ("devices", "channels", "events", "cases", "clips"))
            assert request("/sample.mp4", cookie=cookie)[0] == 404
            for filename in ("01-server/web.py", "04-docs/01-test-guide.md", "vms.sqlite", "server.log"):
                assert request("/" + filename, cookie=cookie)[0] == 404
            assert request("/api/state")[0] == 401
            with db() as connection:
                row = connection.execute("SELECT * FROM users").fetchone()
                assert row["rounds"] == PASSWORD_ROUNDS and row["salt"] != salt
                assert row["role"] == "superadmin"
                assert row["pw"] == hashpw(password, row["salt"]) and row["pw"] != old_hash
            device = {
                "name": "test",
                "site": "test",
                "ip": "127.0.0.1",
                "port": 80,
                "rtsp": 554,
                "scheme": "http",
                "kind": "RTSP",
                "username": "device",
                "password": camera_password,
                "path": "/main/{n}",
                "sub_path": "/sub/{n}",
                "count": 2,
            }
            if native_dpapi:
                device_status = request("/api/device", device, cookie)[0]
            else:
                protected_placeholder = secrets.token_hex(32)
                with patch.object(web, "protect", return_value=protected_placeholder) as protect_call:
                    device_status = request("/api/device", device, cookie)[0]
                    protect_call.assert_called_once_with(camera_password)
            assert device_status == 200
            assert camera(1)["sub_stream"] == "/sub/1" and camera(2)["stream"] == "/main/2"
            with db() as connection:
                stored = connection.execute("SELECT secret FROM devices").fetchone()["secret"]
                connection.execute("UPDATE channels SET camera_ip=%s WHERE id=1", ("127.0.0.2",))
            assert request("/api/channelcheck", {"id": 1})[0] == 401
            assert request("/api/yolo")[0] == 401
            assert request("/api/yolo", {"channels": list(range(1, 12))}, cookie)[0] == 400
            assert request("/api/yolo", {"channels": [1, 1]}, cookie)[0] == 400
            assert request("/api/yolo", {"channels": [999999]}, cookie)[0] == 400
            status, _, body = request("/api/yolo", {"channels": [1]}, cookie)
            assert status == 200 and json.loads(body)["selected"] == [1]
            assert json.loads(request("/api/yolo", cookie=cookie)[2])["selected"] == [1]
            assert request("/api/yolo", {"channels": []}, cookie)[0] == 200
            assert json.loads(request("/api/yolo", cookie=cookie)[2])["selected"] == []
            with (
                patch.object(web.health, "ping_camera", return_value="سالم") as ping,
                patch.object(web.health, "sample_frame", return_value="available") as frame,
            ):
                status, _, body = request("/api/channelcheck", {"id": 1}, cookie)
                assert status == 200 and json.loads(body) == {"ping": "سالم", "video": "available"}
                ping.assert_called_once_with("127.0.0.2")
                assert frame.call_args.args[0]["channel_id"] == 1
            assert stored != camera_password
            if native_dpapi:
                assert protect(stored, True) == camera_password
            else:
                assert stored == protected_placeholder
            _, _, body = request("/api/state", cookie=cookie)
            assert stored.encode() not in body and camera_password.encode() not in body
            registered = json.loads(body)
            assert [row["name"] for row in registered["devices"]] == ["test"]
            assert len(registered["channels"]) == 2
            assert registered["channels"][0]["video_status"] == "available"
            web.health.save_ping({"127.0.0.2": "قطع"}, 10**12)
            web.health.save_ping({"127.0.0.2": "سالم"}, 1)
            with patch.object(web.health, "ping_camera") as probe, patch.object(web.health, "sample_frame") as video:
                status, _, body = request("/api/state", cookie=cookie)
                assert status == 200 and json.loads(body)["channels"][0]["ping_status"] == "قطع"
                probe.assert_not_called()
                video.assert_not_called()
            with db() as connection:
                saved = connection.execute(
                    "SELECT count(*) AS count FROM channel_monitoring WHERE channel_id=1"
                ).fetchone()
                assert saved["count"] == 1
            disk_request = {"id": registered["devices"][0]["id"]}
            layout["revision"] = 1
            layout["items"][0]["recorders"] = [disk_request["id"]]
            layout["items"][1]["recorders"] = [disk_request["id"]]
            assert request("/api/map-layout", layout, cookie)[0] == 400
            layout["items"][1]["recorders"] = []
            assert request("/api/map-layout", layout, cookie)[0] == 200
            disk_report = {"status": "ok", "vendor": "Hikvision", "disks": []}
            with (
                patch.object(web, "recorder_disks", return_value=disk_report) as read_disks,
                patch.object(web, "protect", return_value=camera_password) as decrypt,
            ):
                assert request("/api/diskhealth", disk_request)[0] == 401
                assert request("/api/diskhealth", cookie=cookie)[0] == 405
                status, _, body = request("/api/diskhealth", disk_request, cookie)
                assert status == 200 and json.loads(body) == disk_report
                assert read_disks.call_args.args[0]["ip"] == device["ip"]
                assert read_disks.call_args.args[1] == camera_password
                decrypt.assert_called_once_with(stored, True)
            viewer_password = secrets.token_urlsafe(24)
            assert (
                request("/api/user", {"name": "view", "password": "short", "role": "user"}, cookie)[0]
                == 400
            )
            assert (
                request(
                    "/api/user",
                    {
                        "name": "view",
                        "password": viewer_password,
                        "role": "user",
                        "must_change_password": True,
                    },
                    cookie,
                )[0]
                == 200
            )
            _, headers, _ = request("/api/login", {"name": "view", "password": viewer_password})
            viewer = headers["Set-Cookie"].split(";")[0]
            assert b"/login.js" in request("/", cookie=viewer)[2]
            assert request("/api/state", cookie=viewer)[0] == 401
            assert request("/api/password", {"password": viewer_password}, viewer)[0] == 400
            new_password = secrets.token_urlsafe(24)
            viewer_updated_password = new_password
            status, headers, _ = request("/api/password", {"password": new_password}, viewer)
            assert status == 200 and request("/api/state", cookie=viewer)[0] == 401
            viewer = headers["Set-Cookie"].split(";")[0]
            assert request("/api/login", {"name": "view", "password": viewer_password})[0] == 401
            assert request("/api/logs", cookie=viewer)[0] == 403
            assert request("/api/device", device, viewer)[0] == 403
            assert request("/api/diskhealth", disk_request, viewer)[0] == 403
            assert request("/api/channelcheck", {"id": 1}, viewer)[0] == 403
            assert request("/api/yolo", cookie=viewer)[0] == 403
            assert request("/api/yolo", {"channels": [1]}, viewer)[0] == 403
            assert request("/api/clip?id=1", cookie=viewer)[0] == 403
            assert request("/api/case", {"name": "denied"}, viewer)[0] == 403
            assert request("/api/audit", cookie=viewer)[0] == 403
            viewer_state = json.loads(request("/api/state", cookie=viewer)[2])
            assert viewer_state["mapLayout"] == {**layout, "revision": 2}
            assert request("/api/map-layout", {"revision": 1, "items": []}, viewer)[0] == 403
            assert len(viewer_state["channels"]) == 2 and viewer_state["users"] == []
            assert not any(viewer_state[key] for key in ("events", "cases", "clips"))
            assert "username" not in viewer_state["devices"][0]
            assert request("/api/role", {"name": "view", "role": "admin"}, cookie)[0] == 200
            assert request("/api/state", cookie=viewer)[0] == 401
            _, headers, _ = request("/api/login", {"name": "view", "password": new_password})
            administrator = headers["Set-Cookie"].split(";")[0]
            assert request("/api/logs", cookie=administrator)[0] == 403
            assert request("/api/audit", cookie=administrator)[0] == 200
            assert "audit" not in json.loads(request("/api/state", cookie=administrator)[2])
            assert (
                request(
                    "/api/user",
                    {"name": "promotion", "password": password, "role": "superadmin"},
                    administrator,
                )[0]
                == 403
            )
            assert request("/api/role", {"name": "legacy", "role": "user"}, administrator)[0] == 403
            assert (
                request(
                    "/api/user",
                    {"name": "operator", "password": password, "role": "operator"},
                    administrator,
                )[0]
                == 200
            )
            _, headers, _ = request("/api/login", {"name": "operator", "password": password})
            operator = headers["Set-Cookie"].split(";")[0]
            assert request("/api/logs", cookie=operator)[0] == 403
            assert request("/api/ack", {"id": 1}, operator)[0] == 403
            assert request("/api/healthcheck", cookie=operator)[0] == 403
            assert request("/api/clip?id=1", cookie=operator)[0] == 400
            assert request("/api/backups", cookie=operator)[0] == 403
            assert request("/api/backups", {"kind": "local"}, operator)[0] == 403
            assert request("/api/backups/folders", {}, operator)[0] == 403
            assert (
                request(
                    "/api/case", {"name": "Recorded by operator", "note": "Persistent entry"}, operator
                )[0]
                == 200
            )
            operator_state = json.loads(request("/api/state", cookie=operator)[2])
            assert (
                operator_state["cases"] and not operator_state["events"] and not operator_state["users"]
            )
            assert request("/api/counties")[0] == 401
            assert request("/api/counties?id=..", cookie=operator)[0] == 404
            atlas_url = "/api/counties?id=index&v=" + atlas_version
            status, atlas_headers, body = request(atlas_url, cookie=operator)
            counties = json.loads(body)
            assert status == 200 and len({county["id"] for county in counties}) == 484
            assert atlas_headers["Cache-Control"] == "private, max-age=31536000, immutable"
            assert atlas_headers["Vary"] == "Cookie"
            assert request(atlas_url, if_none_match=atlas_headers["ETag"])[0] == 401
            with patch.object(web.ZipFile, "read", side_effect=AssertionError("cached atlas must not decompress")):
                assert request(atlas_url, cookie=operator, if_none_match=atlas_headers["ETag"])[::2] == (304, b"")
            assert request("/api/counties?id=9999", cookie=operator, if_none_match="*")[0] == 404
            for label in ("تهران", "تبریز", "شیراز", "پلدختر"):
                county = next(c for c in counties if c["fa"] == label)
                status, _, body = request(f"/api/counties?id={county['id']}", cookie=operator)
                detail = json.loads(body)
                assert status == 200 and detail["boundary"] and len(detail["roads"]) == 3
                assert all(detail["roads"])

            street_index_url = "/api/counties?id=4999&v=" + atlas_version
            status, _, body = request(street_index_url, cookie=operator)
            streets = json.loads(body)
            assert status == 200 and len(streets["places"]) > 1500
            cells = set(streets["cells"])
            for label in ("Tehran", "Shiraz", "Pol Dokhtar"):
                _, _, east, south, _ = next(place for place in streets["places"] if place[1] == label)
                x, z = (east + 150000) // 5000, (south + 150000) // 5000
                assert f"{x}-{z}" in cells
                record = 5000 + x * 64 + z
                url = f"/api/counties?id={record}&v={atlas_version}"
                status, headers, body = request(url, cookie=operator)
                tile = json.loads(gzip.decompress(base64.b64decode(json.loads(body))))
                assert status == 200 and tile["local"] and tile["labels"]
                assert headers["Cache-Control"] == "private, max-age=31536000, immutable"
                assert request(url, cookie=operator, if_none_match=headers["ETag"])[::2] == (304, b"")
                assert request(url)[0] == 401

            assert request("/api/backups", {"kind": "remote", "path": "https://example.test"}, cookie)[0] == 400
            browse = "/api/backups/folders"
            assert request(browse, {"path": r"\\server\share"}, cookie)[0] == 400
            assert data.anchor in json.loads(request(browse, {}, cookie)[2])["folders"]
            picked = data / "selected folder"
            picked.mkdir()
            listing = json.loads(request(browse, {"path": str(data)}, cookie)[2])
            assert picked.name in listing["folders"] and listing["parent"] == str(data.parent)
            status, _, body = request("/api/backups", {"kind": "local"}, cookie)
            job = json.loads(body)
            assert status == 202
            until = time.monotonic() + 20
            while time.monotonic() < until:
                status, _, body = request("/api/backups", cookie=cookie)
                job = json.loads(body)[0]
                if job["state"] != "running":
                    break
                time.sleep(0.1)
            assert job["state"] == "ready", job
            dump = Path(job["path"])
            assert dump.parent.resolve() == (data / "backups").resolve()
            assert dump.read_bytes().startswith(b"PGDMP")
            assert not list(dump.parent.glob("*.partial"))
            assert request("/api/backups")[0] == 401

            new_password = secrets.token_urlsafe(24)
            change = {"current_password": password, "password": new_password, "confirm_password": new_password}
            status, headers, _ = request("/api/login", {"name": "operator", "password": password})
            assert status == 200
            second_operator = headers["Set-Cookie"].split(";")[0]
            assert request("/api/change-password", {**change, "current_password": "wrong"}, operator)[0] == 400
            assert request("/api/change-password", {**change, "confirm_password": "wrong"}, operator)[0] == 400
            status, headers, _ = request("/api/change-password", change, operator)
            assert status == 200
            updated_operator = headers["Set-Cookie"].split(";")[0]
            assert request("/api/state", cookie=operator)[0] == 401
            assert request("/api/state", cookie=second_operator)[0] == 401
            assert request("/api/state", cookie=updated_operator)[0] == 200
            assert request("/api/login", {"name": "operator", "password": password})[0] == 401
            assert request("/api/login", {"name": "operator", "password": new_password})[0] == 200
            with db() as connection:
                credential = connection.execute("SELECT salt,pw FROM users WHERE name='operator'").fetchone()
                assert credential["pw"] == hashpw(new_password, credential["salt"])

            assert (
                request(
                    "/api/export", {"start": 1, "end": 3, "channel": "demo", "name": "sample"}, cookie
                )[0]
                == 400
            )
            assert request("/api/logout", {}, cookie)[0] == 200
            assert request("/api/state", cookie=cookie)[0] == 401
            assert b"/login.js" in request("/", cookie=cookie)[2]
            status, headers, _ = request("/api/login", login)
            assert status == 200
            cookie = headers["Set-Cookie"].split(";")[0]
            persisted = json.loads(request("/api/state", cookie=cookie)[2])
            assert [item["name"] for item in persisted["cases"]] == ["Recorded by operator"]
            assert not persisted["clips"]
            from concurrent.futures import ThreadPoolExecutor
            from mfa import otp_step
            import base64 as b64
            import mfa_keys
            vector = b64.b32encode(b"12345678901234567890").decode()
            assert otp_step(mfa_keys.encrypt(vector,999),"287082",59,999)==1
            assert otp_step(mfa_keys.encrypt(vector,999),"287082",90,999) is None
            assert otp_step(mfa_keys.encrypt(vector,999),"۲۸۷۰۸۲",60,999)==1
            assert otp_step(mfa_keys.encrypt(vector,999),"287082",29,999)==1
            leading = next((t,pyotp.TOTP(vector).at(t)) for t in range(120,10000,30)
                           if pyotp.TOTP(vector).at(t).startswith("0"))
            assert otp_step(mfa_keys.encrypt(vector,999),leading[1],leading[0],999)==leading[0]//30
            assert request("/api/admin/mfa",cookie=administrator)[0] in (401,403)
            users = json.loads(request("/api/admin/mfa",cookie=cookie)[2])["users"]
            target = next(u for u in users if u["name"]=="view")
            admin_code=pyotp.TOTP(enrolled_keys["legacy"]).at(int(time.time())+30)
            authorization={"password":password,"code":admin_code,"reason":"Integration test","id":target["id"],"action":"reset"}
            assert request("/api/admin/mfa",authorization,cookie)[0]==200
            assert request("/api/admin/mfa",authorization,cookie)[0]==400
            assert request("/api/state",cookie=administrator)[0]==401
            result=raw_request("/api/login",{"name":"view","password":viewer_updated_password})
            # Viewer and operator passwords are changed independently by earlier tests.
            assert result[0]==200 and json.loads(result[2])["phase"]=="enroll"
            def login_challenge():
                response=raw_request("/api/login",login)
                assert response[0]==200
                return response[1]["Set-Cookie"].split(";")[0]
            key=login_challenge()
            single=recovery_codes["legacy"].pop()
            with ThreadPoolExecutor(2) as executor:
                statuses=list(executor.map(lambda _:raw_request("/api/mfa/recovery",{"code":single},key)[0],range(2)))
            assert sorted(statuses)==[200,401]
            key=login_challenge()
            assert raw_request("/api/mfa/recovery",{"code":single},key)[0]==400
            with db() as c:
                c.execute("UPDATE user_mfa SET expires=0 WHERE challenge IS NOT NULL")
            assert raw_request("/api/mfa/status",cookie=key)[0]==401
            from security import clear_login_attempts
            clear_login_attempts(("mfa","127.0.0.1"))
            for attempt in range(4):
                key=login_challenge()
                response=raw_request("/api/mfa/otp",{"code":"invalid"},key)
                assert response[0]==(429 if attempt==3 else 400)
            assert raw_request("/api/login",login)[0]==400
            clear_login_attempts("127.0.0.1")
            invalid = {"name": "legacy", "password": secrets.token_urlsafe(24)}
            for _ in range(10):
                assert request("/api/login", invalid)[0] == 401
            assert request("/api/login", invalid)[0] == 429
        finally:
            server.shutdown()
            worker.join()

    import integrations

    profiles = ET.fromstring("""
    <Response>
      <Profiles token="main"><Name>Main</Name><VideoSourceConfiguration><SourceToken>a</SourceToken></VideoSourceConfiguration><VideoEncoderConfiguration><Resolution><Width>1920</Width><Height>1080</Height></Resolution></VideoEncoderConfiguration></Profiles>
      <Profiles token="sub"><Name>SubStream</Name><VideoSourceConfiguration><SourceToken>a</SourceToken></VideoSourceConfiguration><VideoEncoderConfiguration><Resolution><Width>640</Width><Height>480</Height></Resolution></VideoEncoderConfiguration></Profiles>
    </Response>""")
    caps = ET.fromstring("<Response><Media><XAddr>http://camera/media</XAddr></Media></Response>")
    main = ET.fromstring("<Response><Uri>rtsp://camera/main</Uri></Response>")
    sub = ET.fromstring("<Response><Uri>rtsp://camera/sub</Uri></Response>")
    with patch.object(
        integrations, "xmlcall", side_effect=(caps, profiles, ET.fromstring("<Services/>"), main, sub)
    ):
        assert integrations.discover({}, camera_password) == [("a", "Main", "/main", "/sub", "")]
    services = ET.fromstring(
        "<Services><Service><Namespace>http://www.onvif.org/ver10/recording/wsdl</Namespace><XAddr>http://nvr/recording</XAddr></Service></Services>"
    )
    records = ET.fromstring("""<Records><RecordingItem><RecordingToken>rec</RecordingToken>
        <Configuration><Source><Address>192.0.2.21</Address></Source></Configuration></RecordingItem></Records>""")
    jobs = ET.fromstring("""<Jobs><JobConfiguration><RecordingToken>rec</RecordingToken>
        <Source><SourceToken Type="http://www.onvif.org/ver10/schema/Profile"><Token>sub</Token>
        </SourceToken></Source></JobConfiguration></Jobs>""")
    with patch.object(
        integrations, "xmlcall", side_effect=(caps, profiles, services, records, jobs, main, sub)
    ):
        assert integrations.discover({"ip": "192.0.2.10"}, camera_password)[0][-1] == "192.0.2.21"

    env = dict(os.environ, NODRA_BIND="192.0.2.1")
    launcher = str(ROOT / "01-server" / "launch.py")
    args = [sys.executable, "-B", launcher]
    if os.name != "nt":
        args = [
            sys.executable,
            "-B",
            "-c",
            "import subprocess,runpy,sys; subprocess.CREATE_NO_WINDOW=0; "
            'sys.path.insert(0,sys.argv[1]); runpy.run_path(sys.argv[2],run_name="__main__")',
            str(ROOT / "01-server"),
            launcher,
        ]
    start = subprocess.run(args, env=env, capture_output=True, timeout=10)
    assert start.returncode and b"LAN requires" in start.stderr
    verify_live_mp4()
    handler.close()
    for file in data.iterdir():
        if file.is_file():
            content = file.read_bytes()
            assert password.encode() not in content and camera_password.encode() not in content


if __name__ == "__main__":
    verify_disk_health()
    with tempfile.TemporaryDirectory(prefix="nodra-verify-") as directory:
        try:
            verify(directory)
        finally:
            if "postgres_local" in sys.modules:
                from postgres_local import command, CLUSTER

                command("pg_ctl", "stop", "-w", "-D", CLUSTER)
            if "settings" in sys.modules:
                sys.modules["settings"].handler.close()
    print(
        "PASS: password migration, protected device secrets, access controls, stream selection, real data persistence, login screen and LAN TLS requirement."
    )
