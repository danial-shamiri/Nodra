"""Mandatory interactive MFA. PostgreSQL row locks serialize credential use."""

import base64
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import threading
import time
import unicodedata
from datetime import UTC
from importlib.metadata import version

import mfa_keys
import pyotp
import qrcode
from qrcode.image.svg import SvgPathFillImage
from security import (
    SESSION_SECONDS,
    allow_login,
    check_password,
    create_session,
    password_slots,
    require,
    revoke_session,
    revoke_user,
)
from settings import HIDE, log

ISSUER = "Nodra VMS"


def setting(name, default, low, high):
    value = int(os.environ.get("MFA_" + name, default))
    if not low <= value <= high:
        raise ValueError("Invalid MFA_" + name)
    return value


enrollment_timeout = setting("ENROLLMENT_TIMEOUT_SECONDS", 600, 60, 600)
DURATION = {
    "password": enrollment_timeout,
    "enroll": enrollment_timeout,
    "verify": setting("CHALLENGE_TIMEOUT_SECONDS", 120, 30, 120),
    "codes": setting("RECOVERY_CONFIRM_TIMEOUT_SECONDS", 300, 30, 300),
}
MAX_FAILURES = setting("MAX_FAILED_ATTEMPTS", 5, 1, 5)
LOCK_SECONDS = setting("LOCKOUT_SECONDS", 300, 300, 3600)
RETENTION = setting("AUDIT_RETENTION_DAYS", 180, 30, 3650)
maintenance_lock = threading.Lock()
next_cleanup = 0


LIMITS = {
    "verify": (30, 120),
    "enroll": (60, 600),
    "codes": (30, 300),
    "attempts": (1, 5),
    "lockout": (300, 3600),
    "retention": (30, 3650),
}
DEFAULTS = {k: DURATION[k] for k in ("verify", "enroll", "codes")}
DEFAULTS.update(attempts=MAX_FAILURES, lockout=LOCK_SECONDS, retention=RETENTION)


def policy(c):
    values = (
        DEFAULTS
        | c.execute("SELECT overrides FROM mfa_policy WHERE id=1").fetchone()[
            "overrides"
        ]
    )
    require(
        all(
            type(values[k]) is int and low <= values[k] <= high
            for k, (low, high) in LIMITS.items()
        ),
        "Invalid MFA policy.",
    )
    return values


def maintain(c):
    global next_cleanup
    if time.monotonic() < next_cleanup or not maintenance_lock.acquire(False):
        return
    try:
        if time.monotonic() < next_cleanup:
            return
        expired = c.execute(
            """UPDATE user_mfa SET challenge=NULL,phase=NULL,pending_secret=NULL
            WHERE challenge IS NOT NULL AND expires<=%s RETURNING user_id""",
            (int(time.time()),),
        ).fetchall()
        for row in expired:
            event(
                c, row["user_id"], "GA_CHALLENGE_EXPIRED", "local", secrets.token_hex(8)
            )
        c.execute(
            "DELETE FROM mfa_events WHERE occurred < NOW() - %s * interval '1 day'",
            (policy(c)["retention"],),
        )
        next_cleanup = time.monotonic() + 60
    finally:
        maintenance_lock.release()


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def reauthenticate(data, account):
    password = data.get("password")
    require(
        isinstance(password, str) and len(password) <= 512, "Authentication failed."
    )
    require(password_slots.acquire(False), "Too many attempts.")
    try:
        require(check_password(password, account), "Authentication failed.")
    finally:
        password_slots.release()


FAILURES = (
    "GA_VERIFICATION_FAILED",
    "GA_ACCOUNT_TEMPORARILY_LOCKED",
    "GA_OTP_REPLAY_DETECTED",
    "GA_RATE_LIMIT_TRIGGERED",
)
logger = log.getChild("GOOGLE_AUTHENTICATOR")
logger.setLevel(os.environ.get("MFA_LOG_LEVEL", "INFO").upper())


def clock_status():
    import subprocess

    try:
        result = subprocess.run(
            ["w32tm", "/query", "/status"],
            check=False,
            capture_output=True,
            timeout=3,
            creationflags=HIDE,
        )
        return (
            result.stdout.decode("oem", errors="replace").strip()
            if result.returncode == 0
            else None
        )
    except (OSError, subprocess.TimeoutExpired):
        return None


def event(c, user_id, name, ip, correlation):
    c.execute(
        "INSERT INTO mfa_events(event,user_id,source,correlation) VALUES(%s,%s,%s,%s)",
        (name, user_id, ip, correlation),
    )
    emit = logger.warning if name in FAILURES else logger.info
    emit(
        "%s",
        json.dumps(
            {
                "module": "GOOGLE_AUTHENTICATOR",
                "event": name,
                "user_id": user_id,
                "source_ip": ip,
                "correlation_id": correlation,
            }
        ),
    )


def begin(web, c, name, salt, change=False):
    mfa_keys.initialize(c)
    maintain(c)
    user = c.execute(
        "SELECT id FROM users WHERE name=%s AND salt=%s FOR UPDATE", (name, salt)
    ).fetchone()
    require(user, "Sign in again.")
    uid = user["id"]
    c.execute("INSERT INTO user_mfa(user_id) VALUES(%s) ON CONFLICT DO NOTHING", (uid,))
    row = c.execute(
        "SELECT * FROM user_mfa WHERE user_id=%s FOR UPDATE", (uid,)
    ).fetchone()
    now = int(time.time())
    require(row["locked_until"] <= now, "Account temporarily locked.")
    phase = "password" if change else "verify" if row["secret"] else "enroll"
    ttl = policy(c)["enroll" if phase == "password" else phase]
    token = secrets.token_urlsafe(32)
    pending = (
        mfa_keys.encrypt(pyotp.random_base32(), uid) if phase == "enroll" else None
    )
    c.execute(
        """UPDATE user_mfa SET challenge=%s, phase=%s, expires=%s, pending_secret=%s,
                 credential=%s, last_step=CASE WHEN secret IS NULL THEN -1 ELSE last_step END WHERE user_id=%s""",
        (digest(token), phase, now + ttl, pending, salt, uid),
    )
    if phase == "enroll":
        event(
            c, uid, "GA_ENROLLMENT_STARTED", web.client_address[0], digest(token)[:12]
        )
    event(c, uid, "GA_CHALLENGE_CREATED", web.client_address[0], digest(token)[:12])
    c.commit()
    revoke_session(web.session_key())
    return web.reply({"phase": phase}, cookie=web.session_cookie(token, ttl))


def challenge(c, token):
    if not token or len(token) > 100:
        return None
    return c.execute(
        """SELECT m.*,u.name,u.role,u.salt,u.pw,u.rounds,u.must_change_password,u.id
        FROM user_mfa m JOIN users u ON u.id=m.user_id WHERE challenge=%s
        AND credential=u.salt AND expires>%s FOR UPDATE OF u,m""",
        (digest(token), int(time.time())),
    ).fetchone()


def otp_step(secret, value, now, uid):
    if not isinstance(value, str) or len(value) != 6 or not value.isdecimal():
        return None
    code = "".join(str(unicodedata.decimal(d)) for d in value)
    totp = pyotp.TOTP(mfa_keys.decrypt(secret, uid))
    for step in (now // 30, now // 30 - 1, now // 30 + 1):
        if step >= 0 and hmac.compare_digest(totp.generate_otp(step), code):
            return step
    return None


def recovery_batch(c, uid):
    codes = [secrets.token_hex(10).upper() for _ in range(10)]
    c.execute("DELETE FROM mfa_recovery WHERE user_id=%s", (uid,))
    for code in codes:
        c.execute(
            "INSERT INTO mfa_recovery(user_id,digest) VALUES(%s,%s)",
            (uid, digest(code)),
        )
    return codes


def process(web, c, r, action, data):
    if not r:
        return web.reply({"error": "Challenge expired. Sign in again."}, 401)
    uid, phase, now = r["user_id"], r["phase"], int(time.time())
    ip, ref = web.client_address[0], r["challenge"][:12]
    if action == "cancel":
        event(c, uid, "GA_CHALLENGE_REVOKED", ip, ref)
        c.execute(
            "UPDATE user_mfa SET challenge=NULL,pending_secret=NULL,phase=NULL WHERE user_id=%s",
            (uid,),
        )
        return web.reply({}, cookie=web.session_cookie("", 0))
    if r["locked_until"] > now:
        return web.reply({"error": "Account temporarily locked."}, 429)
    if action == "status":
        result = {"phase": phase, "expires": r["expires"]}
        if phase == "enroll":
            key = mfa_keys.decrypt(r["pending_secret"], uid)
            uri = pyotp.TOTP(key).provisioning_uri(name=r["name"], issuer_name=ISSUER)
            image = io.BytesIO()
            qrcode.make(uri, image_factory=SvgPathFillImage).save(image)
            event(c, uid, "GA_QR_GENERATED", ip, ref)
            result.update(
                key=key,
                qr="data:image/svg+xml;base64,"
                + base64.b64encode(image.getvalue()).decode(),
            )
        return web.reply(result)
    if phase == "password" and action == "password":
        return web.change_initial_password(c, r, data)
    if phase == "codes" and action == "regenerate":
        event(c, uid, "GA_RECOVERY_CODES_REGENERATED", ip, ref)
        return web.reply({"codes": recovery_batch(c, uid)})
    if phase == "codes" and action == "acknowledge" and data.get("stored") is True:
        c.execute(
            "UPDATE user_mfa SET secret=pending_secret,key_id=split_part(pending_secret,'.',1),enrolled_at=%s WHERE user_id=%s",
            (now, uid),
        )
    elif phase in ("enroll", "verify") and (
        action == "otp" or (phase == "verify" and action == "recovery")
    ):
        if not allow_login(("mfa", ip)):
            event(c, uid, "GA_RATE_LIMIT_TRIGGERED", ip, ref)
            return web.reply({"error": "Too many attempts."}, 429)
        value = data.get("code", "")
        valid = False
        if action == "otp":
            step = otp_step(
                r["pending_secret"] if phase == "enroll" else r["secret"],
                value,
                now,
                uid,
            )
            valid = step is not None and step > r["last_step"]
            if valid:
                c.execute(
                    "UPDATE user_mfa SET last_step=%s WHERE user_id=%s", (step, uid)
                )
        elif isinstance(value, str) and re.fullmatch("[0-9A-Fa-f]{20}", value):
            valid = (
                c.execute(
                    "UPDATE mfa_recovery SET used_at=%s WHERE user_id=%s AND digest=%s AND used_at IS NULL",
                    (now, uid, digest(value.upper())),
                ).rowcount
                == 1
            )
        if not valid:
            failures = r["failures"] + 1
            limits = policy(c)
            lock = failures >= limits["attempts"]
            c.execute(
                "UPDATE user_mfa SET failures=%s,locked_until=%s,challenge=CASE WHEN %s THEN NULL ELSE challenge END WHERE user_id=%s",
                (
                    0 if lock else failures,
                    now + limits["lockout"] if lock else 0,
                    lock,
                    uid,
                ),
            )
            if action == "otp" and step is not None:
                event(c, uid, "GA_OTP_REPLAY_DETECTED", ip, ref)
            event(
                c,
                uid,
                "GA_ACCOUNT_TEMPORARILY_LOCKED" if lock else "GA_VERIFICATION_FAILED",
                ip,
                ref,
            )
            c.commit()
            return web.reply(
                {
                    "error": "Account temporarily locked."
                    if lock
                    else "Invalid or already used code."
                },
                429 if lock else 400,
            )
        if phase == "enroll":
            ttl = policy(c)["codes"]
            token = secrets.token_urlsafe(32)
            c.execute(
                "UPDATE user_mfa SET phase='codes',expires=%s,challenge=%s,failures=0 WHERE user_id=%s",
                (now + ttl, digest(token), uid),
            )
            codes = recovery_batch(c, uid)
            event(c, uid, "GA_RECOVERY_CODES_GENERATED", ip, ref)
            c.commit()
            return web.reply(
                {"codes": codes, "expires": now + ttl},
                cookie=web.session_cookie(token, ttl),
            )
    else:
        return web.reply({"error": "Invalid authentication stage."}, 403)
    c.execute(
        "UPDATE user_mfa SET pending_secret=NULL,challenge=NULL,phase=NULL,failures=0,verified_at=%s WHERE user_id=%s",
        (now, uid),
    )
    if action == "acknowledge":
        event(c, uid, "GA_ENROLLMENT_COMPLETED", ip, ref)
    event(
        c,
        uid,
        "GA_RECOVERY_CODE_USED" if action == "recovery" else "GA_CHALLENGE_COMPLETED",
        ip,
        ref,
    )
    c.commit()
    token = create_session(
        {
            "name": r["name"],
            "role": r["role"],
            "credential": r["salt"],
            "mfa_generation": r["generation"],
        }
    )
    return web.reply({"ok": True}, cookie=web.session_cookie(token, SESSION_SECONDS))


def administration(web, c, account, post, data, query):
    if account["role"] != "superadmin":
        return web.reply({}, 403)
    if not post and query.get("clock") == ["1"]:
        return web.reply({"clock": clock_status()})
    if not post:
        maintain(c)
        users = c.execute("""SELECT u.id,u.name,u.role,m.secret IS NOT NULL AS enabled,
            (SELECT max(occurred)::text FROM mfa_events e WHERE e.user_id=u.id AND e.event='GA_ADMIN_RESET') AS last_reset,m.enrolled_at,m.verified_at,COALESCE(m.failures,0) AS failures,m.locked_until,
            CASE WHEN m.expires>EXTRACT(EPOCH FROM NOW()) THEN m.phase END AS phase,
            (SELECT COUNT(*) FROM mfa_recovery r WHERE r.user_id=u.id AND r.used_at IS NULL) AS remaining
            FROM users u LEFT JOIN user_mfa m ON m.user_id=u.id ORDER BY u.name""").fetchall()
        from datetime import date, datetime, timedelta

        today = datetime.now(UTC).date()
        start = date.fromisoformat(
            query.get("from", [(today - timedelta(days=29)).isoformat()])[0]
        )
        end = date.fromisoformat(query.get("to", [today.isoformat()])[0]) + timedelta(
            days=1
        )
        require(start < end, "Invalid date range.")
        terms = [
            "e.occurred >= (%s::timestamp AT TIME ZONE 'UTC')",
            "e.occurred < (%s::timestamp AT TIME ZONE 'UTC')",
        ]
        params = [start, end]
        hours = query.get("hours", [""])[0]
        if hours in ("24", "168", "720"):
            terms = ["e.occurred >= NOW() - %s * interval '1 hour'"]
            params = [int(hours)]
        for field, column in (
            ("user", "u.name"),
            ("event", "e.event"),
            ("source", "e.source"),
            ("correlation", "e.correlation"),
        ):
            value = query.get(field, [""])[0]
            if value:
                terms.append(column + " ILIKE %s")
                params.append("%" + value + "%")
        outcome = query.get("outcome", [""])[0]
        if outcome in ("failure", "success"):
            terms.append(
                "e.event "
                + ("IN" if outcome == "failure" else "NOT IN")
                + " ('GA_VERIFICATION_FAILED','GA_ACCOUNT_TEMPORARILY_LOCKED','GA_OTP_REPLAY_DETECTED','GA_RATE_LIMIT_TRIGGERED')"
            )
        clause = (
            " FROM mfa_events e LEFT JOIN users u ON e.user_id=u.id WHERE "
            + " AND ".join(terms)
        )
        page = max(0, min(100000, int(query.get("page", ["0"])[0])))
        events = c.execute(
            "SELECT e.id,e.occurred::text,e.event,u.name,e.source,e.correlation,e.administrator,e.reason"
            + clause
            + " ORDER BY e.id DESC LIMIT 50 OFFSET %s",
            (*params, page * 50),
        ).fetchall()
        counts = c.execute(
            "SELECT e.event,count(*) AS total" + clause + " GROUP BY e.event", params
        ).fetchall()
        return web.reply(
            {
                "users": users,
                "events": events,
                "counts": counts,
                "issuer": ISSUER,
                "policy": policy(c),
                "sessionSeconds": SESSION_SECONDS,
                "limits": LIMITS,
                "utc": datetime.now(UTC).isoformat(),
                "totp": version("pyotp"),
                "qr": version("qrcode"),
                "keyring": mfa_keys.RING.is_file(),
            }
        )
    action = data.get("action")
    require(action in ("reset", "revoke", "unlock", "policy"), "Invalid operation.")
    reason = data.get("reason")
    require(
        isinstance(reason, str) and 1 <= len(reason.strip()) <= 200,
        "A reason is required.",
    )
    target = account["id"] if action == "policy" else int(data["id"])
    require(
        action == "policy" or target != account["id"],
        "Ask another enrolled administrator to manage this account.",
    )
    ip = web.client_address[0]
    require(
        allow_login(("mfa-admin", account["id"])) and allow_login(("mfa-admin-ip", ip)),
        "Too many attempts.",
    )
    reauthenticate(data, account)
    # Acquire both credential locks in a stable order even if two administrators manage each other.
    records = {
        r["user_id"]: r
        for r in c.execute(
            "SELECT * FROM user_mfa WHERE user_id IN (%s,%s) ORDER BY user_id FOR UPDATE",
            (target, account["id"]),
        )
    }
    admin = records.get(account["id"])
    require(
        admin and admin["generation"] == account["generation"] and admin["secret"],
        "Sign in again.",
    )
    now = int(time.time())
    step = otp_step(admin["secret"], data.get("code"), now, account["id"])
    require(
        step is not None and step > admin["last_step"],
        "Use a fresh Authenticator code.",
    )
    require(target in records, "Account has no MFA configuration.")
    c.execute(
        "UPDATE user_mfa SET last_step=%s WHERE user_id=%s", (step, account["id"])
    )
    if action == "policy":
        values = data.get("policy")
        require(
            isinstance(values, dict)
            and set(values) == set(LIMITS)
            and all(
                type(values[k]) is int and low <= values[k] <= high
                for k, (low, high) in LIMITS.items()
            ),
            "Invalid MFA policy.",
        )
        c.execute(
            "UPDATE mfa_policy SET overrides=%s::jsonb WHERE id=1",
            (json.dumps(values),),
        )
    if action == "reset":
        c.execute("DELETE FROM mfa_recovery WHERE user_id=%s", (target,))
        c.execute(
            "UPDATE user_mfa SET secret=NULL,enrolled_at=NULL,last_step=-1 WHERE user_id=%s",
            (target,),
        )
    if action in ("reset", "unlock"):
        c.execute(
            "UPDATE user_mfa SET failures=0,locked_until=0 WHERE user_id=%s", (target,)
        )
    if action in ("reset", "revoke"):
        c.execute(
            "UPDATE user_mfa SET generation=generation+1,challenge=NULL,phase=NULL,pending_secret=NULL WHERE user_id=%s",
            (target,),
        )
    correlation = secrets.token_hex(8)
    event(c, target, "GA_ADMIN_" + action.upper(), ip, correlation)
    c.execute(
        "UPDATE mfa_events SET administrator=%s,reason=%s WHERE correlation=%s",
        (account["id"], reason.strip(), correlation),
    )
    target_name = c.execute("SELECT name FROM users WHERE id=%s", (target,)).fetchone()[
        "name"
    ]
    c.commit()
    if action in ("reset", "revoke"):
        revoke_user(target_name)
    return web.reply({"ok": True})


def regenerate(web, c, account, data):
    ip = web.client_address[0]
    require(
        allow_login(("mfa-regenerate", account["id"]))
        and allow_login(("mfa-regenerate-ip", ip)),
        "Too many attempts.",
    )
    reauthenticate(data, account)
    row = c.execute(
        "SELECT * FROM user_mfa WHERE user_id=%s FOR UPDATE", (account["id"],)
    ).fetchone()
    require(
        row and row["secret"] and row["generation"] == account["generation"],
        "Sign in again.",
    )
    step = otp_step(row["secret"], data.get("code"), int(time.time()), account["id"])
    require(
        step is not None and step > row["last_step"], "Use a fresh Authenticator code."
    )
    c.execute(
        "UPDATE user_mfa SET last_step=%s WHERE user_id=%s", (step, account["id"])
    )
    codes = recovery_batch(c, account["id"])
    event(c, account["id"], "GA_RECOVERY_CODES_REGENERATED", ip, secrets.token_hex(8))
    c.commit()
    return web.reply({"codes": codes})
