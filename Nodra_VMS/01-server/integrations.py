"""ONVIF camera discovery and stream addresses."""

import base64
import hashlib
import ipaddress
import os
import re
from contextlib import closing
from datetime import datetime, timezone
from html import escape
from urllib import error, parse, request
from xml.etree import ElementTree as ET

from security import protect, require


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def endpoint(ip):
    return "[" + ip + "]" if ":" in ip else ip


def disk_reading(slot, status, smart, percent, temperature):
    def number(value, minimum, maximum):
        try:
            result = float(str(value).strip().removesuffix("%"))
            return result if minimum <= result <= maximum else None
        except ValueError:
            return None

    return {
        "slot": str(slot).strip()[:32],
        "status": str(status or "").strip()[:64],
        "smart": str(smart or "").strip()[:64],
        "health_percent": number(percent, 0, 100),
        "temperature_c": number(temperature, -20, 120),
    }


def hikvision_disks(body):
    root = ET.fromstring(body)
    if root.tag.rsplit("}", 1)[-1].lower() != "hddlist":
        return None
    disks = []
    for item in root:
        if item.tag.rsplit("}", 1)[-1].lower() != "hdd":
            continue
        values = {node.tag.rsplit("}", 1)[-1].lower(): node.text for node in item}
        if values.get("id"):
            disks.append(disk_reading(
                values["id"], values.get("status"), values.get("smartstatus"),
                values.get("healthpercent"), values.get("temperature"),
            ))
    return disks


def dahua_disks(body):
    entries = {}
    details = {}
    for line in body.decode("utf-8", "replace").splitlines():
        key, _, value = line.partition("=")
        match = re.fullmatch(r"(?:table\.)?list\[(\d{1,3})\]\.([A-Za-z]+)", key.strip())
        if match:
            index, field = match.groups()
            entries.setdefault(int(index), {})[field.lower()] = value.strip()
            continue
        match = re.fullmatch(r"(?:table\.)?list\[(\d{1,3})\]\.Detail\[(\d{1,3})\]\.([A-Za-z]+)", key.strip(), re.I)
        if match:
            index, partition, field = match.groups()
            details.setdefault(int(index), {}).setdefault(int(partition), {})[field.lower()] = value.strip()
    if not entries and not details:
        return [] if body.strip() in (b"list=[]", b"list=null") else None
    disks = []
    for index in sorted(entries.keys() | details.keys()):
        partitions = list(details.get(index, {}).values())
        values = entries.get(index, {})
        if not any(key in entry for entry in [values, *partitions]
                   for key in ("name", "state", "status", "smartstatus", "iserror", "totalbytes")):
            continue
        state = values.get("state") or values.get("status")
        flags = {part.get("iserror", "").lower() for part in partitions}
        if flags & {"true", "1"}:
            state = "Error reported"
        elif not state and flags & {"false", "0"}:
            state = "No error reported"
        if not state:
            state = next((p.get("state") or p.get("status") for p in partitions
                          if p.get("state") or p.get("status")), None)
        disks.append(disk_reading(
            index + 1, state,
            values.get("smartstatus"), values.get("healthpercent"), values.get("temperature"),
        ))
    return disks or None


def recorder_disks(device, password):
    base = f'{device["scheme"]}://{endpoint(device["ip"])}:{device["port"]}'
    manager = request.HTTPPasswordMgrWithDefaultRealm()
    manager.add_password(None, base, device["username"], password)
    opener = request.build_opener(
        request.ProxyHandler({}), NoRedirect(), request.HTTPDigestAuthHandler(manager)
    )
    providers = (
        ("Hikvision", "/ISAPI/ContentMgmt/Storage/hdd", hikvision_disks),
        ("Dahua", "/cgi-bin/storageDevice.cgi?action=getDeviceAllInfo", dahua_disks),
    )
    forbidden = False
    for vendor, path, decode in providers:
        try:
            with opener.open(base + path, timeout=4) as response:
                body = response.read(524_289)
            if len(body) > 524_288:
                continue
            disks = decode(body)
        except error.HTTPError as failure:
            with closing(failure):
                if failure.code in (401, 403):
                    forbidden = True
            continue
        except (ValueError, ET.ParseError):
            continue
        except (OSError, error.URLError):
            return {"status": "unavailable", "disks": []}
        if disks is not None:
            return {"status": "ok", "vendor": vendor, "disks": disks}
    return {"status": "denied" if forbidden else "unsupported", "disks": []}


def xmlcall(dev, password, path, body):
    base = dev["scheme"] + "://" + endpoint(dev["ip"]) + ":" + str(dev["port"])
    user = dev["username"]
    nonce = os.urandom(18)
    created = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    digest = base64.b64encode(
        hashlib.sha1(nonce + created.encode() + password.encode()).digest()
    ).decode()
    ws = "http://docs.oasis-open.org/wss/2004/01/"
    sec = ws + "oasis-200401-wss-wssecurity-secext-1.0.xsd"
    util = ws + "oasis-200401-wss-wssecurity-utility-1.0.xsd"
    token = ws + "oasis-200401-wss-username-token-profile-1.0#PasswordDigest"
    envelope = f'<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:d="http://www.onvif.org/ver10/device/wsdl" xmlns:m="http://www.onvif.org/ver10/media/wsdl" xmlns:t="http://www.onvif.org/ver10/schema"><s:Header><w:Security xmlns:w="{sec}" xmlns:u="{util}"><w:UsernameToken><w:Username>{escape(user)}</w:Username><w:Password Type="{token}">{digest}</w:Password><w:Nonce>{base64.b64encode(nonce).decode()}</w:Nonce><u:Created>{created}</u:Created></w:UsernameToken></w:Security></s:Header><s:Body>{body}</s:Body></s:Envelope>'
    manager = request.HTTPPasswordMgrWithDefaultRealm()
    manager.add_password(None, base, user, password)
    opener = request.build_opener(
        request.ProxyHandler({}), NoRedirect(), request.HTTPDigestAuthHandler(manager)
    )
    req = request.Request(
        base + path,
        data=envelope.encode(),
        headers={"Content-Type": "application/soap+xml; charset=utf-8"},
    )
    with opener.open(req, timeout=5) as r:
        root = ET.fromstring(r.read(2_000_000))
    require(root.find(".//{*}Fault") is None, "رکوردر درخواست ONVIF را نپذیرفت")
    return root


def rtsp_path(value):
    require(
        value.startswith("/") and not value.startswith("//") and not any(ord(ch) < 32 for ch in value),
        "مسیر RTSP باید با / شروع شود",
    )
    return value


def recording_ips(dev, password, profiles):
    """Resolve recording-source addresses through the job's media profile token."""
    namespace = "http://www.onvif.org/ver10/recording/wsdl"
    services = xmlcall(
        dev,
        password,
        "/onvif/device_service",
        "<d:GetServices><d:IncludeCapability>false</d:IncludeCapability></d:GetServices>",
    )
    for service in services.findall(".//{*}Service"):
        if service.findtext("{*}Namespace") == namespace:
            path = parse.urlsplit(service.findtext("{*}XAddr") or "").path
            break
    else:
        return {}
    if not path.startswith("/") or path.startswith("//"):
        return {}

    def call(method):
        return xmlcall(dev, password, path, f'<r:{method} xmlns:r="{namespace}"/>')

    addresses = {}
    for item in call("GetRecordings").findall(".//{*}RecordingItem"):
        address = item.findtext("./{*}Configuration/{*}Source/{*}Address") or ""
        try:
            ip = ipaddress.ip_address(
                parse.urlsplit(address).hostname if "://" in address else address.strip()
            )
        except ValueError:
            continue
        if not (ip.is_loopback or ip.is_unspecified or ip.is_multicast or str(ip) == dev["ip"]):
            addresses[item.findtext("{*}RecordingToken")] = str(ip)
    if not addresses:
        return {}
    candidates = {}
    for job in call("GetRecordingJobs").findall(".//{*}JobConfiguration"):
        ip = addresses.get(job.findtext("{*}RecordingToken"))
        sources = job.findall("./{*}Source/{*}SourceToken")
        if not ip or len(sources) != 1 or not sources[0].get("Type", "").endswith("/Profile"):
            continue
        channel = profiles.get(sources[0].findtext("{*}Token"))
        if channel:
            candidates.setdefault(channel, set()).add(ip)
    return {channel: next(iter(ips)) for channel, ips in candidates.items() if len(ips) == 1}


def discover(d, p):
    caps = xmlcall(
        d,
        p,
        "/onvif/device_service",
        "<d:GetCapabilities><d:Category>Media</d:Category></d:GetCapabilities>",
    )
    svc = caps.findtext(".//{*}Media/{*}XAddr")
    require(svc, "سرویس Media نسخهٔ یک در دسترس نیست")
    path = parse.urlsplit(svc).path
    profiles = xmlcall(d, p, path, "<m:GetProfiles/>")
    groups = {}
    for profile in profiles.findall(".//{*}Profiles"):
        token = profile.get("token", "")
        source = profile.findtext("./{*}VideoSourceConfiguration/{*}SourceToken") or token
        encoder = profile.find("./{*}VideoEncoderConfiguration")
        if not token or encoder is None:
            continue
        name = profile.findtext("./{*}Name") or source
        width = int(encoder.findtext("./{*}Resolution/{*}Width") or 0)
        height = int(encoder.findtext("./{*}Resolution/{*}Height") or 0)
        bitrate = int(encoder.findtext("./{*}RateControl/{*}BitrateLimit") or 0)
        groups.setdefault(source, []).append((token, name, width * height, bitrate))

    def stream_path(token):
        reply = xmlcall(
            d,
            p,
            path,
            "<m:GetStreamUri><m:StreamSetup><t:Stream>RTP-Unicast</t:Stream><t:Transport><t:Protocol>RTSP</t:Protocol></t:Transport></m:StreamSetup><m:ProfileToken>"
            + escape(token)
            + "</m:ProfileToken></m:GetStreamUri>",
        )
        uri = parse.urlsplit(reply.findtext(".//{*}Uri") or "")
        require(uri.scheme == "rtsp", "نشانی RTSP دریافت نشد")
        return rtsp_path(uri.path + ("?" + uri.query if uri.query else ""))

    profile_sources = {variant[0]: source for source, variants in groups.items() for variant in variants}
    try:
        addresses = recording_ips(d, p, profile_sources)
    except (OSError, ValueError, ET.ParseError):
        addresses = {}
    rows = []
    for source, variants in groups.items():
        token, name, pixels, bitrate = variants[0]
        main_path = stream_path(token)
        sub_path = ""
        # Prefer an explicit sub-stream, then a smaller video stream for this source.
        named = []
        for variant in variants:
            label = "".join(filter(str.isalnum, variant[1].casefold()))
            if label == "sub" or any(
                hint in label for hint in ("substream", "secondary", "extrastream")
            ):
                named.append(variant)
        smaller = [
            variant
            for variant in variants[1:]
            if 0 < variant[2] < pixels or (variant[2] == pixels and 0 < variant[3] < bitrate)
        ]
        ranked = named + sorted(
            (variant for variant in smaller if variant not in named),
            key=lambda item: item[2:],
            reverse=True,
        )
        for variant in ranked:
            try:
                candidate = main_path if variant[0] == token else stream_path(variant[0])
            except (OSError, ValueError, ET.ParseError):
                continue
            if candidate != main_path or variant[0] == token:
                sub_path = candidate
                break
        rows.append((source, name, main_path, sub_path, addresses.get(source, "")))
    require(rows, "کانالی از رکوردر دریافت نشد")
    return rows


def uri(d, path):
    auth = parse.quote(d["username"], safe="") + ":" + parse.quote(protect(d["secret"], True), safe="")
    return "rtsp://" + auth + "@" + endpoint(d["ip"]) + ":" + str(d["rtsp"]) + rtsp_path(path)
