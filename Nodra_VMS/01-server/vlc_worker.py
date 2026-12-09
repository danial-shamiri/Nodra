"""Run VLC with an input location received through a private pipe."""

import ctypes as ct
import msvcrt
import os
import sys
import time
from pathlib import Path

VLC = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "VideoLAN" / "VLC"


def main():
    location = sys.stdin.buffer.read(8193)
    if not location or len(location) > 8192:
        return 2
    msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)
    with os.add_dll_directory(str(VLC)):
        vlc = ct.CDLL(str(VLC / "libvlc.dll"))
        return play(vlc, location, live="--live" in sys.argv[1:])


def play(vlc, location, *, live=False):
    def bind(name, result, *arguments):
        function = getattr(vlc, "libvlc_" + name)
        function.restype = result
        function.argtypes = arguments
        return function

    pointer = ct.c_void_p
    new = bind("new", pointer, ct.c_int, ct.POINTER(ct.c_char_p))
    release = bind("release", None, pointer)
    media_new = bind("media_new_location", pointer, pointer, ct.c_char_p)
    media_option = bind("media_add_option", None, pointer, ct.c_char_p)
    media_release = bind("media_release", None, pointer)
    player_new = bind("media_player_new_from_media", pointer, pointer)
    player_release = bind("media_player_release", None, pointer)
    player_play = bind("media_player_play", ct.c_int, pointer)
    player_state = bind("media_player_get_state", ct.c_int, pointer)
    player_stop = bind("media_player_stop", None, pointer)

    args = (b"--quiet", b"--no-audio", b"--rtsp-tcp")
    instance = new(len(args), (ct.c_char_p * len(args))(*args))
    if not instance:
        return 2
    try:
        media = media_new(instance, location)
        if not media:
            return 2
        try:
            mux = b"ts{shaping=40,pcr=20}" if live else b"ts"
            if live:
                media_option(media, b":network-caching=250")
            media_option(media, b":sout=#standard{access=file,mux=" + mux + b",dst=-}")
            player = player_new(media)
        finally:
            media_release(media)
        if not player:
            return 2
        try:
            if player_play(player) != 0:
                return 2
            while True:
                state = player_state(player)
                if state in (5, 6, 7):
                    return 0 if state == 6 else 2
                time.sleep(0.1)
        finally:
            player_stop(player)
            player_release(player)
    finally:
        release(instance)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError):
        sys.exit(2)
