"""Low-rate network and video checks for the dashboard."""

import ipaddress
import random
import re
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from urllib import request

from integrations import NoRedirect, endpoint, uri
from media import LIVE_INPUT, ingest, kill, media_slots
from security import protect
from settings import FF, HIDE, log
from storage import camera, db

PING_PERIOD = 30
VIDEO_PERIOD = 300
VIDEO_TIMEOUT = 12

video_lock = threading.Lock()
manual_lock = threading.Lock()
manual_check = None


def ping_camera(ip):
    try:
        address = ipaddress.ip_address(ip)
        result = subprocess.run(
            ["ping.exe", "-n", "1", "-w", "3000", str(address)],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=5,
            creationflags=HIDE,
        )
        reply = rb"\bTTL\s*=" if address.version == 4 else rb"\btime[=<]\s*\d+\s*ms"
        return "سالم" if re.search(reply, result.stdout, re.I) else "قطع"
    except subprocess.TimeoutExpired:
        return "قطع"
    except (OSError, ValueError):
        return ""


def normalize_mac(mac):
    raw = re.sub(r"[:-]", "", mac).upper()
    if not re.fullmatch(r"[0-9A-F]{12}", raw) or raw in ("000000000000", "FFFFFFFFFFFF"):
        return ""
    return ":".join(raw[i : i + 2] for i in range(0, 12, 2))


def recorder_macs(device):
    base = f"{device['scheme']}://{endpoint(device['ip'])}:{device['port']}"
    auth = request.HTTPPasswordMgrWithDefaultRealm()
    auth.add_password(None, base, device["username"], protect(device["secret"], True))
    opener = request.build_opener(
        request.ProxyHandler({}), NoRedirect(), request.HTTPDigestAuthHandler(auth)
    )
    with opener.open(
        base + "/cgi-bin/configManager.cgi?action=getConfig&name=RemoteDevice", timeout=5
    ) as response:
        payload = response.read(1_000_000).decode(errors="replace")
    records = {}
    for line in payload.splitlines():
        match = re.fullmatch(r"table\.RemoteDevice\.(.+)\.(Enable|Address|Mac)=(.*)", line)
        if match:
            row, key, value = match.groups()
            records.setdefault(row, {})[key] = value.strip()
    return {
        row["Address"]: mac
        for row in records.values()
        if row.get("Enable") == "true"
        and row.get("Address")
        and (mac := normalize_mac(row.get("Mac", "")))
    }


def neighbor_macs():
    result = subprocess.run(
        ["arp.exe", "-a"],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        timeout=5,
        creationflags=HIDE,
    )
    entries = re.findall(
        rb"^\s*(\d+\.\d+\.\d+\.\d+)\s+([0-9a-f:-]{17})\s+", result.stdout, re.MULTILINE | re.IGNORECASE
    )
    return {ip.decode(): mac for ip, raw in entries if (mac := normalize_mac(raw.decode()))}


def refresh_macs(addresses):
    checked_at = time.time()
    with db() as c:
        devices = c.execute(
            "SELECT * FROM devices WHERE EXISTS (SELECT 1 FROM channels "
            "WHERE device=devices.id AND path LIKE '/cam/realmonitor?%' AND camera_ip<>'')"
        ).fetchall()
    found = {}
    for device in devices:
        try:
            found.update(recorder_macs(device))
        except (OSError, ValueError):
            continue
    try:
        for ip, mac in neighbor_macs().items():
            found.setdefault(ip, mac)
    except (OSError, subprocess.TimeoutExpired):
        pass
    with db() as c, c.cursor() as cursor:
        cursor.executemany(
            """INSERT INTO channel_monitoring (channel_id, mac_ip, camera_mac, mac_checked_at)
               SELECT id, camera_ip, %s, %s FROM channels WHERE camera_ip=%s ORDER BY id
               ON CONFLICT (channel_id) DO UPDATE SET mac_ip=EXCLUDED.mac_ip,
                   camera_mac=EXCLUDED.camera_mac, mac_checked_at=EXCLUDED.mac_checked_at
               WHERE channel_monitoring.mac_checked_at IS NULL
                   OR channel_monitoring.mac_checked_at <= EXCLUDED.mac_checked_at""",
            [(found[ip], checked_at, ip) for ip in sorted(addresses) if ip in found],
        )


def save_ping(replies, checked_at):
    with db() as c, c.cursor() as cursor:
        cursor.executemany(
            """INSERT INTO channel_monitoring (channel_id, ping_ip, ping_status, ping_checked_at)
               SELECT id, camera_ip, %s, %s FROM channels WHERE camera_ip=%s ORDER BY id
               ON CONFLICT (channel_id) DO UPDATE SET ping_ip=EXCLUDED.ping_ip,
                   ping_status=EXCLUDED.ping_status, ping_checked_at=EXCLUDED.ping_checked_at
               WHERE channel_monitoring.ping_checked_at IS NULL
                   OR channel_monitoring.ping_checked_at <= EXCLUDED.ping_checked_at""",
            [(status, checked_at, ip) for ip, status in sorted(replies.items()) if status],
        )


def camera_addresses():
    with db() as c:
        return [row["camera_ip"] for row in c.execute("SELECT DISTINCT camera_ip FROM channels WHERE camera_ip<>''")]


def network_loop():
    with ThreadPoolExecutor(max_workers=16) as pool:
        while True:
            started = time.monotonic()
            try:
                addresses = camera_addresses()
                checked_at = time.time()
                save_ping(dict(zip(addresses, pool.map(ping_camera, addresses))), checked_at)
            except Exception:
                log.warning("Camera network check failed")
            time.sleep(max(0, PING_PERIOD - (time.monotonic() - started)))


def mac_loop():
    time.sleep(4)
    while True:
        try:
            refresh_macs(camera_addresses())
        except Exception:
            log.warning("Camera MAC lookup failed")
        time.sleep(VIDEO_PERIOD)


def sample_frame(channel):
    if not media_slots.acquire(False):
        return ""
    worker = None
    try:
        path = channel["sub_stream"] or channel["stream"]
        worker = ingest(uri(channel, path), live=True)
        result = subprocess.run(
            [
                FF,
                "-nostdin",
                "-loglevel",
                "error",
                "-abort_on",
                "empty_output",
                *LIVE_INPUT,
                "-threads",
                "1",
                "-i",
                "pipe:0",
                "-map",
                "0:v:0",
                "-frames:v",
                "1",
                "-f",
                "null",
                "-",
            ],
            stdin=worker.stdout,
            stderr=subprocess.DEVNULL,
            timeout=VIDEO_TIMEOUT,
            creationflags=HIDE,
        )
        return "available" if result.returncode == 0 else "unavailable"
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return "unavailable"
    finally:
        try:
            kill(worker)
        finally:
            media_slots.release()


def check_video(channel_id):
    with video_lock:
        channel = camera(channel_id)
        status = sample_frame(channel)
        if status:
            with db() as c:
                c.execute(
                    """INSERT INTO channel_monitoring
                           (channel_id, video_ip, video_path, video_sub_path, video_status, video_checked_at)
                       SELECT id, camera_ip, path, sub_path, %s, %s FROM channels
                       WHERE id=%s AND camera_ip=%s AND path=%s AND sub_path=%s
                       ON CONFLICT (channel_id) DO UPDATE SET video_ip=EXCLUDED.video_ip,
                           video_path=EXCLUDED.video_path, video_sub_path=EXCLUDED.video_sub_path,
                           video_status=EXCLUDED.video_status, video_checked_at=EXCLUDED.video_checked_at""",
                    (status, time.time(), channel_id, channel["camera_ip"], channel["stream"], channel["sub_stream"]),
                )
        return status


def manual_snapshot():
    with manual_lock:
        if manual_check is None:
            return None
        return {**manual_check, "results": [dict(row) for row in manual_check["results"]]}


def start_manual_check():
    global manual_check
    with manual_lock:
        if manual_check is not None and manual_check["running"]:
            return
        with db() as c:
            cameras = [
                dict(row)
                for row in c.execute(
                    "SELECT channels.id,channels.name,camera_ip,devices.name AS recorder "
                    "FROM channels JOIN devices ON device=devices.id ORDER BY devices.id,channels.id"
                )
            ]
        manual_check = {
            "running": True,
            "ping_done": False,
            "started": int(time.time()),
            "finished": None,
            "results": [
                {key: row[key] for key in ("id", "name", "recorder")} | {"ping": "", "video": ""}
                for row in cameras
            ],
        }
        job = manual_check
    threading.Thread(target=run_manual_check, args=(job, cameras), daemon=True).start()


def run_manual_check(job, cameras):
    try:
        addresses = {row["camera_ip"] for row in cameras if row["camera_ip"]}
        checked_at = time.time()
        with ThreadPoolExecutor(max_workers=8) as pool:
            replies = dict(zip(addresses, pool.map(ping_camera, addresses)))
        with manual_lock:
            for row, camera_row in zip(job["results"], cameras):
                row["ping"] = replies.get(camera_row["camera_ip"], "")
            job["ping_done"] = True
        save_ping(replies, checked_at)
        for row in job["results"]:
            try:
                status = check_video(row["id"])
            except (OSError, ValueError):
                status = ""
            with manual_lock:
                row["video"] = status or "skipped"
    except Exception as error:
        log.warning("Manual camera check failed (%s)", type(error).__name__)
    finally:
        with manual_lock:
            for row in job["results"]:
                if not row["video"]:
                    row["video"] = "skipped"
            job["running"] = False
            job["finished"] = int(time.time())


def video_loop():
    while True:
        started = time.monotonic()
        try:
            with db() as c:
                channels = [row["id"] for row in c.execute("SELECT id FROM channels")]
            random.shuffle(channels)
            spacing = (VIDEO_PERIOD - VIDEO_TIMEOUT) / max(1, len(channels))
            for index, channel_id in enumerate(channels):
                due = started + (index + random.random()) * spacing
                time.sleep(max(0, due - time.monotonic()))
                try:
                    with manual_lock:
                        manual_running = manual_check is not None and manual_check["running"]
                    if not manual_running:
                        check_video(channel_id)
                except ValueError:
                    continue
                except Exception as error:
                    log.warning("Camera %d video sample failed (%s)", channel_id, type(error).__name__)
        except Exception:
            log.warning("Camera video sample failed")
        time.sleep(max(0, VIDEO_PERIOD - (time.monotonic() - started)))
