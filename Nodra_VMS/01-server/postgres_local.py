"""Manage the private PostgreSQL instance used by the Windows application."""

import getpass
import json
import os
import sys
import secrets
import tempfile
import socket
import subprocess
from importlib.util import find_spec
from pathlib import Path

import fasteners
import psycopg
from psycopg.rows import dict_row

from security import protect
from settings import PROJECT

DEFAULT_ROOT = PROJECT / "05-database"
if not DEFAULT_ROOT.exists() and (PROJECT / "database/pgdata/PG_VERSION").exists():
    DEFAULT_ROOT = PROJECT / "database"
ROOT = Path(os.environ.get("NODRA_PG_ROOT", DEFAULT_ROOT)).resolve()
CLUSTER = ROOT / "pgdata"
BIN = Path(find_spec("pgserver").origin).parent / "pginstall" / "bin"


def command(name, *args, **kwargs):
    return subprocess.run(
        [BIN / (name + ".exe"), *args],
        creationflags=subprocess.CREATE_NO_WINDOW,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=True,
        **kwargs,
    )


def start(bind=False):
    ROOT.mkdir(parents=True, exist_ok=True)
    with fasteners.InterProcessLock(str(ROOT / "startup.lock")):
        key = ROOT / "credential"
        if bind and not (CLUSTER / "PG_VERSION").is_file():
            raise RuntimeError("Copy the existing PostgreSQL cluster before binding.")
        if not (CLUSTER / "PG_VERSION").exists():
            password = secrets.token_urlsafe(40)
            key.write_text(protect(password), encoding="ascii")
            with tempfile.NamedTemporaryFile(mode="w", delete=False) as pwfile:
                pwfile.write(password + "\n")
            try:
                command(
                    "initdb",
                    "-D",
                    CLUSTER,
                    "-U",
                    "nodra",
                    "-A",
                    "scram-sha-256",
                    "--pwfile",
                    pwfile.name,
                    "--locale=C",
                    "-E",
                    "UTF8",
                )
            finally:
                Path(pwfile.name).unlink()
        user = "nodra"
        if bind:
            user = input("Database administrator: ").strip()
            password = getpass.getpass("Database password: ")
            if not user or not password:
                raise ValueError("Database credentials required.")
        else:
            try:
                saved = protect(key.read_text(encoding="ascii"), True)
            except OSError as error:
                raise RuntimeError("Run python 01-server/postgres_local.py --bind on this Windows account.") from error
            if saved.startswith("["):
                user, password = json.loads(saved)
            else:
                password = saved
        try:
            command("pg_ctl", "status", "-D", CLUSTER)
        except subprocess.CalledProcessError as err:
            if err.returncode != 3:
                raise
            with socket.socket() as probe:
                probe.bind(("127.0.0.1", 0))
                port = probe.getsockname()[1]
            command(
                "pg_ctl",
                "start",
                "-w",
                "-D",
                CLUSTER,
                "-l",
                ROOT / "postgres.log",
                "-o",
                f"-h 127.0.0.1 -p {port}",
                stdin=subprocess.DEVNULL,
            )
        port = int((CLUSTER / "postmaster.pid").read_text().splitlines()[3])
        config = dict(
            host="127.0.0.1",
            port=port,
            dbname="postgres",
            user=user,
            password=password,
            connect_timeout=5,
            row_factory=dict_row,
        )
        if bind:
            with psycopg.connect(**config) as connection:
                role = connection.execute(
                    "SELECT rolsuper FROM pg_roles WHERE rolname=current_user"
                ).fetchone()
                if not role or not role["rolsuper"]:
                    raise RuntimeError("A PostgreSQL administrator is required.")
            temporary = key.with_suffix(".tmp")
            temporary.write_text(protect(json.dumps([user, password])), encoding="ascii")
            temporary.replace(key)
        return config


CONFIG = start(bind=__name__ == "__main__" and sys.argv[1:] == ["--bind"])


def db():
    return psycopg.connect(**CONFIG)
