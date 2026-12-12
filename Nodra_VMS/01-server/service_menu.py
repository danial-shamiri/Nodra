"""Start and stop the Nodra VMS services from the Windows console."""

import os
import subprocess
import sys
from importlib.util import find_spec
from pathlib import Path

import psutil


LAUNCHER = Path(__file__).with_name("launch.py").resolve()
PROJECT = LAUNCHER.parent.parent


def nodra_processes():
    for process in psutil.process_iter(["name"]):
        if (process.info["name"] or "").lower() not in ("python.exe", "pythonw.exe"):
            continue
        try:
            args = process.cmdline()
            script = next((arg for arg in args[1:] if not arg.startswith("-")), "")
            if Path(script).name.lower() != LAUNCHER.name:
                continue
            path = Path(script)
            if not path.is_absolute():
                path = Path(process.cwd()) / path
            if path.resolve() == LAUNCHER:
                yield process
        except psutil.Error:
            continue


def stop_database():
    root = PROJECT / "05-database"
    if not root.exists() and (PROJECT / "database/pgdata/PG_VERSION").exists():
        root = PROJECT / "database"
    cluster = Path(os.environ.get("NODRA_PG_ROOT", root)).resolve() / "pgdata"
    if not (cluster / "postmaster.pid").exists():
        return
    package = find_spec("pgserver")
    if package is None:
        raise RuntimeError("The PostgreSQL tools are unavailable.")
    pg_ctl = Path(package.origin).parent / "pginstall" / "bin" / "pg_ctl.exe"
    subprocess.run([pg_ctl, "stop", "-D", cluster, "-m", "fast", "-w", "-t", "20"], check=True, timeout=25)


def stop_services():
    for process in list(nodra_processes()):
        try:
            process.create_time()
        except psutil.NoSuchProcess:
            continue
        if process.is_running():
            subprocess.run(
                ["taskkill", "/PID", str(process.pid), "/T", "/F"], check=True, timeout=15
            )
    # Check before stopping PostgreSQL so a VMS instance that remains running can keep its database.
    ports = {8765, 8766, int(os.environ.get("NODRA_PORT", "8765"))}
    if any(
        conn.status == psutil.CONN_LISTEN and conn.laddr.port in ports
        for conn in psutil.net_connections(kind="tcp")
    ):
        raise RuntimeError("A service is still listening on a Nodra port. Check its process and permissions.")
    stop_database()
    print("Nodra VMS services stopped.")


def main():
    worker = None
    while True:
        print("\n1. Start Nodra VMS\n2. Stop all Nodra VMS services\n0. Exit menu")
        try:
            choice = input("Select: ").strip()
            if choice == "0":
                return
            if choice == "1":
                if worker is not None and worker.poll() is None:
                    print("Nodra VMS is already running from this window.")
                else:
                    worker = subprocess.Popen(
                        [sys.executable, LAUNCHER, *sys.argv[1:], "--no-browser"],
                        cwd=PROJECT,
                        stdin=subprocess.DEVNULL,
                        creationflags=subprocess.CREATE_NEW_PROCESS_GROUP,
                    )
            elif choice == "2":
                stop_services()
        except (EOFError, KeyboardInterrupt):
            return
        except (OSError, RuntimeError, ValueError, psutil.Error, subprocess.SubprocessError) as error:
            print(f"Nodra VMS: {error}")


if __name__ == "__main__":
    main()
