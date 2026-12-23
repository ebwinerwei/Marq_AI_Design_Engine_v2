"""Project-scoped collaboration. Legacy design records retain their original IDs."""
import datetime as dt
import hashlib
import hmac
import json
import math
import re
import secrets
import time
from .mailer import send_code

CAPS=('edit','ai','export','review')
def require(ok,message='操作権限または案件の利用期間をご確認ください'):
    if not ok:raise PermissionError(message)
def check(ok,message):
    if not ok:raise ValueError(message)
def email(value):
    value=str(value).strip().lower()
    check(len(value)<=254 and re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',value),'メールアドレスをご確認ください')
    return value

def setup(c):
    c.executescript('''
    CREATE TABLE IF NOT EXISTS workspace(id TEXT PRIMARY KEY,name TEXT,start TEXT,end TEXT,active INTEGER,managed INTEGER,version INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS building(pid TEXT PRIMARY KEY,wid TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS workspace_member(wid TEXT,name TEXT,company TEXT,role TEXT,caps TEXT,active INTEGER,PRIMARY KEY(wid,name));
    CREATE TABLE IF NOT EXISTS email_identity(email TEXT PRIMARY KEY,name TEXT UNIQUE,glp INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS email_code(email TEXT PRIMARY KEY,hash TEXT,expires INTEGER,attempts INTEGER,sent INTEGER);
    CREATE TABLE IF NOT EXISTS auth_rate(key TEXT PRIMARY KEY,window INTEGER,count INTEGER);
    CREATE TABLE IF NOT EXISTS workspace_scene(wid TEXT,n INTEGER,body TEXT,author TEXT,PRIMARY KEY(wid,n));
    CREATE TABLE IF NOT EXISTS workspace_asset(id TEXT PRIMARY KEY,wid TEXT,sha TEXT,mime TEXT);
    CREATE TABLE IF NOT EXISTS workspace_render(id TEXT PRIMARY KEY,wid TEXT,n INTEGER);
    CREATE TABLE IF NOT EXISTS workspace_event(wid TEXT,actor TEXT,action TEXT,ts TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS task_actor(id TEXT PRIMARY KEY,pid TEXT,name TEXT,cap TEXT);
    ''')
    for p in c.execute('SELECT * FROM project WHERE id NOT IN (SELECT pid FROM building)').fetchall():
        c.execute('INSERT OR IGNORE INTO workspace VALUES(?,?,NULL,NULL,1,0,0)',(p['id'],p['name']))
        c.execute('INSERT INTO building VALUES(?,?)',(p['id'],p['id']))

def glp(c,u,deployment=False):
    return bool(u and (c.execute('SELECT 1 FROM email_identity WHERE name=? AND glp=1',(u['name'],)).fetchone() or (not deployment and u['role']=='admin')))
def root_for(c,pid):
    return c.execute('SELECT w.* FROM workspace w JOIN building b ON b.wid=w.id WHERE b.pid=?',(pid,)).fetchone()
def permission(c,wid,u,cap=None,deployment=False):
    w=c.execute('SELECT * FROM workspace WHERE id=?',(wid,)).fetchone();require(w and u)
    if glp(c,u,deployment):return dict(role='glp',company='',caps=list(CAPS))
    today=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).date().isoformat()
    require(w['active'] and w['start'] and w['end'] and w['start']<=today<=w['end'])
    m=c.execute('SELECT * FROM workspace_member WHERE wid=? AND name=? AND active=1',(wid,u['name'])).fetchone();require(m)
    caps=json.loads(m['caps']);require(cap is None or m['role']=='manager' or cap in caps)
    return dict(role=m['role'],company=m['company'],caps=list(CAPS) if m['role']=='manager' else caps)
def event(c,wid,u,action):c.execute('INSERT INTO workspace_event(wid,actor,action) VALUES(?,?,?)',(wid,u['name'],action))
def dates(start,end):
    try:a=dt.date.fromisoformat(start);b=dt.date.fromisoformat(end)
    except (ValueError,TypeError):raise ValueError('開始日と終了日を指定してください')
    check(a<=b,'終了日は開始日以降にしてください')

def enroll(c,address,glp_role=False):
    address=email(address)
    row=c.execute('SELECT name FROM email_identity WHERE email=?',(address,)).fetchone()
    name=row['name'] if row else 'mail_'+secrets.token_hex(12)
    if not row:
        c.execute('INSERT INTO users VALUES(?,?,?,?)',(name,'designer',secrets.token_hex(16),secrets.token_hex(32)))
        c.execute('INSERT INTO email_identity VALUES(?,?,?)',(address,name,int(glp_role)))
    elif glp_role:c.execute('UPDATE email_identity SET glp=1 WHERE email=?',(address,))
    return name

def request_code(c,address,ip,config_path=None):
    address=email(address);now=int(time.time());key=hashlib.sha256(ip.encode()).hexdigest()
    c.execute('BEGIN IMMEDIATE')
    rate=c.execute('SELECT * FROM auth_rate WHERE key=?',(key,)).fetchone()
    count=rate['count'] if rate and now-rate['window']<3600 else 0
    check(count<30,'しばらく待ってから再試行してください')
    c.execute('INSERT OR REPLACE INTO auth_rate VALUES(?,?,?)',(key,rate['window'] if count else now,count+1))
    old=c.execute('SELECT sent FROM email_code WHERE email=?',(address,)).fetchone()
    check(not old or now-old['sent']>=60,'再送信は60秒後に行ってください')
    value=f'{secrets.randbelow(1000000):06d}';salt=secrets.token_hex(16)
    hashed=salt+':'+hashlib.sha256((salt+value).encode()).hexdigest()
    c.execute('INSERT OR REPLACE INTO email_code VALUES(?,?,?,0,?)',(address,hashed,now+600,now));c.commit()
    if c.execute('SELECT 1 FROM email_identity WHERE email=?',(address,)).fetchone():
        try:send_code(address,value,config_path=config_path)
        except Exception:
            c.execute('DELETE FROM email_code WHERE email=? AND hash=?',(address,hashed));c.commit()
            raise ValueError('認証メールを送信できません。メール設定を確認してください')
    return {'ok':True,'message':'登録済みのメールアドレスへ認証コードを送信しました。'}
def verify_code(c,address,value):
    address=email(address);c.execute('BEGIN IMMEDIATE')
    row=c.execute('SELECT * FROM email_code WHERE email=?',(address,)).fetchone()
    valid=False
    if row and row['expires']>time.time() and row['attempts']<5:
        salt,hashed=row['hash'].split(':');valid=hmac.compare_digest(hashed,hashlib.sha256((salt+str(value)).encode()).hexdigest())
        c.execute('UPDATE email_code SET attempts=attempts+1 WHERE email=?',(address,))
    if valid:c.execute('DELETE FROM email_code WHERE email=?',(address,))
    c.commit();require(valid,'認証コードが無効または期限切れです')
    row=c.execute('SELECT name FROM email_identity WHERE email=?',(address,)).fetchone();require(row)
    return row['name']

READ={'intent-history','intent-history-detail','project','revision','asset','intent-run','intent-run-latest','patterns','policies'}
EDIT={'intent-history-remove','intent-history-select','save','solve','migrate','height-source','height-preview','modules','module-preview','fork','file','intent-plan','intent-reference'}
AI={'ai','design-concept','intent-candidates','intent-run-start','intent-run-review','intent-run-stop','intent-propose'}
def gate(c,route,method,pid,u,body,deployment=False):
    """Return effective legacy role only after project capability authorization."""
    root=root_for(c,pid) if pid else None
    scoped=bool(root and (root['managed'] or deployment))
    # Email principals must never fall through to legacy global membership/role checks.
    principal=c.execute('SELECT 1 FROM email_identity WHERE name=?',(u['name'],)).fetchone()
    if not scoped:
        require(not (deployment or principal) or route in ('patterns','policies','logout','projects','workspaces') or glp(c,u,deployment))
        return None
    cap=None
    if route=='intent-plan' and body.get('via')=='text':cap='ai'
    elif route=='intent-candidates' and body.get('via')=='local':cap='edit'
    elif route in EDIT:cap='edit'
    elif route in AI:cap='ai'
    elif route in ('job','download','jobStatus'):cap='export'
    elif route=='review':cap='edit' if body.get('state')=='review' else 'review'
    elif route=='pilot-channels':cap='edit'
    elif route not in READ:require(False)
    m=permission(c,root['id'],u,cap,deployment)
    if cap=='ai':permission(c,root['id'],u,'edit',deployment)
    cg=route=='job' and body.get('kind')=='cg'
    if route=='jobStatus':
        task=c.execute('SELECT kind FROM task WHERE id=? AND pid=?',(body.get('id',''),pid)).fetchone()
        cg=bool(task and task['kind']=='cg')
    if cg:require(m['role'] in ('glp','manager') or 'review' in m['caps'])
    return 'admin' if m['role'] in ('glp','manager') or cap=='review' else 'designer'

def check_task(c,key,deployment=False):
    if not c.execute("SELECT 1 FROM sqlite_master WHERE name='task_actor'").fetchone():return
    row=c.execute('SELECT * FROM task_actor WHERE id=?',(key,)).fetchone()
    if not row:
        # Legacy queued tasks cannot escape a subsequently managed project.
        old=c.execute('SELECT pid FROM task WHERE id=?',(key,)).fetchone()
        if not old:old=c.execute('SELECT pid FROM intent_run WHERE id=?',(key,)).fetchone()
        root=root_for(c,old['pid']) if old else None
        require(not root or not (root['managed'] or deployment));return
    u=c.execute('SELECT name,role FROM users WHERE name=?',(row['name'],)).fetchone()
    if row['name']=='local' and not deployment:u={'name':'local','role':'admin'}
    root=root_for(c,row['pid']);require(root)
    if not root['managed'] and not deployment:return
    permission(c,root['id'],u,row['cap'],deployment)


def validate_scene(c,wid,body):
    check(isinstance(body,dict),'配置データが不正です')
    allowed={'items','camera','locked','background','foreground','reference','referenceWidth','renderBrief','externalConsent','permissionSource'}
    check(set(body)<=allowed,'未知の配置項目です')
    items=body.get('items',[]);check(isinstance(items,list) and len(items)<=30,'建物は30棟までです')
    seen=set()
    for item in items:
        check(isinstance(item,dict) and set(item)=={'pid','n','position','angle','visible','locked','opacity'},'建物配置が不正です')
        check(item['pid'] not in seen,'同じ建物は一度だけ配置してください');seen.add(item['pid'])
        check(c.execute('SELECT 1 FROM building WHERE wid=? AND pid=?',(wid,item['pid'])).fetchone(),'別案件の建物は追加できません')
        check(type(item['n']) is int and c.execute('SELECT 1 FROM revision WHERE pid=? AND n=?',(item['pid'],item['n'])).fetchone(),'保存版を選択してください')
        check(isinstance(item['position'],list) and len(item['position'])==3,'位置は3成分です')
        check(all(type(v) in (int,float) and math.isfinite(v) and abs(v)<=100000 for v in item['position']+[item['angle']]),'位置・角度が範囲外です')
        check(type(item['opacity']) in (int,float) and 0<=item['opacity']<=1,'表示濃度が不正です')
        check(all(type(item[k]) is bool for k in ('visible','locked')),'表示・ロックが不正です')
    camera=body.get('camera')
    if camera:
        check(set(camera)=={'position','target','fov'},'視点が不正です')
        check(all(isinstance(camera[k],list) and len(camera[k])==3 and all(type(v) in (int,float) and math.isfinite(v) and abs(v)<=100000 for v in camera[k]) for k in ('position','target')),'視点が不正です')
        check(type(camera['fov']) in (int,float) and 10<=camera['fov']<=100,'画角が不正です')
    for k in ('background','foreground','reference'):
        if body.get(k):check(c.execute('SELECT 1 FROM workspace_asset WHERE wid=? AND id=?',(wid,body[k])).fetchone(),'案件の画像を選択してください')
    check(type(body.get('locked',False)) is bool and type(body.get('externalConsent',False)) is bool,'確認項目が不正です')
    check(isinstance(body.get('permissionSource',''),str) and len(body.get('permissionSource',''))<=500,'写真の利用根拠は500文字以内です')
    check(type(body.get('referenceWidth',100)) in (int,float) and 0<body.get('referenceWidth',100)<=100000,'配置図幅をご確認ください')
    from .image_edit import scene_prompt
    scene_prompt('dry',body.get('renderBrief',{}),'day')
    return body
