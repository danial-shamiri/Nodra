"""Password verification and Windows data protection."""

import base64
import hashlib
import hmac
import secrets
import threading
import time

PASSWORD_ROUNDS = 600_000
ROLES = ("superadmin", "admin", "operator", "user")
MANAGED_ROLES = {
    "superadmin": frozenset(ROLES),
    "admin": frozenset(("operator", "user")),
}


class UserError(ValueError):
    """An error message safe to display in the browser."""


def require(ok, msg):
    if not ok:
        raise UserError(msg)


def field(d, k):
    val = str(d.get(k, "")).strip()
    require(bool(val) and len(val) <= 500, "فیلد الزامی یا طول مقدار نامعتبر است")
    return val


def hashpw(password, salt, rounds=PASSWORD_ROUNDS):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), rounds).hex()


def protect(value, decode=False):
    import ctypes as ct
    from ctypes import wintypes

    class Blob(ct.Structure):
        _fields_ = [("size", wintypes.DWORD), ("ptr", ct.c_void_p)]

    raw = base64.b64decode(value) if decode else value.encode()
    buf = ct.create_string_buffer(raw)
    src = Blob(len(raw), ct.cast(buf, ct.c_void_p))
    out = Blob()
    fn = ct.windll.crypt32.CryptUnprotectData if decode else ct.windll.crypt32.CryptProtectData
    if not fn(ct.byref(src), None, None, None, None, 1, ct.byref(out)):
        raise ct.WinError()
    try:
        result = ct.string_at(out.ptr, out.size)
    finally:
        ct.windll.kernel32.LocalFree(ct.c_void_p(out.ptr))
    return result.decode() if decode else base64.b64encode(result).decode()


SESSION_SECONDS = 8 * 60 * 60
MAX_SESSIONS = 1024
sessions = {}
login_attempts = {}
state_lock = threading.Lock()
password_slots = threading.BoundedSemaphore(4)


def allow_login(address):
    now = time.monotonic()
    with state_lock:
        expired = [ip for ip, (_, end) in login_attempts.items() if end <= now]
        for ip in expired:
            del login_attempts[ip]
        if len(login_attempts) >= 1024 and address not in login_attempts:
            return False
        count, end = login_attempts.get(address, (0, now + 60))
        if count >= 10:
            return False
        login_attempts[address] = (count + 1, end)
        return True


def clear_login_attempts(address):
    with state_lock:
        login_attempts.pop(address, None)


def check_password(password, row):
    salt = row["salt"] if row else "00" * 16
    rounds = row["rounds"] if row else PASSWORD_ROUNDS
    expected = row["pw"] if row else "0" * 64
    return hmac.compare_digest(hashpw(password, salt, rounds), expected) and row is not None


def create_session(account):
    now = time.monotonic()
    with state_lock:
        for key in [key for key, (_, end) in sessions.items() if end <= now]:
            del sessions[key]
        if len(sessions) >= MAX_SESSIONS:
            del sessions[next(iter(sessions))]
        key = secrets.token_urlsafe(32)
        sessions[key] = (account, now + SESSION_SECONDS)
    return key


def session_user(key):
    with state_lock:
        item = sessions.get(key)
        if item and item[1] > time.monotonic():
            return item[0]
        sessions.pop(key, None)
    return None


def revoke_session(key):
    with state_lock:
        sessions.pop(key, None)


def revoke_user(name):
    with state_lock:
        for key in [key for key, (account, _) in sessions.items() if account["name"] == name]:
            del sessions[key]
