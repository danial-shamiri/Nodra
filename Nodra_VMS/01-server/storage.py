"""SQLite schema, migrations and audit records."""
import sqlite3
from contextlib import contextmanager

from settings import DATA, log
from security import require

@contextmanager
def db():
    connection=sqlite3.connect(DATA/'vms.sqlite',timeout=10)
    connection.row_factory=sqlite3.Row
    try:
        with connection:
            yield connection
    finally:
        connection.close()


with db() as c:
    c.execute('PRAGMA journal_mode=WAL')
    c.executescript("""
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT UNIQUE,role TEXT,salt TEXT,pw TEXT);
    CREATE TABLE IF NOT EXISTS devices(id INTEGER PRIMARY KEY,name TEXT,site TEXT,ip TEXT,port INTEGER,rtsp INTEGER,scheme TEXT,username TEXT,secret TEXT,kind TEXT,path TEXT,archive TEXT);
    CREATE TABLE IF NOT EXISTS channels(id INTEGER PRIMARY KEY AUTOINCREMENT,device INTEGER,token TEXT,name TEXT,path TEXT,UNIQUE(device,token));
    CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,at TEXT DEFAULT CURRENT_TIMESTAMP,msg TEXT,ack INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS cases(id INTEGER PRIMARY KEY,name TEXT,note TEXT,at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS clips(id INTEGER PRIMARY KEY,case_id INTEGER,name TEXT,file TEXT,state TEXT,at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS monitor(id INTEGER PRIMARY KEY,base TEXT,secret TEXT);
    CREATE TABLE IF NOT EXISTS sensors(channel INTEGER PRIMARY KEY,sensor INTEGER,status TEXT,checked TEXT);
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,at TEXT DEFAULT CURRENT_TIMESTAMP,actor TEXT,msg TEXT);
    """)
    c.execute('BEGIN IMMEDIATE')
    for table in ('devices','channels'):
        if not any(row['name']=='sub_path' for row in c.execute(f'PRAGMA table_info({table})')):
            c.execute(f"ALTER TABLE {table} ADD COLUMN sub_path TEXT NOT NULL DEFAULT ''")
    if not any(row['name']=='camera_ip' for row in c.execute('PRAGMA table_info(channels)')):
        c.execute("ALTER TABLE channels ADD COLUMN camera_ip TEXT NOT NULL DEFAULT ''")
    if not any(row['name']=='rounds' for row in c.execute('PRAGMA table_info(users)')):
        c.execute('ALTER TABLE users ADD COLUMN rounds INTEGER NOT NULL DEFAULT 250000')
    c.execute('CREATE INDEX IF NOT EXISTS clips_case ON clips(case_id)')
    c.execute('CREATE INDEX IF NOT EXISTS channels_device_id ON channels(device,id)')
    c.execute('DELETE FROM sensors WHERE NOT EXISTS (SELECT 1 FROM channels WHERE id=channel)')
    c.execute("UPDATE clips SET state='متوقف شد' WHERE state='در حال آماده‌سازی'")

def audit(c,user,msg):
    c.execute('INSERT INTO audit(actor,msg) VALUES(?,?)',(user,msg))
    log.info('Audit: %s',msg)
def rows(c,sql):return [dict(r) for r in c.execute(sql)]
def camera(cid):
    with db() as c:r=c.execute('SELECT devices.*,(SELECT COUNT(*) FROM channels other WHERE other.device=devices.id AND other.id<=channels.id) AS number,channels.path AS stream,channels.sub_path AS sub_stream FROM channels JOIN devices ON device=devices.id WHERE channels.id=?',(cid,)).fetchone()
    require(r,'کانال یافت نشد');return dict(r)
