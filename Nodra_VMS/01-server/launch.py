"""Start the Windows service on loopback or a private LAN address."""

import ipaddress
import os
import socket
import sys
import webbrowser
from pathlib import Path
from urllib.request import ProxyHandler, build_opener


def private_ip():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect(("192.0.2.1", 9))
        ip = ipaddress.IPv4Address(probe.getsockname()[0])
    private_networks = ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
    if not any(ip in ipaddress.ip_network(network) for network in private_networks):
        raise OSError("No private IPv4 address on the default route.")
    return str(ip)


def configure_lan_tls(address):
    if os.environ.get("NODRA_TLS_CERT") and os.environ.get("NODRA_TLS_KEY"):
        return
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import NameOID
    from datetime import datetime, timedelta, timezone

    directory = Path(os.environ["LOCALAPPDATA"]) / "NodraVMS" / "tls"
    directory.mkdir(parents=True, exist_ok=True)
    certificate_path = directory / f"{address}.crt"
    key_path = directory / f"{address}.key"
    if not certificate_path.exists() or not key_path.exists():
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, address)])
        certificate = (
            x509.CertificateBuilder()
            .subject_name(name)
            .issuer_name(name)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(datetime.now(timezone.utc) - timedelta(minutes=5))
            .not_valid_after(datetime.now(timezone.utc) + timedelta(days=365))
            .add_extension(
                x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address(address))]), False
            )
            .sign(key, hashes.SHA256())
        )
        key_path.write_bytes(
            key.private_bytes(
                serialization.Encoding.PEM,
                serialization.PrivateFormat.TraditionalOpenSSL,
                serialization.NoEncryption(),
            )
        )
        certificate_path.write_bytes(certificate.public_bytes(serialization.Encoding.PEM))
    os.environ["NODRA_TLS_CERT"] = str(certificate_path)
    os.environ["NODRA_TLS_KEY"] = str(key_path)


def main():
    if "--lan" in sys.argv:
        if "NODRA_BIND" not in os.environ:
            os.environ["NODRA_BIND"] = private_ip()
        os.environ.setdefault("NODRA_PORT", "8766")
        configure_lan_tls(os.environ["NODRA_BIND"])
    from settings import BIND, PORT, SCHEME

    address = f"{SCHEME}://{BIND}:{PORT}"
    print(f"Nodra VMS: {address}", flush=True)
    open_browser = "--no-browser" not in sys.argv
    try:
        with build_opener(ProxyHandler({})).open(address + "/api/session", timeout=1) as response:
            if response.headers.get("Server", "").strip() != "Nodra VMS":
                raise RuntimeError(
                    f"Another service is using {address}. Stop the previous service and run Start-Nodra again."
                )
            running = b'"setup"' in response.read(2048)
    except OSError:
        running = False

    if running:
        if open_browser:
            webbrowser.open(address)
        else:
            print("Nodra VMS is already running.", flush=True)
    else:
        from web import run

        run((lambda: webbrowser.open(address)) if open_browser else None)


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError) as error:
        sys.exit(f"Nodra VMS: {error}")
