"""ONVIF camera discovery, stream addresses and PRTG monitoring."""
import base64
import hashlib
import ipaddress
import json
import os
import time
from datetime import datetime, timezone
from html import escape
from urllib import parse, request
from xml.etree import ElementTree as ET

from security import protect, require
from settings import log
from storage import db

class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self,*args):return None
def endpoint(ip):return '['+ip+']' if ':' in ip else ip
def xmlcall(dev,password,path,body):
    base=dev['scheme']+'://'+endpoint(dev['ip'])+':'+str(dev['port'])
    user=dev['username']; nonce=os.urandom(18); created=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    digest=base64.b64encode(hashlib.sha1(nonce+created.encode()+password.encode()).digest()).decode()
    ws='http://docs.oasis-open.org/wss/2004/01/'
    sec=ws+'oasis-200401-wss-wssecurity-secext-1.0.xsd'
    util=ws+'oasis-200401-wss-wssecurity-utility-1.0.xsd'
    token=ws+'oasis-200401-wss-username-token-profile-1.0#PasswordDigest'
    envelope=f'<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:d="http://www.onvif.org/ver10/device/wsdl" xmlns:m="http://www.onvif.org/ver10/media/wsdl" xmlns:t="http://www.onvif.org/ver10/schema"><s:Header><w:Security xmlns:w="{sec}" xmlns:u="{util}"><w:UsernameToken><w:Username>{escape(user)}</w:Username><w:Password Type="{token}">{digest}</w:Password><w:Nonce>{base64.b64encode(nonce).decode()}</w:Nonce><u:Created>{created}</u:Created></w:UsernameToken></w:Security></s:Header><s:Body>{body}</s:Body></s:Envelope>'
    manager=request.HTTPPasswordMgrWithDefaultRealm();manager.add_password(None,base,user,password)
    opener=request.build_opener(request.ProxyHandler({}),NoRedirect(),request.HTTPDigestAuthHandler(manager))
    req=request.Request(base+path,data=envelope.encode(),headers={'Content-Type':'application/soap+xml; charset=utf-8'})
    with opener.open(req,timeout=5) as r:root=ET.fromstring(r.read(2_000_000))
    require(root.find('.//{*}Fault') is None,'رکوردر درخواست ONVIF را نپذیرفت')
    return root
def rtsp_path(value):
    require(value.startswith('/') and not value.startswith('//') and not any(ord(ch)<32 for ch in value),'مسیر RTSP باید با / شروع شود')
    return value

def recording_ips(dev,password,profiles):
    """Resolve recording-source addresses through the job's media profile token."""
    namespace='http://www.onvif.org/ver10/recording/wsdl'
    services=xmlcall(dev,password,'/onvif/device_service',
                     '<d:GetServices><d:IncludeCapability>false</d:IncludeCapability></d:GetServices>')
    for service in services.findall('.//{*}Service'):
        if service.findtext('{*}Namespace')==namespace:
            path=parse.urlsplit(service.findtext('{*}XAddr') or '').path
            break
    else:
        return {}
    if not path.startswith('/') or path.startswith('//'):
        return {}
    def call(method):
        return xmlcall(dev,password,path,f'<r:{method} xmlns:r="{namespace}"/>')
    addresses={}
    for item in call('GetRecordings').findall('.//{*}RecordingItem'):
        address=item.findtext('./{*}Configuration/{*}Source/{*}Address') or ''
        try:
            ip=ipaddress.ip_address(parse.urlsplit(address).hostname if '://' in address else address.strip())
        except ValueError:
            continue
        if not (ip.is_loopback or ip.is_unspecified or ip.is_multicast or str(ip)==dev['ip']):
            addresses[item.findtext('{*}RecordingToken')]=str(ip)
    if not addresses:
        return {}
    candidates={}
    for job in call('GetRecordingJobs').findall('.//{*}JobConfiguration'):
        ip=addresses.get(job.findtext('{*}RecordingToken'))
        sources=job.findall('./{*}Source/{*}SourceToken')
        if not ip or len(sources)!=1 or not sources[0].get('Type','').endswith('/Profile'):
            continue
        channel=profiles.get(sources[0].findtext('{*}Token'))
        if channel:
            candidates.setdefault(channel,set()).add(ip)
    return {channel:next(iter(ips)) for channel,ips in candidates.items() if len(ips)==1}

def discover(d,p):
    caps=xmlcall(d,p,'/onvif/device_service','<d:GetCapabilities><d:Category>Media</d:Category></d:GetCapabilities>')
    svc=caps.findtext('.//{*}Media/{*}XAddr')
    require(svc,'سرویس Media نسخهٔ یک در دسترس نیست')
    path=parse.urlsplit(svc).path
    profiles=xmlcall(d,p,path,'<m:GetProfiles/>')
    groups={}
    for profile in profiles.findall('.//{*}Profiles'):
        token=profile.get('token','')
        source=profile.findtext('./{*}VideoSourceConfiguration/{*}SourceToken') or token
        encoder=profile.find('./{*}VideoEncoderConfiguration')
        if not token or encoder is None:continue
        name=profile.findtext('./{*}Name') or source
        width=int(encoder.findtext('./{*}Resolution/{*}Width') or 0)
        height=int(encoder.findtext('./{*}Resolution/{*}Height') or 0)
        bitrate=int(encoder.findtext('./{*}RateControl/{*}BitrateLimit') or 0)
        groups.setdefault(source,[]).append((token,name,width*height,bitrate))
    def stream_path(token):
        reply=xmlcall(d,p,path,'<m:GetStreamUri><m:StreamSetup><t:Stream>RTP-Unicast</t:Stream><t:Transport><t:Protocol>RTSP</t:Protocol></t:Transport></m:StreamSetup><m:ProfileToken>'+escape(token)+'</m:ProfileToken></m:GetStreamUri>')
        uri=parse.urlsplit(reply.findtext('.//{*}Uri') or '')
        require(uri.scheme=='rtsp','نشانی RTSP دریافت نشد')
        return rtsp_path(uri.path+('?'+uri.query if uri.query else ''))
    profile_sources={variant[0]:source for source,variants in groups.items() for variant in variants}
    try:
        addresses=recording_ips(d,p,profile_sources)
    except (OSError,ValueError,ET.ParseError):
        addresses={}
    rows=[]
    for source,variants in groups.items():
        token,name,pixels,bitrate=variants[0]
        main_path=stream_path(token)
        sub_path=''
        # Prefer an explicit sub-stream, then a smaller video stream for this source.
        named=[]
        for variant in variants:
            label=''.join(filter(str.isalnum,variant[1].casefold()))
            if label=='sub' or any(hint in label for hint in ('substream','secondary','extrastream')):
                named.append(variant)
        smaller=[variant for variant in variants[1:] if
                 0<variant[2]<pixels or (variant[2]==pixels and 0<variant[3]<bitrate)]
        ranked=named+sorted((variant for variant in smaller if variant not in named),
                            key=lambda item:item[2:],reverse=True)
        for variant in ranked:
            try:candidate=main_path if variant[0]==token else stream_path(variant[0])
            except (OSError,ValueError,ET.ParseError):continue
            if candidate!=main_path or variant[0]==token:
                sub_path=candidate
                break
        rows.append((source,name,main_path,sub_path,addresses.get(source,'')))
    require(rows,'کانالی از رکوردر دریافت نشد')
    return rows

def uri(d,path):
    auth=parse.quote(d['username'],safe='')+':'+parse.quote(protect(d['secret'],True),safe='')
    return 'rtsp://'+auth+'@'+endpoint(d['ip'])+':'+str(d['rtsp'])+rtsp_path(path)

def poll_sensors(c):
    cfg=c.execute('SELECT * FROM monitor').fetchone();require(cfg,'ابتدا اتصال PRTG را تنظیم کنید')
    req=request.Request(cfg['base']+'/api/table.json?content=sensors&columns=objid,status&count=50000',headers={'Authorization':'Bearer '+protect(cfg['secret'],True)})
    with request.build_opener(NoRedirect()).open(req,timeout=8) as response:data=json.load(response)
    values={int(v['objid']):int(v.get('status_raw',0)) for v in data['sensors']}
    for sensor in c.execute('SELECT * FROM sensors').fetchall():
        code=values.get(sensor['sensor'],0);status={3:'سالم',4:'هشدار',5:'قطع',13:'قطع',14:'قطع'}.get(code,'نامشخص')
        c.execute('UPDATE sensors SET status=?,checked=CURRENT_TIMESTAMP WHERE channel=?',(status,sensor['channel']))
        if status!=sensor['status'] and status in ['قطع','هشدار']:c.execute('INSERT INTO events(msg) VALUES(?)',(f"PRTG · {sensor['sensor']} · {status}",))

def monitor_loop():
    while True:
        time.sleep(60)
        try:
            with db() as c:
                if c.execute('SELECT 1 FROM monitor').fetchone() and c.execute('SELECT 1 FROM sensors').fetchone():poll_sensors(c)
        except Exception as error:
            log.warning('PRTG background refresh failed (%s)',type(error).__name__)
            with db() as c:
                c.execute("UPDATE sensors SET status='نامشخص'")
                msg='PRTG در دسترس نیست'
                last=c.execute('SELECT msg FROM events ORDER BY id DESC LIMIT 1').fetchone()
                if not last or last[0]!=msg:c.execute('INSERT INTO events(msg) VALUES(?)',(msg,))
