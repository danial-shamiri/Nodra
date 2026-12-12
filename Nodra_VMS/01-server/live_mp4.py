"""Package live and recorded video for the wall without decoding it on the server."""

from struct import unpack, unpack_from

COPY_OPTIONS = (
    "-c:v",
    "copy",
    "-movflags",
    "empty_moov+default_base_moof+frag_keyframe+skip_trailer",
    "-frag_duration",
    "200000",
    "-flush_packets",
    "1",
    "-f",
    "mp4",
)
INIT, SYNC, DELTA = b"\x01", b"\x02", b"\x03"
MAX_BOX = 4 * 1024 * 1024


def replay_options(duration):
    # Keep recorder timestamps and compressed frames. Only change the container.
    return (
        "-nostdin", "-loglevel", "error", "-f", "mpegts",
        "-probesize", "2000000", "-analyzeduration", "5000000",
        "-i", "pipe:0", "-map", "0:v:0", "-an", "-t", str(duration),
        *COPY_OPTIONS, "pipe:1",
    )


def boxes(data):
    """Read the standard eight-byte box headers written by the live MP4 muxer."""
    view = memoryview(data)
    offset = 0
    while offset + 8 <= len(view):
        size, kind = unpack_from("!I4s", view, offset)
        if not 8 <= size <= len(view) - offset:
            raise ValueError("Invalid MP4 box size")
        yield kind, view[offset + 8 : offset + size]
        offset += size


def child(data, *path):
    for wanted in path:
        for kind, body in boxes(data):
            if kind == wanted:
                data = body
                break
        else:
            raise ValueError("Missing MP4 box")
    return data


def codec_string(moov):
    descriptions = child(moov, b"trak", b"mdia", b"minf", b"stbl", b"stsd")
    for tag, sample in boxes(descriptions[8:]):
        if tag in (b"avc1", b"avc3"):
            config = child(sample[78:], b"avcC")
            if len(config) >= 4:
                return tag.decode() + "." + bytes(config[1:4]).hex().upper()
        if tag in (b"hvc1", b"hev1"):
            config = child(sample[78:], b"hvcC")
            if len(config) >= 13:
                profile = config[1]
                space = ("", "A", "B", "C")[profile >> 6]
                compat = int(f"{int.from_bytes(config[2:6]):032b}"[::-1], 2)
                tier = "H" if profile & 32 else "L"
                constraints = "".join(f".{byte:02X}" for byte in bytes(config[6:12]).rstrip(b"\0"))
                return f"{tag.decode()}.{space}{profile & 31}.{compat:X}.{tier}{config[12]}{constraints}"
    raise ValueError("Unsupported live codec")


def begins_with_sync(moof):
    traf = child(moof, b"traf")
    tfhd = child(traf, b"tfhd")
    trun = child(traf, b"trun")
    flags = int.from_bytes(trun[1:4])
    offset = 8 + (4 if flags & 1 else 0)
    if flags & 4:
        sample_flags = unpack_from("!I", trun, offset)[0]
    elif flags & 0x400:
        offset += 4 * (bool(flags & 0x100) + bool(flags & 0x200))
        sample_flags = unpack_from("!I", trun, offset)[0]
    else:
        defaults = int.from_bytes(tfhd[1:4])
        if not defaults & 0x20:
            return False
        offset = 8 + (8 if defaults & 1 else 0)
        offset += 4 * sum(bool(defaults & flag) for flag in (2, 8, 16))
        sample_flags = unpack_from("!I", tfhd, offset)[0]
    return not sample_flags & 0x10000


def packets(stream):
    ftyp = moof = None
    while header := stream.read(8):
        if len(header) != 8:
            break
        size, kind = unpack("!I4s", header)
        if not 8 <= size <= MAX_BOX:
            raise ValueError("Invalid live MP4 box size")
        body = stream.read(size - 8)
        if len(body) != size - 8:
            break
        if kind == b"ftyp":
            ftyp = header + body
        elif kind == b"moov" and ftyp:
            yield INIT + codec_string(body).encode("ascii") + b"\0" + ftyp + header + body
        elif kind == b"moof":
            moof = header + body
            flag = SYNC if begins_with_sync(body) else DELTA
        elif kind == b"mdat" and moof:
            yield flag + moof + header + body
            moof = None
