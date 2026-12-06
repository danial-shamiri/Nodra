"""Start the Windows service on loopback or a private LAN address."""
import ipaddress
import os
import socket
import sys
import webbrowser
from urllib.request import ProxyHandler, build_opener


def private_ip():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect(('192.0.2.1', 9))
        ip = ipaddress.IPv4Address(probe.getsockname()[0])
    private_networks = ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')
    if not any(ip in ipaddress.ip_network(network) for network in private_networks):
        raise OSError('No private IPv4 address on the default route.')
    return str(ip)


def main():
    if '--lan' in sys.argv:
        if 'NODRA_BIND' not in os.environ:
            os.environ['NODRA_BIND'] = private_ip()
        os.environ.setdefault('NODRA_PORT', '8766')
    from settings import BIND, PORT, SCHEME

    address = f'{SCHEME}://{BIND}:{PORT}'
    try:
        with build_opener(ProxyHandler({})).open(address + '/api/session', timeout=1) as response:
            if response.headers.get('Server', '').strip() != 'Nodra VMS':
                raise RuntimeError(f'Another service is using {address}. Stop the previous service and run Start-Nodra again.')
            running = b'"setup"' in response.read(2048)
    except OSError:
        running = False

    if running:
        webbrowser.open(address)
    else:
        from web import run
        run(lambda: webbrowser.open(address))


if __name__ == '__main__':
    try:
        main()
    except (OSError, RuntimeError, ValueError) as error:
        sys.exit(f'Nodra VMS: {error}')
