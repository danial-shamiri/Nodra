import os
import subprocess
import threading
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from psycopg.types.json import Jsonb

from integrations import uri
from media import LIVE_INPUT, ingest, kill, media_slots
from security import require
from settings import DATA, FF, HIDE, log
from storage import db

MAX_CAMERAS = 10
MODEL = Path(os.environ.get("NODRA_YOLO_MODEL", DATA / "models" / "yolox_nano.onnx"))


class Capture:
    def __init__(self, channel, size):
        self.channel = channel
        self.size = size
        self.closed = threading.Event()
        self.lock = threading.Lock()
        self.decoder = None
        self.last_frame = 0
        self.latest = None
        self.processed = deque(maxlen=30)
        self.state = "connecting"
        self.thread = threading.Thread(target=self.run, name="yolo-camera", daemon=True)
        self.thread.start()

    def run(self):
        size = self.size
        channel = self.channel
        path = channel["sub_stream"] or channel["stream"]
        filters = (
            f"fps=1,scale={size}:{size}:force_original_aspect_ratio=decrease:"
            f"force_divisible_by=2,pad={size}:{size}:0:0:0x727272,format=bgr24"
        )
        command = [
            FF, "-nostdin", "-loglevel", "error", *LIVE_INPUT, "-threads", "1",
            "-i", "pipe:0", "-map", "0:v:0", "-an", "-filter_threads", "1",
            "-vf", filters, "-threads", "1", "-f", "rawvideo", "-flush_packets", "1", "pipe:1",
        ]
        while not self.closed.is_set():
            if not media_slots.acquire(False):
                self.state = "busy"
                self.closed.wait(2)
                continue
            worker = decoder = None
            try:
                self.state = "connecting"
                source = uri(channel, path)
                worker = ingest(source, live=True)
                decoder = subprocess.Popen(
                    command, stdin=worker.stdout, stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL, creationflags=HIDE,
                )
                with self.lock:
                    self.decoder = decoder
                    self.last_frame = time.monotonic()
                frame_size = size * size * 3
                while not self.closed.is_set():
                    frame = decoder.stdout.read(frame_size)
                    if len(frame) != frame_size:
                        break
                    with self.lock:
                        self.last_frame = time.monotonic()
                        self.latest = (self.last_frame, datetime.now(timezone.utc), frame)
                        self.state = "streaming"
            except (OSError, ValueError):
                pass
            finally:
                with self.lock:
                    self.decoder = None
                    self.latest = None
                try:
                    kill(decoder)
                finally:
                    try:
                        kill(worker)
                    finally:
                        media_slots.release()
            self.state = "offline"
            self.closed.wait(2)

    def take(self, now):
        with self.lock:
            if self.decoder is not None and now - self.last_frame > 15:
                self.kill_decoder()
            latest, self.latest = self.latest, None
        if latest and now - latest[0] <= 3:
            return latest[1:]
        return None

    def kill_decoder(self):
        if self.decoder is not None and self.decoder.poll() is None:
            try:
                self.decoder.kill()
            except ProcessLookupError:
                pass

    def stop(self):
        self.closed.set()
        with self.lock:
            self.kill_decoder()

    def summary(self, now):
        while self.processed and now - self.processed[0] > 30:
            self.processed.popleft()
        return {"id": self.channel["id"], "state": self.state, "frames_30s": len(self.processed)}


def configure(connection, ids):
    require(
        isinstance(ids, list) and len(ids) <= MAX_CAMERAS
        and all(type(value) is int and 0 < value <= 2147483647 for value in ids)
        and len(set(ids)) == len(ids),
        "حداکثر ۱۰ دوربین متفاوت انتخاب کنید.",
    )
    connection.execute("SELECT pg_advisory_xact_lock(19836128)")
    channels = connection.execute(
        "SELECT id FROM channels WHERE id=ANY(%s) ORDER BY id FOR KEY SHARE", (ids,)
    ).fetchall()
    require(len(channels) == len(ids), "یکی از کانال‌های انتخاب‌شده یافت نشد.")
    connection.execute("DELETE FROM yolo_channels WHERE NOT (channel_id=ANY(%s))", (ids,))
    connection.execute(
        "INSERT INTO yolo_channels(channel_id) SELECT id FROM channels WHERE id=ANY(%s) "
        "ON CONFLICT DO NOTHING", (ids,),
    )


class Analysis:
    def __init__(self):
        self.closed = threading.Event()
        self.status = {"model": "idle", "cameras": []}
        self.captures = {}
        self.thread = threading.Thread(target=self.run, name="yolo-analysis", daemon=True)

    def report(self, connection):
        selected = connection.execute("SELECT channel_id FROM yolo_channels ORDER BY channel_id").fetchall()
        recent = connection.execute(
            """SELECT uid::text, sampled_at, camera_id, camera_name, objects
               FROM yolo_detections WHERE sampled_at >= now() - interval '15 minutes'
               ORDER BY sampled_at DESC, uid DESC LIMIT 50"""
        ).fetchall()
        return {
            **self.status,
            "selected": [row["channel_id"] for row in selected],
            "recent": [{**row, "sampled_at": row["sampled_at"].isoformat()} for row in recent],
        }

    def reconcile(self, channels, size):
        selected = {channel["id"]: channel for channel in channels}
        for channel_id, capture in list(self.captures.items()):
            if capture.channel != selected.get(channel_id) or not capture.thread.is_alive():
                capture.stop()
                if not capture.thread.is_alive():
                    del self.captures[channel_id]
        for channel_id, channel in selected.items():
            if channel_id not in self.captures:
                self.captures[channel_id] = Capture(channel, size)

    def run(self):
        detector = None
        next_load = next_cleanup = 0
        load_state = "idle"
        try:
            while not self.closed.is_set():
                started = time.monotonic()
                try:
                    with db() as connection:
                        channels = connection.execute(
                            """SELECT c.id, c.name, c.path AS stream, c.sub_path AS sub_stream,
                                      d.ip, d.rtsp, d.username, d.secret
                               FROM yolo_channels y JOIN channels c ON c.id=y.channel_id
                               JOIN devices d ON d.id=c.device ORDER BY c.id LIMIT 10"""
                        ).fetchall()
                        if started >= next_cleanup:
                            connection.execute(
                                "DELETE FROM yolo_detections WHERE sampled_at < now() - interval '15 minutes'"
                            )
                            next_cleanup = started + 60
                    if channels and detector is None and started >= next_load:
                        next_load = started + 10
                        load_state = "missing_model"
                        if MODEL.is_file():
                            load_state = "loading"
                            self.status = {"model": load_state, "cameras": []}
                            try:
                                from yolo_model import Detector, SIZE

                                detector = Detector(MODEL)
                            except Exception as error:
                                load_state = "model_error"
                                log.warning("YOLO model unavailable (%s)", type(error).__name__)
                    self.reconcile(channels if detector else [], SIZE if detector else 0)
                    if detector:
                        self.process(detector)
                    self.status = {
                        "model": ("ready" if detector else load_state) if channels else "idle",
                        "cameras": [capture.summary(time.monotonic()) for capture in self.captures.values()],
                    }
                except Exception as error:
                    self.status = {"model": "analysis_error", "cameras": []}
                    log.warning("YOLO analysis failed (%s)", type(error).__name__)
                    if self.closed.wait(2):
                        break
                self.closed.wait(max(0, 1 - (time.monotonic() - started)))
        finally:
            for capture in self.captures.values():
                capture.stop()
            for capture in self.captures.values():
                capture.thread.join(timeout=3)

    def process(self, detector):
        recent = []
        for capture in self.captures.values():
            if capture.closed.is_set():
                continue
            sample = capture.take(time.monotonic())
            if sample is None:
                continue
            sampled_at, frame = sample
            objects = detector.detect(frame)
            capture.processed.append(time.monotonic())
            if objects:
                channel = capture.channel
                recent.append((uuid4(), sampled_at, channel["name"] or "", Jsonb(objects), channel["id"]))
        if recent:
            with db() as connection, connection.cursor() as cursor:
                cursor.executemany(
                    """INSERT INTO yolo_detections(uid, sampled_at, camera_name, objects, camera_id)
                       SELECT %s, %s, %s, %s, channel_id FROM yolo_channels WHERE channel_id=%s""",
                    recent,
                )


analysis = Analysis()
