"""Paths, network policy and server logging."""

import ipaddress
import logging
import os
import shutil
import ssl
import subprocess
from collections import deque
from logging.handlers import RotatingFileHandler
from pathlib import Path

SERVER = Path(__file__).resolve().parent
PROJECT = SERVER.parent
PUBLIC = PROJECT / "02-web"
DATA = Path(os.environ.get("NODRA_DATA", Path(os.environ["LOCALAPPDATA"]) / "NodraVMS")).resolve()
if DATA == PROJECT or PROJECT in DATA.parents:
    raise RuntimeError("NODRA_DATA must be outside the project.")
DATA.mkdir(parents=True, exist_ok=True)

BIND = ipaddress.IPv4Address(os.environ.get("NODRA_BIND", "127.0.0.1"))
LOCAL = BIND.is_loopback
PORT = int(os.environ.get("NODRA_PORT", "8765"))
CERT = os.environ.get("NODRA_TLS_CERT")
KEY = os.environ.get("NODRA_TLS_KEY")
if bool(CERT) != bool(KEY) or (not LOCAL and not CERT):
    raise RuntimeError("LAN requires NODRA_TLS_CERT and NODRA_TLS_KEY.")
SCHEME = "https" if CERT else "http"
HOSTS = {f"{BIND}:{PORT}"}
if BIND == ipaddress.IPv4Address("127.0.0.1"):
    HOSTS.add(f"localhost:{PORT}")

FF = shutil.which("ffmpeg") or r"C:\Program Files\Softdeluxe\Free Download Manager\ffmpeg.exe"
HIDE = subprocess.CREATE_NO_WINDOW
log_path = DATA / "server.log"
log = logging.getLogger("nodra")
log.setLevel(logging.INFO)
log.propagate = False
handler = RotatingFileHandler(log_path, maxBytes=1_000_000, backupCount=3, encoding="utf-8")
handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s"))
log.addHandler(handler)


def tls_context():
    if not CERT:
        return None
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(CERT, KEY, password=lambda: "")
    return context


def recent_logs():
    entries = deque(maxlen=400)
    for path in (log_path.with_suffix(".log.1"), log_path):
        try:
            with path.open(encoding="utf-8") as stream:
                entries.extend(line.rstrip() for line in stream)
        except FileNotFoundError:
            pass
    return list(reversed(entries))
