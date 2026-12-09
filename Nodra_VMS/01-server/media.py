"""Video acquisition and clip export."""

import subprocess
import sys
import threading
from datetime import datetime, timezone
from functools import lru_cache

from security import require
from settings import DATA, FF, HIDE, SERVER, log
from storage import db

media_slots = threading.BoundedSemaphore(32)

# VLC sends MPEG-TS over the pipe. Limit codec probing without discarding the first keyframe.
LIVE_INPUT = ("-f", "mpegts", "-probesize", "262144", "-analyzeduration", "500000", "-fpsprobesize", "0")


@lru_cache(maxsize=1)
def replay_encoder():
    result = subprocess.run(
        [FF, "-hide_banner", "-encoders"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        check=True,
        timeout=5,
        creationflags=HIDE,
    )
    encoders = {
        fields[1]
        for line in result.stdout.splitlines()
        if len(fields := line.split()) > 1 and fields[0].startswith("V")
    }
    if "libx264" in encoders:
        return ["-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency"]
    if "h264_mf" in encoders:
        return ["-c:v", "h264_mf", "-b:v", "2500k", "-bf", "0"]
    require(False, "نسخهٔ FFmpeg روی سرور رمزگذار H.264 ندارد.")


def ingest(location, *, live=False):
    encoded = location.encode()
    require(len(encoded) <= 8192, "مسیر جریان ویدئو بیش از حد طولانی است.")
    command = [sys.executable, "-B", str(SERVER / "vlc_worker.py")]
    if live:
        command.append("--live")
    worker = subprocess.Popen(
        command,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        creationflags=HIDE,
    )
    try:
        with worker.stdin:
            worker.stdin.write(encoded)
        return worker
    except Exception:
        kill(worker)
        raise


def kill(process):
    if process is not None:
        if process.poll() is None:
            process.kill()
        process.wait()
        if process.stdout is not None:
            process.stdout.close()


def archive_path(d, start, end):
    path = d["archive"]
    if not path and d["stream"].startswith("/cam/realmonitor?"):
        path = "/cam/playback?channel={n}&starttime={start_local}&endtime={end_local}"
    require(path, "برای این رکوردر مسیر بازپخش را تنظیم کنید")
    a = datetime.fromtimestamp(start, timezone.utc)
    b = datetime.fromtimestamp(end, timezone.utc)
    for key, val in [("start", a), ("end", b)]:
        path = path.replace("{" + key + "}", val.strftime("%Y%m%dT%H%M%SZ")).replace(
            "{" + key + "_local}", val.astimezone().strftime("%Y_%m_%d_%H_%M_%S")
        )
    token = d["token"] or ""
    manual_number = token.removeprefix("manual-") if token.startswith("manual-") else ""
    return path.replace("{n}", manual_number if manual_number.isdecimal() else str(d["number"]))


def export_job(num, src, duration):
    dest = DATA / (str(num) + ".mp4")
    pending = dest.with_suffix(".partial")
    vl = None
    try:
        vl = ingest(src)
        subprocess.run(
            [
                FF,
                "-nostdin",
                "-loglevel",
                "error",
                "-y",
                "-i",
                "pipe:0",
                "-t",
                str(duration),
                "-map",
                "0:v:0",
                "-an",
                "-c:v",
                "copy",
                "-movflags",
                "+faststart",
                "-f",
                "mp4",
                str(pending),
            ],
            stdin=vl.stdout,
            stderr=subprocess.DEVNULL,
            check=True,
            timeout=duration + 35,
            creationflags=HIDE,
        )
        require(pending.stat().st_size > 1000, "empty")
        pending.replace(dest)
        state = "آماده"
    except Exception:
        log.error("Clip %d failed", num)
        pending.unlink(missing_ok=True)
        state = "خطا در دریافت آرشیو"
    finally:
        kill(vl)
        media_slots.release()
    with db() as c:
        c.execute("UPDATE clips SET state=%s WHERE id=%s", (state, num))
    if state == "آماده":
        log.info("Clip %d ready", num)
