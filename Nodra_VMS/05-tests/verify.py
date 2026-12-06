"""Verify account migration, access rules, private assets and video processing."""
import http.client
import json
import os
import secrets
import sqlite3
import ssl
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from unittest.mock import patch
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / '01-server'))


def verify(directory):
    data = Path(directory)
    os.environ['NODRA_DATA'] = directory
    if os.name != 'nt':
        os.environ.setdefault('LOCALAPPDATA', directory)
        subprocess.CREATE_NO_WINDOW = 0
    os.environ['NODRA_BIND'] = '127.0.0.1'
    for name in ('NODRA_TLS_CERT', 'NODRA_TLS_KEY'):
        os.environ.pop(name, None)
    from security import hashpw, PASSWORD_ROUNDS, protect

    password = secrets.token_urlsafe(24)
    camera_password = secrets.token_urlsafe(24)
    salt = secrets.token_hex(16)
    old_hash = hashpw(password, salt, 250_000)
    with sqlite3.connect(data / 'vms.sqlite') as old:
        old.execute('CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT UNIQUE,role TEXT,salt TEXT,pw TEXT)')
        old.execute('INSERT INTO users(name,role,salt,pw) VALUES(?,?,?,?)',
                    ('legacy','admin',salt,old_hash))
    old.close()

    import web
    from storage import camera, db
    from settings import handler
    try:
        native_dpapi = os.name == 'nt'
        if native_dpapi:
            assert protect(protect(camera_password), True) == camera_password
    except OSError as error:
        if error.winerror != 2:
            raise
        native_dpapi = False
        print('SKIP native DPAPI: Windows user profile unavailable; using a mock for API checks.')

    cert = os.environ.get('NODRA_TEST_TLS_CERT')
    key = os.environ.get('NODRA_TEST_TLS_KEY')
    context = None
    if cert and key:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        web.SCHEME = 'https'

    with web.Server(('127.0.0.1', 0), web.Web, context) as server:
        port = server.server_port
        host = f'127.0.0.1:{port}'
        origin = f'{web.SCHEME}://{host}'
        web.HOSTS = {host}
        worker = threading.Thread(target=server.serve_forever)
        worker.start()

        def request(path, data=None, cookie='', request_origin=origin):
            if context:
                trust = ssl.create_default_context(cafile=cert)
                connection = http.client.HTTPSConnection('127.0.0.1', port, timeout=15, context=trust)
            else:
                connection = http.client.HTTPConnection('127.0.0.1', port, timeout=15)
            headers = {'Cookie': cookie}
            if data is not None:
                headers['Content-Type'] = 'application/json'
                if request_origin:
                    headers['Origin'] = request_origin
            try:
                connection.request('GET' if data is None else 'POST', path,
                                   None if data is None else json.dumps(data), headers)
                response = connection.getresponse()
                return response.status, dict(response.getheaders()), response.read()
            finally:
                connection.close()

        try:
            status, headers, body = request('/')
            assert status == 200 and b'/login.js' in body and b'/dashboard.js' not in body
            assert headers['Cache-Control'] == 'no-store'
            assert 'frame-ancestors' in headers['Content-Security-Policy']
            for filename in ('application.css', 'application.js', 'dashboard.js', 'login.js', 'brand.png'):
                assert request('/' + filename)[0] == 200
            login = {'name': 'legacy', 'password': password}
            assert request('/api/login', login, request_origin=None)[0] == 403
            assert request('/api/login', login, request_origin='https://invalid.example')[0] == 403
            assert request('/api/setup', login)[0] == 409
            status, headers, _ = request('/api/login', login)
            assert status == 200 and 'HttpOnly' in headers['Set-Cookie']
            assert ('; Secure' in headers['Set-Cookie']) == bool(context)
            cookie = headers['Set-Cookie'].split(';')[0]
            status, _, body = request('/', cookie=cookie)
            assert status == 200 and b'/dashboard.js' in body and b'/login.js' not in body
            initial = json.loads(request('/api/state', cookie=cookie)[2])
            assert not any(initial[key] for key in ('devices','channels','events','cases','clips'))
            assert request('/sample.mp4', cookie=cookie)[0] == 404
            for filename in ('01-server/web.py', '04-docs/01-test-guide.md', 'vms.sqlite', 'server.log'):
                assert request('/' + filename, cookie=cookie)[0] == 404
            assert request('/api/state')[0] == 401
            with db() as connection:
                row = connection.execute('SELECT * FROM users').fetchone()
                assert row['rounds'] == PASSWORD_ROUNDS and row['salt'] != salt
                assert row['pw'] == hashpw(password, row['salt']) and row['pw'] != old_hash
            device = {'name':'test', 'site':'test', 'ip':'127.0.0.1', 'port':80, 'rtsp':554,
                      'scheme':'http', 'kind':'RTSP','username':'device','password':camera_password,
                      'path':'/main/{n}', 'sub_path':'/sub/{n}', 'count':2}
            if native_dpapi:
                device_status = request('/api/device', device, cookie)[0]
            else:
                protected_placeholder = secrets.token_hex(32)
                with patch.object(web, 'protect', return_value=protected_placeholder) as protect_call:
                    device_status = request('/api/device', device, cookie)[0]
                    protect_call.assert_called_once_with(camera_password)
            assert device_status == 200
            assert camera(1)['sub_stream'] == '/sub/1' and camera(2)['stream'] == '/main/2'
            with db() as connection:
                stored = connection.execute('SELECT secret FROM devices').fetchone()[0]
            assert stored != camera_password
            if native_dpapi:
                assert protect(stored, True) == camera_password
            else:
                assert stored == protected_placeholder
            _, _, body = request('/api/state', cookie=cookie)
            assert stored.encode() not in body and camera_password.encode() not in body
            registered = json.loads(body)
            assert [row['name'] for row in registered['devices']] == ['test']
            assert len(registered['channels']) == 2
            viewer_password = secrets.token_urlsafe(24)
            assert request('/api/user', {'name':'view','password':viewer_password,'role':'viewer'}, cookie)[0] == 200
            _, headers, _ = request('/api/login', {'name':'view','password':viewer_password})
            viewer = headers['Set-Cookie'].split(';')[0]
            assert request('/api/logs', cookie=viewer)[0] == 403
            assert request('/api/device', device, viewer)[0] == 403
            viewer_state = json.loads(request('/api/state', cookie=viewer)[2])
            assert len(viewer_state['channels']) == 2 and viewer_state['users'] == []
            assert 'username' not in viewer_state['devices'][0]
            assert request('/api/role', {'name':'view','role':'operator'}, cookie)[0] == 200
            assert request('/api/state', cookie=viewer)[0] == 401

            assert request('/api/export', {'start':1,'end':3,'channel':'demo','name':'sample'}, cookie)[0] == 400
            assert request('/api/case', {'name':'Recorded by operator','note':'Persistent entry'}, cookie)[0] == 200
            assert request('/api/logout', {}, cookie)[0] == 200
            assert request('/api/state', cookie=cookie)[0] == 401
            assert b'/login.js' in request('/', cookie=cookie)[2]
            status, headers, _ = request('/api/login', login)
            assert status == 200
            cookie = headers['Set-Cookie'].split(';')[0]
            persisted = json.loads(request('/api/state', cookie=cookie)[2])
            assert [item['name'] for item in persisted['cases']] == ['Recorded by operator']
            assert not persisted['clips']
            invalid = {'name':'legacy','password':secrets.token_urlsafe(24)}
            for _ in range(10):
                assert request('/api/login', invalid)[0] == 401
            assert request('/api/login', invalid)[0] == 429
        finally:
            server.shutdown()
            worker.join()

    import integrations
    profiles = ET.fromstring("""
    <Response>
      <Profiles token="main"><Name>Main</Name><VideoSourceConfiguration><SourceToken>a</SourceToken></VideoSourceConfiguration><VideoEncoderConfiguration><Resolution><Width>1920</Width><Height>1080</Height></Resolution></VideoEncoderConfiguration></Profiles>
      <Profiles token="sub"><Name>SubStream</Name><VideoSourceConfiguration><SourceToken>a</SourceToken></VideoSourceConfiguration><VideoEncoderConfiguration><Resolution><Width>640</Width><Height>480</Height></Resolution></VideoEncoderConfiguration></Profiles>
    </Response>""")
    caps = ET.fromstring('<Response><Media><XAddr>http://camera/media</XAddr></Media></Response>')
    main = ET.fromstring('<Response><Uri>rtsp://camera/main</Uri></Response>')
    sub = ET.fromstring('<Response><Uri>rtsp://camera/sub</Uri></Response>')
    with patch.object(integrations, 'xmlcall', side_effect=(caps, profiles, ET.fromstring("<Services/>"), main, sub)):
        assert integrations.discover({}, camera_password) == [('a','Main','/main','/sub','')]
    services = ET.fromstring('<Services><Service><Namespace>http://www.onvif.org/ver10/recording/wsdl</Namespace><XAddr>http://nvr/recording</XAddr></Service></Services>')
    records = ET.fromstring('''<Records><RecordingItem><RecordingToken>rec</RecordingToken>
        <Configuration><Source><Address>192.0.2.21</Address></Source></Configuration></RecordingItem></Records>''')
    jobs = ET.fromstring('''<Jobs><JobConfiguration><RecordingToken>rec</RecordingToken>
        <Source><SourceToken Type="http://www.onvif.org/ver10/schema/Profile"><Token>sub</Token>
        </SourceToken></Source></JobConfiguration></Jobs>''')
    with patch.object(integrations, 'xmlcall', side_effect=(caps, profiles, services, records, jobs, main, sub)):
        assert integrations.discover({'ip':'192.0.2.10'}, camera_password)[0][-1] == '192.0.2.21'

    env = dict(os.environ, NODRA_BIND='192.0.2.1')
    launcher = str(ROOT/'01-server'/'launch.py')
    args = [sys.executable, '-B', launcher]
    if os.name != 'nt':
        args = [sys.executable, '-B', '-c',
                'import subprocess,runpy,sys; subprocess.CREATE_NO_WINDOW=0; '
                'sys.path.insert(0,sys.argv[1]); runpy.run_path(sys.argv[2],run_name="__main__")',
                str(ROOT/'01-server'), launcher]
    start = subprocess.run(args, env=env, capture_output=True, timeout=10)
    assert start.returncode and b'LAN requires' in start.stderr
    handler.close()
    for file in data.iterdir():
        if file.is_file():
            content = file.read_bytes()
            assert password.encode() not in content and camera_password.encode() not in content


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='nodra-verify-') as directory:
        try:
            verify(directory)
        finally:
            if 'settings' in sys.modules:
                sys.modules['settings'].handler.close()
    print('PASS: password migration, protected device secrets, access controls, stream selection, real data persistence, login screen and LAN TLS requirement.')
