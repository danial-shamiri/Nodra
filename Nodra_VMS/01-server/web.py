"""Browser HTTP interface and access control."""
import json
import logging
import ipaddress
import re
import secrets
import sqlite3
import ssl
import struct
import subprocess
import threading
import time
from contextlib import contextmanager
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib import parse

import health
from integrations import discover, rtsp_path, uri
from media import archive_path, export_job, ingest, kill, media_slots, replay_encoder
from security import (
    PASSWORD_ROUNDS, SESSION_SECONDS, UserError, allow_login, check_password, clear_login_attempts,
    create_session, field, hashpw, password_slots, protect, require, revoke_session,
    revoke_user, session_user,
)
from settings import BIND, DATA, FF, HIDE, HOSTS, LOCAL, PORT, PUBLIC, SCHEME, log, recent_logs, tls_context
from storage import audit, camera, db, rows

PUBLIC_FILES = {
    '/application.js': ('application.js', 'application/javascript; charset=utf-8'),
    '/dashboard.js': ('dashboard.js', 'application/javascript; charset=utf-8'),
    '/application.css': ('application.css', 'text/css; charset=utf-8'),
    '/login.js': ('login.js', 'application/javascript; charset=utf-8'),
    '/language.js': ('language.js', 'application/javascript; charset=utf-8'),
    '/brand.png': ('brand.png', 'image/png'),
}

# Keep the first source frame in each 1/30-second timestamp interval.
LIVE_FILTER = ("select='isnan(prev_selected_t)+"
               "gt(floor(t*30+0.001),floor(prev_selected_t*30+0.001))',"
               "scale=w='min(iw,800)':h=-2")


wall_sessions={}
wall_lock=threading.Lock()

class Web(BaseHTTPRequestHandler):
    server_version = 'Nodra VMS'
    sys_version = ''

    def log_message(self,*a):pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Content-Security-Policy',
                         "default-src 'self'; script-src 'self'; "
                         "style-src 'self' 'unsafe-inline'; "
                         "img-src 'self' data: blob:; font-src 'self' data:; "
                         "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        super().end_headers()

    def session_key(self):
        cookies = SimpleCookie()
        try:
            cookies.load(self.headers.get('Cookie', ''))
        except CookieError:
            return ''
        return cookies['sess'].value if 'sess' in cookies else ''

    @staticmethod
    def session_cookie(key, age):
        secure = '; Secure' if SCHEME == 'https' else ''
        return f'sess={key}; Max-Age={age}; HttpOnly; SameSite=Strict; Path=/{secure}'

    def send_response(self,status,message=None):
        path=self.path.split('?',1)[0]
        if (path.startswith('/api/') and path not in ['/api/session','/api/state','/api/logs']
                and (path!='/api/healthcheck' or self.command=='POST')) or status>=400:
            route=path if re.fullmatch(r'/api/[a-z]+',path) else '(other)'
            level=logging.WARNING if status>=400 else logging.INFO
            log.log(level,'%s %s → %s',self.command,route,status)
        super().send_response(status,message)
    def reply(self,obj,status=200,cookie=None):
        data=json.dumps(obj,ensure_ascii=False).encode();self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8')
        if cookie:self.send_header('Set-Cookie',cookie)
        self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
    def user(self):
        return session_user(self.session_key())

    def file(self,p,mime):
        size=p.stat().st_size;start=0;end=size-1
        match=re.fullmatch(r'bytes=(\d{1,20})-(\d{0,20})',self.headers.get('Range',''))
        if match:
            start=int(match[1]);end=min(int(match[2]) if match[2] else end,end)
            if start>end:return self.reply({},416)
        self.send_response(206 if match else 200);self.send_header('Content-Type',mime);self.send_header('Accept-Ranges','bytes')
        if match:self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
        self.send_header('Content-Length',str(end-start+1));self.end_headers()
        with p.open('rb') as f:
            f.seek(start);remaining=end-start+1
            while remaining:
                chunk=f.read(min(65536,remaining))
                if not chunk:break
                self.wfile.write(chunk);remaining-=len(chunk)
    def handle_api(self,post):
        parsed=parse.urlsplit(self.path);route=parsed.path;q=parse.parse_qs(parsed.query)
        host = self.headers.get('Host')
        if host not in HOSTS or parsed.netloc or parsed.scheme:
            return self.reply({},403)
        if not post and route in PUBLIC_FILES:
            name, mime = PUBLIC_FILES[route]
            return self.file(PUBLIC/name, mime)
        if post:
            origin = f'{SCHEME}://{host}'
            if (self.headers.get('Content-Type','').split(';')[0] != 'application/json'
                    or self.headers.get('Origin') != origin):
                return self.reply({},403)
            length = int(self.headers.get('Content-Length',0))
            if not 0 < length < 64000 or self.headers.get('Transfer-Encoding'):
                return self.reply({},400)
            d = json.loads(self.rfile.read(length))
            if not isinstance(d, dict):
                return self.reply({},400)
        else:
            d = {}
        with db() as c:
            user=self.user()
            if user:
                account=c.execute('SELECT role FROM users WHERE name=?',(user['name'],)).fetchone()
                if not account or account['role']!=user['role']:
                    revoke_session(self.session_key())
                    user=None
            if route=='/' and not post:
                page = 'index.html' if user else 'login.html'
                return self.file(PUBLIC/page, 'text/html; charset=utf-8')
            if route=='/api/session' and not post:
                return self.reply({'user':user,'setup':LOCAL and not c.execute('SELECT 1 FROM users LIMIT 1').fetchone()})
            if post and route in ('/api/setup', '/api/login'):
                return self.authenticate(c, route, d)
            if not user:return self.reply({'error':'ابتدا وارد شوید'},401)
            if route=='/api/logs' and not post:
                if user['role']!='admin':return self.reply({'error':'دسترسی کافی ندارید'},403)
                return self.reply({'entries':recent_logs()})
            if route=='/api/healthcheck':
                if user['role']=='viewer':return self.reply({'error':'دسترسی کافی ندارید'},403)
                if post:health.start_manual_check()
                return self.reply({'check':health.manual_snapshot()})
            if route=='/api/state' and not post:
                admin=user['role']=='admin'
                channels=rows(c,'SELECT channels.id,device,name,'
                              '(length(channels.sub_path)>0) AS has_sub,camera_ip,'
                              'channels.path AS stream,channels.sub_path AS sub_stream '
                              'FROM channels')
                for channel in channels:
                    channel.update(health.channel_health(channel))
                    del channel['stream'],channel['sub_stream']
                    if not admin:channel['camera_ip']=channel['camera_mac']=''
                return self.reply({'devices':rows(c,'SELECT id,name,site,kind,'+('ip,port,rtsp,scheme,username,path,archive,sub_path' if admin else "'' AS ip")+' FROM devices'),'channels':channels,'events':rows(c,'SELECT * FROM events ORDER BY id DESC LIMIT 200'),'cases':rows(c,'SELECT * FROM cases ORDER BY id DESC'),'clips':rows(c,'SELECT * FROM clips ORDER BY id DESC'),'users':rows(c,'SELECT name,role FROM users') if admin else [],'audit':rows(c,'SELECT * FROM audit ORDER BY id DESC LIMIT 50') if admin else []})
            if route=='/api/live' and not post:
                mode=q.get('stream',['auto'])[0]
                require(mode in ('auto','main','sub'),'نوع جریان نامعتبر است')
                return self.live(camera(int(q['id'][0])),mode)
            if route=='/api/wall' and not post:
                feeds=q.get('feed',[])
                require(1<=len(feeds)<=25,'تعداد تصاویر نامعتبر است')
                channels={}
                for default_index,feed in enumerate(feeds):
                    parts=feed.split(':')
                    if len(parts)==3: index,channel,mode=parts
                    else: (channel,mode),index=parts,default_index
                    index=int(index)
                    require(0<=index<25 and mode in ('main','sub'),'جریان نامعتبر است')
                    channels[index]=(index,camera(int(channel)),mode)
                wall_id=q.get('wall',[''])[0]
                require(not wall_id or re.fullmatch(r'[a-f0-9-]{36}',wall_id),'شناسهٔ دیوار نامعتبر است')
                return self.wall(channels,wall_id,q.get('dense',['0'])[0]=='1')
            if route=='/api/wallslot' and post:
                index,key=int(d['index']),int(d['key'])
                mode=d['mode']
                require(0<=index<25 and 0<=key<65535 and mode in ('main','sub'),'جریان نامعتبر است')
                with wall_lock: replace=wall_sessions.get((self.session_key(),d['wall']))
                if replace is None:return self.reply({},404)
                replace(index,key,camera(int(d['channel'])),mode)
                return self.reply({})
            if route=='/api/replay' and not post:
                start=int(q['start'][0]);end=int(q['end'][0]);duration=end-start
                require(1<=duration<=1800,'بازه باید بین یک ثانیه و ۳۰ دقیقه باشد')
                dev=camera(int(q['id'][0]));return self.replay(uri(dev,archive_path(dev,start,end)),duration)
            if route=='/api/clip' and not post:
                n=int(q['id'][0]);require(c.execute("SELECT id FROM clips WHERE id=? AND state='آماده'",(n,)).fetchone(),'فایل آماده نیست');return self.file(DATA/(str(n)+'.mp4'),'video/mp4')
            if not post:return self.reply({},404)
            if route=='/api/logout':
                revoke_session(self.session_key())
                return self.reply({},cookie=self.session_cookie('', 0))
            if user['role']=='viewer' or (route in ['/api/device','/api/user','/api/test','/api/role','/api/remove','/api/rename'] and user['role']!='admin'):return self.reply({'error':'دسترسی کافی ندارید'},403)
            if route=='/api/user':self.adduser(c,field(d,'name'),field(d,'password'),field(d,'role'))
            elif route=='/api/remove':
                n=int(d['id'])
                c.execute('DELETE FROM channels WHERE device=?',(n,));c.execute('DELETE FROM devices WHERE id=?',(n,))
            elif route=='/api/rename':
                c.execute('UPDATE channels SET name=? WHERE id=?',(field(d,'name'),int(d['id'])))
            elif route=='/api/role':
                name=field(d,'name');role=field(d,'role')
                require(name!=user['name'] and role in ['admin','operator','viewer'],'نقش انتخابی معتبر نیست')
                c.execute('UPDATE users SET role=? WHERE name=?',(role,name))
            elif route=='/api/device':
                ip=str(ipaddress.ip_address(field(d,'ip')));port=int(d['port']);rtsp=int(d['rtsp'])
                require(0<port<65536 and 0<rtsp<65536 and d['scheme'] in ['http','https'] and d['kind'] in ['ONVIF','RTSP'],'تنظیمات اتصال نامعتبر است')
                manual=rtsp_path(d['path']) if d['kind']=='RTSP' else ''
                sub_path=d.get('sub_path','').strip() if manual else ''
                if sub_path:rtsp_path(sub_path)
                vals=[field(d,'name'),field(d,'site'),ip,port,rtsp,d['scheme'],field(d,'username'),d['kind'],manual,d.get('archive','')]
                if vals[-1]:rtsp_path(vals[-1])
                n=int(d.get('id') or 0)
                previous=None
                if n:
                    previous=c.execute('SELECT path,sub_path FROM devices WHERE id=?',(n,)).fetchone()
                    require(previous,'رکوردر یافت نشد')
                    c.execute('UPDATE devices SET name=?,site=?,ip=?,port=?,rtsp=?,scheme=?,username=?,kind=?,path=?,archive=? WHERE id=?',(*vals,n))
                    if d.get('password'):c.execute('UPDATE devices SET secret=? WHERE id=?',(protect(d['password']),n))
                else:n=c.execute('INSERT INTO devices(name,site,ip,port,rtsp,scheme,username,kind,path,archive,secret) VALUES(?,?,?,?,?,?,?,?,?,?,?)',(*vals,protect(field(d,'password')))).lastrowid
                c.execute('UPDATE devices SET sub_path=? WHERE id=?',(sub_path,n))
                if manual:
                    count=int(d.get('count',1));require(1<=count<=128 and (count==1 or '{n}' in manual),'برای چند کانال از {n} در مسیر استفاده کنید')
                    require(count==1 or not sub_path or '{n}' in sub_path,
                            'برای چند کانال، مسیر Sub Stream باید شامل {n} باشد.')
                    for i in range(1,count+1):
                        token='manual-'+str(i)
                        c.execute('''INSERT INTO channels(device,token,name,path,sub_path) VALUES(?,?,?,?,?)
                                  ON CONFLICT(device,token) DO UPDATE SET
                                  path=CASE WHEN ? THEN channels.path ELSE excluded.path END,
                                  sub_path=CASE WHEN ? THEN channels.sub_path ELSE excluded.sub_path END''',
                                  (n,token,vals[0]+' · '+str(i),manual.replace('{n}',str(i)),sub_path.replace('{n}',str(i)),
                                   bool(previous and previous['path']==manual),bool(previous and previous['sub_path']==sub_path)))
                    c.execute("DELETE FROM channels WHERE device=? AND (token NOT LIKE 'manual-%' OR CAST(substr(token,8) AS INTEGER)>?)",(n,count))
                else:c.execute("DELETE FROM channels WHERE device=? AND token LIKE 'manual-%'",(n,))
            elif route=='/api/test':
                n=int(d['id']);r=c.execute('SELECT * FROM devices WHERE id=?',(n,)).fetchone();require(r,'رکوردر یافت نشد')
                try:
                    if r['kind']=='ONVIF':
                        channels=discover(r,protect(r['secret'],True))
                        for tok,name,path,sub_path,camera_ip in channels:
                            c.execute('INSERT INTO channels(device,token,name,path,sub_path,camera_ip) VALUES(?,?,?,?,?,?) ON CONFLICT(device,token) DO UPDATE SET path=excluded.path,sub_path=excluded.sub_path,camera_ip=excluded.camera_ip',(n,tok,name,path,sub_path,camera_ip))
                        current={v[0] for v in channels}
                        for old in c.execute('SELECT token FROM channels WHERE device=?',(n,)).fetchall():
                            if old[0] not in current:c.execute('DELETE FROM channels WHERE device=? AND token=?',(n,old[0]))
                    else:
                        self.probe(r,r['path'])
                        if r['sub_path'] and r['sub_path']!=r['path']:self.probe(r,r['sub_path'])
                except Exception:
                    c.execute('INSERT INTO events(msg) VALUES(?)',('خطای اتصال به '+r['name'],));c.commit();raise UserError('اتصال تأیید نشد. IP، پورت، حساب رکوردر، مسیر و فعال بودن پروتکل را بررسی کنید.')
                c.execute('INSERT INTO events(msg) VALUES(?)',('تأیید اتصال '+r['name'],))
            elif route=='/api/case':c.execute('INSERT INTO cases(name,note) VALUES(?,?)',(field(d,'name'),str(d.get('note',''))[:3000]))
            elif route=='/api/ack':c.execute('UPDATE events SET ack=1 WHERE id=?',(int(d['id']),))
            elif route=='/api/export':
                start=int(d['start']);end=int(d['end']);duration=end-start;require(1<=duration<=1800,'بازه باید بین یک ثانیه و ۳۰ دقیقه باشد')
                case=int(d.get('case_id') or 0)
                require(not case or c.execute('SELECT id FROM cases WHERE id=?',(case,)).fetchone(),'پرونده یافت نشد')
                try:
                    channel = int(d['channel'])
                except (TypeError, ValueError):
                    raise UserError('یک کانال ثبت‌شده را انتخاب کنید') from None
                dev = camera(channel)
                source = uri(dev, archive_path(dev, start, end))
                require(media_slots.acquire(False),'ظرفیت پردازش تکمیل است')
                try:
                    n=c.execute('INSERT INTO clips(case_id,name,file,state) VALUES(?,?,?,?)',(case,field(d,'name'),'','در حال آماده‌سازی')).lastrowid
                    audit(c,user['name'],'درخواست کلیپ');c.commit()
                    threading.Thread(target=export_job,args=(n,source,duration),daemon=True).start()
                except Exception:media_slots.release();raise
                return self.reply({'id':n})
            else:return self.reply({},404)
            audit(c,user['name'],{'/api/remove':'حذف رکوردر','/api/rename':'نام‌گذاری کانال','/api/role':'تغییر نقش','/api/user':'تعریف کاربر','/api/device':'ذخیرهٔ رکوردر','/api/test':'تست اتصال','/api/case':'ثبت پرونده','/api/ack':'تأیید رویداد'}[route]);c.commit()
            if route=='/api/role':revoke_user(name)
            self.reply({'ok':True})
    def authenticate(self, connection, route, data):
        address = self.client_address[0]
        if route == '/api/setup' and (not LOCAL or not ipaddress.ip_address(address).is_loopback):
            return self.reply({},403)
        if not allow_login(address) or not password_slots.acquire(False):
            return self.reply({'error':'تعداد تلاش‌های ورود زیاد است. کمی بعد دوباره تلاش کنید.'},429)
        try:
            name = field(data, 'name')
            password = field(data, 'password')
            if route == '/api/setup':
                connection.execute('BEGIN IMMEDIATE')
                if connection.execute('SELECT 1 FROM users LIMIT 1').fetchone():
                    return self.reply({},409)
                self.adduser(connection, name, password, 'admin')
                role = 'admin'
            else:
                row = connection.execute('SELECT * FROM users WHERE name=?', (name,)).fetchone()
                if not check_password(password, row):
                    return self.reply({'error':'نام کاربری یا رمز عبور صحیح نیست.'},401)
                role = row['role']
                if row['rounds'] < PASSWORD_ROUNDS:
                    salt = secrets.token_hex(16)
                    connection.execute('UPDATE users SET salt=?,pw=?,rounds=? WHERE id=? AND pw=?',
                                       (salt, hashpw(password, salt), PASSWORD_ROUNDS, row['id'], row['pw']))
            audit(connection, name, 'ورود')
            connection.commit()
            clear_login_attempts(address)
            revoke_session(self.session_key())
            account = {'name': name, 'role': role}
            key = create_session(account)
            return self.reply(account, cookie=self.session_cookie(key, SESSION_SECONDS))
        finally:
            password_slots.release()

    def adduser(self,c,name,password,role):
        require(role in ['admin','operator','viewer'] and len(password)>=12,'نقش معتبر و رمز حداقل هشت کاراکتر لازم است')
        salt=secrets.token_hex(16)
        c.execute('INSERT INTO users(name,role,salt,pw,rounds) VALUES(?,?,?,?,?)',
                  (name,role,salt,hashpw(password,salt),PASSWORD_ROUNDS))
    def replay(self,url,duration):
        encoder=replay_encoder()
        require(media_slots.acquire(False),'ظرفیت پخش تکمیل است')
        vl=ff=timer=None
        try:
            vl=ingest(url)
            ff=subprocess.Popen([FF,'-loglevel','error','-i','pipe:0','-an','-t',str(duration),
                                 '-vf','fps=25',*encoder,
                                 '-pix_fmt','yuv420p','-g','25','-movflags','frag_keyframe+empty_moov+default_base_moof',
                                 '-f','mp4','pipe:1'],stdin=vl.stdout,stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL,creationflags=HIDE)
            timer=threading.Timer(20,vl.kill);timer.start()
            first=ff.stdout.read(4096);timer.cancel()
            require(first,'فیلمی در بازهٔ انتخابی دریافت نشد')
            timer=threading.Timer(duration+25,vl.kill);timer.start()
            self.send_response(200);self.send_header('Content-Type','video/mp4');self.end_headers();self.wfile.write(first)
            while chunk:=ff.stdout.read1(32768):self.wfile.write(chunk)
        finally:
            if timer:timer.cancel()
            kill(ff);kill(vl);media_slots.release()
    def probe(self,r,path):
        vl=ingest(uri(r,path.replace('{n}','1')))
        try:subprocess.run([FF,'-loglevel','error','-i','pipe:0','-map','0:v:0','-frames:v','1','-f','null','-'],stdin=vl.stdout,stderr=subprocess.DEVNULL,check=True,timeout=14,creationflags=HIDE)
        finally:kill(vl)
    @contextmanager
    def live_feed(self,d,mode,dense=False):
        main=mode=='main' or (mode=='auto' and not d['sub_stream'])
        path=d['stream'] if main else d['sub_stream']
        require(path,'Sub Stream برای این کانال ثبت نشده است.')
        require(media_slots.acquire(False),'ظرفیت نمایش زنده تکمیل است');vl=ff=None
        try:
            vl=ingest(uri(d,path),live=True)
            worker_options=['-threads','1'] if dense else []
            width=(1280 if dense else 1920) if main else (416 if dense else 800)
            quality='4' if main else ('8' if dense else '5')
            video_filter=LIVE_FILTER.replace('iw,800',f'iw,{width}')
            if dense:
                video_filter=video_filter.replace('t*30','t*12')
                if not main:video_filter+=':flags=fast_bilinear'
            ff=subprocess.Popen(
                [FF,'-loglevel','error','-filter_threads','1',*worker_options,'-i','pipe:0','-an','-vf',video_filter,
                 '-fps_mode','passthrough','-enc_time_base','filter',*worker_options,'-q:v',quality,
                 '-flush_packets','1','-f','mpjpeg','-boundary_tag','nodra','pipe:1'],
                stdin=vl.stdout,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=HIDE)
            yield ff,vl
        finally:
            kill(ff);kill(vl);media_slots.release()

    def live(self,d,mode='auto'):
        with self.live_feed(d,mode) as (ff,vl):
            timer=threading.Timer(18,vl.kill);timer.start()
            try:first=ff.stdout.read1(16384)
            finally:timer.cancel()
            require(first,'تصویری از این کانال دریافت نشد')
            self.send_response(200);self.send_header('Content-Type','multipart/x-mixed-replace; boundary=nodra');self.end_headers()
            self.wfile.write(first)
            while chunk:=ff.stdout.read1(16384):self.wfile.write(chunk)

    def wall(self,channels,wall_id='',dense=False):
        condition=threading.Condition()
        stopped=threading.Event()
        pending={}
        slots={}
        workers={}
        dense=dense or len(channels)>6
        session=(self.session_key(),wall_id)

        def capture(index,key,channel,mode):
            delay=2
            reported=False
            while not stopped.is_set():
                with condition:
                    if slots.get(index)!=key:return
                try:
                    with self.live_feed(channel,mode,dense) as (ff,vl):
                        with condition:
                            if stopped.is_set() or slots.get(index)!=key:return
                            workers[index]=ff
                        watchdog=threading.Event()
                        last_frame=time.monotonic()
                        def expire_stalled_feed():
                            while not watchdog.wait(2):
                                if time.monotonic()-last_frame>=18:
                                    if ff.poll() is None:ff.kill()
                                    return
                        timer=threading.Thread(target=expire_stalled_feed,daemon=True)
                        timer.start()
                        try:
                            while (line:=ff.stdout.readline()):
                                if not line.lower().startswith(b'content-length:'):continue
                                size=int(line.partition(b':')[2])
                                if not 0<size<=2_000_000:break
                                ff.stdout.readline()
                                frame=ff.stdout.read(size)
                                if len(frame)!=size:break
                                last_frame=time.monotonic()
                                with condition:
                                    if stopped.is_set() or slots.get(index)!=key:return
                                    pending[key]=frame
                                    condition.notify_all()
                                if reported:
                                    log.info('Live channel %d recovered (%s)',channel['channel_id'],mode)
                                reported=False
                                delay=2
                        finally:
                            watchdog.set()
                            with condition:
                                if workers.get(index) is ff:workers.pop(index)
                except (OSError,ValueError,UserError):
                    pass
                with condition:
                    if stopped.is_set() or slots.get(index)!=key:return
                    if not reported:
                        log.warning('Live channel %d unavailable (%s); retrying',channel['channel_id'],mode)
                        reported=True
                    pending[key]=b''
                    condition.notify_all()
                    condition.wait_for(lambda: stopped.is_set() or slots.get(index)!=key,timeout=delay)
                delay=min(delay*2,20)

        def replace(index,key,channel,mode):
            with condition:
                if stopped.is_set():return
                previous=slots.get(index)
                if previous is not None and key<=previous:return
                pending.pop(previous,None)
                worker=workers.pop(index,None)
                slots[index]=key
                if worker is not None and worker.poll() is None:worker.kill()
                condition.notify_all()
                threading.Thread(target=capture,args=(index,key,channel,mode),daemon=True).start()

        self.send_response(200)
        self.send_header('Content-Type','application/octet-stream')
        if wall_id:
            with wall_lock:wall_sessions[session]=replace
        try:
            self.end_headers()
            for index,(key,channel,mode) in channels.items():replace(index,key,channel,mode)
            while True:
                with condition:
                    condition.wait_for(lambda: bool(pending),timeout=1)
                    batch=list(pending.items())
                    pending.clear()
                for key,frame in batch or [(65535,b'')]:
                    self.wfile.write(struct.pack('!HI',key,len(frame)))
                    if frame:self.wfile.write(frame)
        finally:
            if wall_id:
                with wall_lock:
                    if wall_sessions.get(session) is replace:wall_sessions.pop(session)
            stopped.set()
            with condition:
                for worker in workers.values():
                    if worker.poll() is None:worker.kill()
                condition.notify_all()
    def dispatch(self,post):
        try:self.handle_api(post)
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError,TimeoutError):pass
        except sqlite3.IntegrityError:self.reply({'error':'نام یا شناسه تکراری است'},409)
        except Exception as e:
            if not isinstance(e,(UserError,ValueError,KeyError)):log.error('Request failed (%s)',type(e).__name__)
            self.reply({'error':str(e) if isinstance(e,UserError) else 'درخواست انجام نشد. تنظیمات و دسترسی به منبع را بررسی کنید.'},400)
    def do_GET(self):self.dispatch(False)
    def do_POST(self):self.dispatch(True)
class Server(ThreadingHTTPServer):
    """Bound concurrent sockets and perform TLS handshakes in worker threads."""
    def __init__(self, address, handler, context=None):
        self.context = context
        self.slots = threading.BoundedSemaphore(64)
        super().__init__(address, handler)

    def process_request(self, connection, address):
        if not self.slots.acquire(False):
            self.shutdown_request(connection)
            return
        try:
            super().process_request(connection, address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, connection, address):
        try:
            connection.settimeout(15)
            if self.context:
                try:
                    connection = self.context.wrap_socket(connection, server_side=True)
                except (OSError, ssl.SSLError):
                    self.shutdown_request(connection)
                    return
            super().process_request_thread(connection, address)
        finally:
            self.slots.release()


def run(on_ready=None):
    with Server((str(BIND),PORT),Web,tls_context()) as service:
        threading.Thread(target=health.network_loop,daemon=True).start()
        threading.Thread(target=health.mac_loop,daemon=True).start()
        threading.Thread(target=health.video_loop,daemon=True).start()
        log.info('Nodra VMS started on port %d',PORT)
        if on_ready:
            threading.Thread(target=on_ready,daemon=True).start()
        try:
            service.serve_forever()
        finally:
            log.info('Nodra VMS stopped')
