"""Initialize PostgreSQL and import legacy SQLite records in one transaction."""

import sqlite3
from contextlib import closing
from itertools import zip_longest

from psycopg import sql

from postgres_local import db
from settings import DATA, SERVER, log
from security import require

TABLES = ("users", "devices", "channels", "events", "cases", "clips", "audit")


def import_legacy(c, path):
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as source:
        source.execute("BEGIN")
        tables = {r[0] for r in source.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        unknown = tables - set(TABLES) - {"sqlite_sequence"}
        for retired in ("monitor", "sensors"):
            if retired in unknown and not source.execute(f"SELECT 1 FROM {retired} LIMIT 1").fetchone():
                unknown.remove(retired)
        if unknown:
            raise RuntimeError(f"Unexpected legacy tables: {unknown}")
        for table in TABLES:
            if table not in tables:
                continue
            query = f"SELECT * FROM {table} ORDER BY id"
            records = source.execute(query)
            columns = [col[0] for col in records.description]
            fields = sql.SQL(",").join(map(sql.Identifier, columns))
            with c.cursor() as cursor:
                cursor.executemany(
                    sql.SQL("INSERT INTO {} ({}) VALUES ({})").format(
                        sql.Identifier(table),
                        fields,
                        sql.SQL(",").join([sql.Placeholder()] * len(columns)),
                    ),
                    records,
                )
            copied = c.execute(
                sql.SQL("SELECT {} FROM {} ORDER BY id").format(fields, sql.Identifier(table))
            )
            if any(
                row != tuple(copy.values())
                for row, copy in zip_longest(source.execute(query), copied, fillvalue={})
            ):
                raise RuntimeError(f"Migration verification failed for {table}")
            maximum = c.execute(f"SELECT max(id) AS n FROM {table}").fetchone()["n"]
            if table == "channels" and "sqlite_sequence" in tables:
                seq = source.execute("SELECT seq FROM sqlite_sequence WHERE name='channels'").fetchone()
                maximum = max(maximum or 0, seq[0] if seq else 0)
            if maximum:
                c.execute("SELECT setval(pg_get_serial_sequence(%s, 'id'), %s)", (table, maximum))


with db() as c:
    c.execute("SELECT pg_advisory_xact_lock(19836127)")
    fresh = c.execute("SELECT to_regclass('public.users') AS t").fetchone()["t"] is None
    if not fresh and c.execute("SELECT to_regclass('public.user_mfa') AS t").fetchone()["t"] is None:
        from backups import run_backup
        from datetime import datetime, timezone
        from uuid import uuid4
        stamp = datetime.now(timezone.utc)
        name = "pre-mfa-" + uuid4().hex + ".dump"
        folder = DATA / "backups"
        record = {"id":name[:-5],"started":stamp.isoformat(),"kind":"local","user":"migration",
                  "path":str(folder / name),"state":"running"}
        run_backup(record,folder,name)
        if record["state"] != "ready":
            raise RuntimeError("Pre-MFA PostgreSQL backup failed. Migration was stopped.")
    c.execute((SERVER / "schema.sql").read_text(encoding="utf-8"))
    if fresh and (DATA / "vms.sqlite").exists():
        import_legacy(c, DATA / "vms.sqlite")
    c.execute("UPDATE users SET role='user' WHERE role='viewer'")
    if not c.execute("SELECT 1 FROM users WHERE role='superadmin'").fetchone():
        c.execute("""UPDATE users SET role='superadmin' WHERE id=(
                     SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1)""")
    c.execute("CREATE INDEX IF NOT EXISTS clips_case ON clips(case_id)")
    c.execute("CREATE INDEX IF NOT EXISTS channels_device_id ON channels(device,id)")
    c.execute("UPDATE clips SET state='متوقف شد' WHERE state='در حال آماده‌سازی'")


def audit(c, user, msg):
    c.execute("INSERT INTO audit(actor,msg) VALUES(%s,%s)", (user, msg))
    log.info("Audit: %s", msg)


def rows(c, sql):
    return [dict(r) for r in c.execute(sql)]


def camera(cid):
    with db() as c:
        r = c.execute(
            "SELECT devices.*,(SELECT COUNT(*) FROM channels other WHERE other.device=devices.id AND other.id<=channels.id) AS number,channels.id AS channel_id,channels.token,channels.camera_ip,channels.path AS stream,channels.sub_path AS sub_stream FROM channels JOIN devices ON device=devices.id WHERE channels.id=%s",
            (cid,),
        ).fetchone()
    require(r, "کانال یافت نشد")
    return dict(r)
