"""Run a browser enrollment test against a disposable server and PostgreSQL cluster."""

import os
import subprocess
import sys
import tempfile
import threading
import ipaddress
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "01-server"))
with tempfile.TemporaryDirectory(prefix="nodra-mfa-browser-") as directory:
    os.environ.update(
        NODRA_DATA=directory,
        NODRA_PG_ROOT=str(Path(directory) / "pg"),
        NODRA_BIND="127.0.0.1",
    )

    def local_connections_only(event, args):
        if event == "socket.connect":
            host = args[1][0]
            if host != "localhost" and not ipaddress.ip_address(host).is_loopback:
                raise AssertionError("External socket connection attempted")

    sys.addaudithook(local_connections_only)
    import web
    from postgres_local import command, CLUSTER

    try:
        with web.Server(("127.0.0.1", 0), web.Web, None) as server:
            host = "127.0.0.1:" + str(server.server_port)
            web.HOSTS = {host}
            thread = threading.Thread(target=server.serve_forever)
            thread.start()
            try:
                subprocess.run(
                    [
                        "node",
                        str(Path(__file__).with_suffix(".cjs")),
                        "http://" + host,
                        sys.executable,
                    ],
                    check=True,
                    timeout=100,
                )
            finally:
                server.shutdown()
                thread.join()
    finally:
        command("pg_ctl", "stop", "-w", "-D", CLUSTER)
        web.log.handlers[0].close()
