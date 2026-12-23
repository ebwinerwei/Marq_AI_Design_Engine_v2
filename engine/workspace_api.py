"""Small workspace API; isolated from single-building design algorithms."""
import base64
import hashlib
import json
import secrets
from pathlib import Path
from . import workspaces as w

ROUTES={'workspaces','workspace-new','workspace','workspace-update','workspace-member','workspace-building','workspace-scene','workspace-asset','workspace-ai','workspace-results'}

def handle(s,h,c,route,b,q,u,deployment):
    get=h.command=='GET';wid=q.get('wid',[b.get('wid','')])[0]
    if route=='workspaces':
        rows=[]
        for item in c.execute('SELECT * FROM workspace ORDER BY rowid DESC').fetchall():
            if not item['managed'] and not deployment:
                # Legacy workspace still follows its old visibility policy until explicitly activated.
                visible=w.glp(c,u,deployment) or c.execute('SELECT 1 FROM membership m JOIN building b ON b.pid=m.pid WHERE b.wid=? AND m.name=?',(item['id'],u['name'])).fetchone()
                if visible:rows.append(dict(item,permission={'role':'legacy','caps':[]}))
                continue
            try:p=w.permission(c,item['id'],u,deployment=deployment)
            except PermissionError:continue
            rows.append(dict(item,permission=p))
        h.reply({'items':rows,'glp':w.glp(c,u,deployment)});return
    if route=='workspace-new':
        w.require(not get and w.glp(c,u,deployment));w.dates(b['start'],b['end'])
        name=str(b['name']).strip();w.check(0<len(name)<=100,'案件名を入力してください');wid=secrets.token_hex(10)
        c.execute('INSERT INTO workspace VALUES(?,?,?,?,1,1,0)',(wid,name,b['start'],b['end']));w.event(c,wid,u,'create');h.reply({'id':wid});return
    if route=='workspace-update':
        w.require(not get and w.glp(c,u,deployment));w.dates(b['start'],b['end'])
        name=str(b['name']).strip();w.check(0<len(name)<=100 and type(b['active']) is bool,'案件設定が不正です')
        if not c.execute('UPDATE workspace SET name=?,start=?,end=?,active=?,managed=1,version=version+1 WHERE id=? AND version=?',(name,b['start'],b['end'],int(b['active']),wid,b['version'])).rowcount:raise FileExistsError('案件設定が更新されています。再読込してください')
        w.event(c,wid,u,'settings');h.reply({'ok':True});return
    m=w.permission(c,wid,u,deployment=deployment)
    if route=='workspace':
        item=dict(c.execute('SELECT * FROM workspace WHERE id=?',(wid,)).fetchone())
        buildings=[dict(v) for v in c.execute('SELECT p.* FROM project p JOIN building b ON b.pid=p.id WHERE b.wid=?',(wid,))]
        members=[]
        if m['role'] in ('glp','manager'):
            members=[dict(v) for v in c.execute('SELECT m.*,e.email FROM workspace_member m JOIN email_identity e ON e.name=m.name WHERE wid=?',(wid,)) if m['role']=='glp' or v['company']==m['company']]
        h.reply({'workspace':item,'buildings':buildings,'members':members,'permission':m,'scenes':[v[0] for v in c.execute('SELECT n FROM workspace_scene WHERE wid=? ORDER BY n DESC',(wid,))]});return
    if route=='workspace-member':
        w.require(not get and m['role'] in ('glp','manager'))
        address=w.email(b['email']);company=str(b['company']).strip();role=b['role'];caps=b.get('caps',[])
        w.check(0<len(company)<=100 and role in ('manager','member') and isinstance(caps,list) and set(caps)<=set(w.CAPS),'メンバー設定が不正です')
        w.check('ai' not in caps or 'edit' in caps,'AI利用には編集権限も必要です');w.check(type(b['active']) is bool,'有効状態が不正です')
        identity=c.execute('SELECT * FROM email_identity WHERE email=?',(address,)).fetchone()
        old=c.execute('SELECT * FROM workspace_member WHERE wid=? AND name=?',(wid,identity['name'])).fetchone() if identity else None
        w.require(not identity or not identity['glp'],'GLP管理者はここでは変更できません')
        if m['role']=='manager':
            w.require(role=='member' and company==m['company'] and (not old or old['role']=='member' and old['company']==company))
        name=w.enroll(c,address)
        c.execute('INSERT OR REPLACE INTO workspace_member VALUES(?,?,?,?,?,?)',(wid,name,company,role,json.dumps(caps),int(b['active'])))
        w.event(c,wid,u,'member '+address+' '+role+' '+str(b['active']));h.reply({'ok':True});return
    if route=='workspace-building':
        w.require(not get);w.permission(c,wid,u,'edit',deployment)
        name=str(b['name']).strip();w.check(0<len(name)<=100,'棟名を入力してください');pid=secrets.token_hex(10)
        c.execute('INSERT INTO project VALUES(?,?,0,?)',(pid,name,u['name']));c.execute('INSERT INTO membership VALUES(?,?)',(pid,u['name']));c.execute('INSERT INTO building VALUES(?,?)',(pid,wid))
        w.event(c,wid,u,'building '+pid);h.reply({'id':pid});return
    if route=='workspace-scene':
        if get:
            n=q.get('n',[None])[0]
            row=c.execute('SELECT * FROM workspace_scene WHERE wid=?'+(' AND n=?' if n else ' ORDER BY n DESC LIMIT 1'),(wid,int(n)) if n else (wid,)).fetchone()
            h.reply({'n':row['n'],'body':json.loads(row['body'])} if row else {'n':0,'body':{'items':[],'locked':False}});return
        w.permission(c,wid,u,'edit',deployment);body=w.validate_scene(c,wid,b['body']);c.execute('BEGIN IMMEDIATE')
        latest=c.execute('SELECT COALESCE(MAX(n),0) FROM workspace_scene WHERE wid=?',(wid,)).fetchone()[0]
        if b['expectedRevision']!=latest:raise FileExistsError('配置版が更新されています。最新版を開いてください')
        c.execute('INSERT INTO workspace_scene VALUES(?,?,?,?)',(wid,latest+1,s.js(body),u['name']));w.event(c,wid,u,'scene '+str(latest+1));h.reply({'n':latest+1});return
    if route=='workspace-asset':
        if get:
            row=c.execute('SELECT * FROM workspace_asset WHERE wid=? AND id=?',(wid,q['id'][0])).fetchone();w.require(row)
            h.reply((s.DATA/'files'/row['sha']).read_bytes(),row['mime']);return
        w.permission(c,wid,u,'edit',deployment)
        from .image_edit import png
        raw,size=png({'image':b['image']},'image');w.check(max(size)<=4096 and len(raw)<=16*1024*1024,'画像は4096px以下にしてください')
        key=store_asset(s,c,wid,raw);h.reply({'id':key});return
    if route=='workspace-results':
        h.reply([dict(v) for v in c.execute('SELECT id,n FROM workspace_render WHERE wid=? ORDER BY rowid DESC',(wid,))]);return
    if route=='workspace-ai':
        w.require(not get);w.permission(c,wid,u,'edit',deployment);w.permission(c,wid,u,'ai',deployment)
        row=c.execute('SELECT body FROM workspace_scene WHERE wid=? AND n=?',(wid,b['n'])).fetchone();w.check(row,'配置を保存してください')
        body=json.loads(row['body']);w.check(body.get('locked') and body.get('externalConsent') and body.get('permissionSource','').strip() and body.get('background'),'配置をロックし、写真の利用根拠・外部送信許可を保存してください')
        visible=[i for i in body['items'] if i['visible']];w.check(visible,'表示する建物がありません')
        from .image_edit import scene_prompt,png
        _,dimensions=png({'composite':b['composite']},'composite')
        w.check(max(dimensions)<=1536,'合成図は長辺1536px以下にしてください')
        bg=c.execute('SELECT sha FROM workspace_asset WHERE wid=? AND id=?',(wid,body['background'])).fetchone();w.check(bg,'背景写真がありません')
        _,bg_size=png({'image':'data:image/png;base64,'+base64.b64encode((s.DATA/'files'/bg['sha']).read_bytes()).decode()},'image')
        w.check(abs(dimensions[0]/dimensions[1]-bg_size[0]/bg_size[1])<.005,'背景写真と合成図の縦横比が異なります')
        prompt='All buildings in this single composite form one approved site. Keep every building in its exact position, relative scale, depth order and orientation. '
        for index,item in enumerate(visible,1):
            spec=json.loads(c.execute('SELECT spec FROM revision WHERE pid=? AND n=?',(item['pid'],item['n'])).fetchone()[0])
            prompt+=f'Building {index}, named {spec["name"]}, at site position {item["position"]}: '+scene_prompt(spec['stock'],body.get('renderBrief',{}),'day',s.accent_hex(spec),s.silver_hex(spec))+' '
        c.commit()
        result=s.external('image',{'composite':b['composite'],'prompt':prompt},{'externalConsent':True})
        # A request already sent cannot be revoked; delivery remains permission checked.
        w.permission(c,wid,u,'ai',deployment)
        raw,_=png(result,'image');key=store_asset(s,c,wid,raw)
        c.execute('INSERT INTO workspace_render VALUES(?,?,?)',(key,wid,b['n']));w.event(c,wid,u,'render '+key);h.reply({'id':key,'n':b['n']});return
    raise ValueError('未知の案件操作です')

def store_asset(s,c,wid,raw):
    sha=hashlib.sha256(raw).hexdigest();key=secrets.token_hex(10);temp=s.DATA/'files'/key;temp.write_bytes(raw);temp.replace(s.DATA/'files'/sha)
    c.execute('INSERT INTO workspace_asset VALUES(?,?,?,?)',(key,wid,sha,'image/png'));return key
