"""Exercise the pre-MFA upgrade, dump restore and key recovery on disposable data."""

import os
import secrets
import statistics
import sys
import tempfile
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "01-server"))
with tempfile.TemporaryDirectory(prefix="nodra-upgrade-") as directory:
    tmp = Path(directory)
    os.environ.update(NODRA_DATA=directory, NODRA_PG_ROOT=str(tmp / "pg"))
    from postgres_local import CLUSTER, CONFIG, command, db
    from settings import log
    import psycopg

    try:
        schema = (root / "01-server/schema.sql").read_text(encoding="utf-8")
        with db() as c:
            c.execute(schema.split("CREATE TABLE IF NOT EXISTS user_mfa")[0])
            c.execute(
                "INSERT INTO users(name,role) VALUES('migration-fixture','superadmin')"
            )
        import storage
        import mfa
        import mfa_keys

        (dump,) = (tmp / "backups").glob("pre-mfa-*.dump")
        with db() as c:
            c.autocommit = True
            c.execute("CREATE DATABASE restore_check")
        command(
            "pg_restore",
            "--exit-on-error",
            "-h",
            CONFIG["host"],
            "-p",
            str(CONFIG["port"]),
            "-U",
            CONFIG["user"],
            "-d",
            "restore_check",
            dump,
            env={**os.environ, "PGPASSWORD": CONFIG["password"]},
        )
        with psycopg.connect(**(CONFIG | {"dbname": "restore_check"})) as restored:
            assert (
                restored.execute("SELECT name FROM users").fetchone()["name"]
                == "migration-fixture"
            )
            assert (
                restored.execute("SELECT to_regclass('user_mfa') AS t").fetchone()["t"]
                is None
            )
        with db() as c:
            uid = c.execute(
                "SELECT id FROM users WHERE name='migration-fixture'"
            ).fetchone()["id"]
            mfa_keys.initialize(c)
            secret = mfa.pyotp.random_base32()
            c.execute(
                "INSERT INTO user_mfa(user_id,secret) VALUES(%s,%s)",
                (uid, mfa_keys.encrypt(secret, uid)),
            )
        mfa_keys.rotate()
        with db() as c:
            sealed = c.execute(
                "SELECT secret FROM user_mfa WHERE user_id=%s", (uid,)
            ).fetchone()["secret"]
        password = secrets.token_urlsafe(24)
        mfa_keys.portable(True, tmp / "portable", password)
        mfa_keys.RING.rename(tmp / "original-ring")
        mfa_keys.portable(False, tmp / "portable", password)
        assert mfa_keys.decrypt(sealed, uid) == secret
        now = int(time.time())
        otp = mfa.pyotp.TOTP(secret).at(now)
        samples = []
        for _ in range(100):
            start = time.perf_counter()
            assert mfa.otp_step(sealed, otp, now, uid) == now // 30
            samples.append(1000 * (time.perf_counter() - start))
        print(
            f"PASS upgrade, dump restore, AES key rotation and portable restore. Median OTP verification {statistics.median(samples):.2f} ms (100 calls)."
        )
    finally:
        command("pg_ctl", "stop", "-w", "-D", CLUSTER)
        log.handlers[0].close()
