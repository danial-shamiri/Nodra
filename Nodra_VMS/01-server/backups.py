"""Run and publish verified PostgreSQL backups for the superadmin."""

import ctypes
import json
import os
import re
import shutil
import subprocess
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path, PureWindowsPath
from tempfile import NamedTemporaryFile, TemporaryDirectory
from urllib.parse import unquote, urlsplit

from postgres_local import BIN, CONFIG
from security import require
from settings import DATA, HIDE, log

history_dir = DATA / "backup-history"
lock = threading.Lock()
running = None
folder_picker_lock = threading.Lock()


def native_folder():
    """Open the Windows folder picker on the interactive server desktop."""
    if not folder_picker_lock.acquire(False):
        require(False, "پنجرهٔ انتخاب پوشه باز است.")
    try:
        script = """
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
if (-not [System.Windows.Forms.SystemInformation]::UserInteractive) { exit 2 }
$owner = New-Object System.Windows.Forms.Form
$owner.ShowInTaskbar = $false
$owner.TopMost = $true
$picker = New-Object System.Windows.Forms.FolderBrowserDialog
$picker.Description = 'Choose a backup folder on the server'
try {
    if ($picker.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
        [Console]::WriteLine($picker.SelectedPath)
    }
} finally {
    $picker.Dispose()
    $owner.Dispose()
}
"""
        executable = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
        result = subprocess.run(
            [executable, "-NoProfile", "-NonInteractive", "-STA", "-Command", script],
            capture_output=True, encoding="utf-8", timeout=90, creationflags=HIDE,
        )
        if result.returncode:
            return {"native": False}
        path = result.stdout.strip()
        if path:
            path = local_folders(path)["path"]
        return {"native": True, "path": path}
    except (OSError, subprocess.TimeoutExpired):
        return {"native": False}
    finally:
        folder_picker_lock.release()


def destination_path(kind, value):
    require(kind in ("local", "remote"), "نوع مقصد پشتیبان‌گیری نامعتبر است.")
    if not value and kind == "local":
        return DATA / "backups"
    require(0 < len(value) <= 500, "پوشهٔ مقصد را مشخص کنید.")
    if kind == "remote" and value.lower().startswith("smb://"):
        url = urlsplit(value)
        require(
            re.fullmatch(r"[a-zA-Z0-9._-]+", url.netloc) and not url.query and not url.fragment,
            "آدرس اشتراک SMB را بررسی کنید.",
        )
        value = "//" + url.netloc + unquote(url.path)
    target = PureWindowsPath(value)
    network = target.drive.startswith("\\\\")
    require(
        target.is_absolute() and ".." not in target.parts and not target.drive.startswith(("\\\\?\\", "\\\\.\\")),
        "مسیر کامل پوشه را وارد کنید.",
    )
    require(
        network == (kind == "remote"),
        "برای مقصد شبکه مسیر UNC یا لینک SMB و برای مقصد محلی مسیر درایو را وارد کنید.",
    )
    if network:
        share = target.drive.lstrip("\\").split("\\")
        require(len(share) == 2 and bool(re.fullmatch(r"[a-zA-Z0-9._-]+", share[0])) and bool(share[1]),
                "نام سرور و پوشهٔ اشتراکی را وارد کنید.")
    return Path(target)


def local_folders(value):
    error = "پوشه در دسترس نیست."
    drives = [drive for drive in os.listdrives() if ctypes.windll.kernel32.GetDriveTypeW(drive) in (2, 3)]
    if not value:
        return {"path": "", "parent": None, "folders": drives}
    folder = destination_path("local", value)
    require(folder.anchor.upper() in drives and "\0" not in value, error)
    try:
        for part in (*reversed(folder.parents), folder):
            require(not (part.lstat().st_file_attributes & 0x400), error)
        with os.scandir(folder) as entries:
            names = sorted((item.name for item in entries if item.is_dir(follow_symlinks=False)
                            and not item.stat(follow_symlinks=False).st_file_attributes & 0x406
                            and len(item.path) <= 500), key=str.casefold)
    except OSError:
        require(False, error)
    return {"path": str(folder), "parent": str(folder.parent) if folder.parent != folder else "", "folders": names}


def write_record(record):
    history_dir.mkdir(exist_ok=True)
    file = history_dir / (record["id"] + ".json")
    temporary = file.with_suffix(".tmp")
    temporary.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    temporary.replace(file)


def history():
    with lock:
        result = []
        for path in sorted(history_dir.glob("*.json"), reverse=True)[:30]:
            try:
                record = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if record["state"] == "running" and record["id"] != running:
                record.update(state="failed", message="سرویس پیش از پایان پشتیبان‌گیری متوقف شد.")
            result.append(record)
        return result


def start(kind, value, user):
    global running
    folder = destination_path(kind, value)
    now = datetime.now(timezone.utc)
    identifier = now.strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex[:12]
    name = "nodra-" + identifier + ".dump"
    record = {
        "id": identifier,
        "started": now.isoformat(),
        "kind": kind,
        "user": user,
        "path": str(folder / name),
        "state": "running",
    }
    with lock:
        require(running is None, "یک پشتیبان‌گیری در حال اجراست.")
        write_record(record)
        running = identifier
        worker = threading.Thread(target=run_backup, args=(record, folder, name), daemon=True)
        try:
            worker.start()
        except RuntimeError:
            running = None
            record.update(state="failed", message="شروع پشتیبان‌گیری انجام نشد.")
            write_record(record)
            raise
    return record.copy()


def run_backup(record, folder, name):
    global running
    try:
        if folder == DATA / "backups":
            folder.mkdir(exist_ok=True)
        if not folder.is_dir():
            raise FileNotFoundError()
        with TemporaryDirectory(prefix="backup-", dir=DATA) as temporary:
            dump = Path(temporary) / name
            env = {**os.environ, "PGPASSWORD": CONFIG["password"]}
            subprocess.run(
                [str(BIN / "pg_dump.exe"), "--host", CONFIG["host"], "--port", str(CONFIG["port"]),
                 "--username", CONFIG["user"], "--no-password", "--format=custom", "--file", str(dump),
                 CONFIG["dbname"]],
                check=True, timeout=1800, env=env, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, creationflags=HIDE,
            )
            subprocess.run(
                [str(BIN / "pg_restore.exe"), "--list", str(dump)], check=True, timeout=30,
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=HIDE,
            )
            partial = None
            try:
                with NamedTemporaryFile(prefix=name + "-", suffix=".partial", dir=folder, delete=False) as target:
                    partial = Path(target.name)
                    with dump.open("rb") as source:
                        shutil.copyfileobj(source, target, 1024 * 1024)
                    target.flush()
                    os.fsync(target.fileno())
                partial.replace(folder / name)
            finally:
                if partial:
                    partial.unlink(missing_ok=True)
            record.update(state="ready", bytes=dump.stat().st_size)
    except OSError as error:
        log.warning("Backup destination failed (%s)", type(error).__name__)
        record.update(state="failed", message="پوشهٔ مقصد در دسترس نیست یا اجازهٔ نوشتن ندارد.")
    except (subprocess.SubprocessError, ValueError) as error:
        log.warning("Database backup failed (%s)", type(error).__name__)
        record.update(state="failed", message="ساخت یا بررسی نسخهٔ پشتیبان انجام نشد.")
    finally:
        with lock:
            try:
                write_record(record)
            finally:
                running = None
