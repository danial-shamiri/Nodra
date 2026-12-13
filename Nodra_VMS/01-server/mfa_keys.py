"""AES-GCM keys wrapped by Windows DPAPI for the Nodra service identity."""

import base64
import json
import os
import secrets
from tempfile import NamedTemporaryFile

import fasteners
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from security import protect
from settings import DATA

RING = DATA / "mfa-keyring.json"
LOCK = DATA / "mfa-keyring.lock"


def save_ring(ring):
    with NamedTemporaryFile(mode="w", dir=DATA, delete=False, encoding="ascii") as f:
        json.dump(ring, f)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, RING)


def append_key(ring):
    kid = secrets.token_hex(8)
    ring["keys"][kid] = protect(base64.b64encode(AESGCM.generate_key(256)).decode())
    ring["active"] = kid
    save_ring(ring)
    return ring


def ring_data():
    return json.loads(RING.read_text(encoding="ascii"))


def initialize(c):
    if RING.exists():
        return
    with fasteners.InterProcessLock(str(LOCK)):
        if RING.exists():
            return
        if c.execute(
            "SELECT 1 FROM user_mfa WHERE secret IS NOT NULL OR pending_secret IS NOT NULL LIMIT 1"
        ).fetchone():
            raise RuntimeError("Missing MFA keyring. Restore from backup.")
        append_key({"keys": {}})


def cipher(ring, kid):
    return AESGCM(base64.b64decode(protect(ring["keys"][kid], True)))


def encrypt(value, user_id):
    ring = ring_data()
    kid = ring["active"]
    nonce = secrets.token_bytes(12)
    encrypted = cipher(ring, kid).encrypt(nonce, value.encode(), str(user_id).encode())
    return kid + "." + base64.b64encode(nonce + encrypted).decode()


def decrypt(value, user_id):
    kid, encoded = value.split(".", 1)
    data = base64.b64decode(encoded, validate=True)
    return (
        cipher(ring_data(), kid)
        .decrypt(data[:12], data[12:], str(user_id).encode())
        .decode()
    )


def portable(export, path, password):
    from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

    if len(password) < 16:
        raise ValueError("Use a passphrase of at least 16 characters.")
    salt = secrets.token_bytes(16) if export else path.read_bytes()[:16]
    key = Scrypt(salt=salt, length=32, n=2**17, r=8, p=1).derive(password.encode())
    with fasteners.InterProcessLock(str(LOCK)):
        if export:
            ring = ring_data()
            ring["keys"] = {k: protect(v, True) for k, v in ring["keys"].items()}
            nonce = secrets.token_bytes(12)
            data = AESGCM(key).encrypt(
                nonce, json.dumps(ring).encode(), b"Nodra MFA key backup v1"
            )
            with path.open("xb") as file:
                file.write(salt + nonce + data)
        else:
            if RING.exists():
                raise FileExistsError("Restore into an empty keyring directory.")
            data = path.read_bytes()
            ring = json.loads(
                AESGCM(key).decrypt(data[16:28], data[28:], b"Nodra MFA key backup v1")
            )
            ring["keys"] = {k: protect(v) for k, v in ring["keys"].items()}
            cipher(ring, ring["active"])
            save_ring(ring)


def rotate():
    from postgres_local import db

    with db() as c:
        initialize(c)
        with fasteners.InterProcessLock(str(LOCK)):
            c.execute("LOCK TABLE user_mfa IN EXCLUSIVE MODE")
            append_key(ring_data())
            for row in c.execute(
                "SELECT user_id,secret,pending_secret FROM user_mfa"
            ).fetchall():
                uid = row["user_id"]
                values = [
                    encrypt(decrypt(row[k], uid), uid) if row[k] else None
                    for k in ("secret", "pending_secret")
                ]
                c.execute(
                    "UPDATE user_mfa SET secret=%s,pending_secret=%s,key_id=%s WHERE user_id=%s",
                    (*values, ring_data()["active"], uid),
                )
            c.execute(
                "INSERT INTO mfa_events(event,source,correlation) VALUES('GA_KEY_ROTATION','local',%s)",
                (secrets.token_hex(8),),
            )


if __name__ == "__main__":
    import argparse
    from getpass import getpass
    from pathlib import Path

    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--rotate", action="store_true")
    group.add_argument("--export", type=Path)
    group.add_argument("--restore", type=Path)
    args = parser.parse_args()
    if args.rotate:
        rotate()
    else:
        password = getpass("Offline key backup passphrase: ")
        if args.export and password != getpass("Repeat passphrase: "):
            raise ValueError("Passphrases must match.")
        portable(bool(args.export), args.export or args.restore, password)
