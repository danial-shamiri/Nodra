"""Manage the private PostgreSQL instance used by the Windows application."""

import os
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

ROOT = Path(os.environ.get("NODRA_PG_ROOT", PROJECT / "database")).resolve()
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


def start():
    ROOT.mkdir(parents=True, exist_ok=True)
    with fasteners.InterProcessLock(str(ROOT / "startup.lock")):
        key = ROOT / "credential"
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
        password = protect(key.read_text(encoding="ascii"), True)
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
        return dict(
            host="127.0.0.1",
            port=port,
            dbname="postgres",
            user="nodra",
            password=password,
            connect_timeout=5,
            row_factory=dict_row,
        )


CONFIG = start()


def db():
    return psycopg.connect(**CONFIG)
