"""Durable, at-most-once stage claims for paid intent calls; never auto-resume."""
import json
from copy import deepcopy
from .layout import digest
from .intent import require
from . import intent_v3, intent_multimodal as multimodal
from .appearance import appearance, accent_hex, silver_hex
from .intent_candidates import design_context


def setup(c):
    c.execute('CREATE TABLE IF NOT EXISTS intent_run_image(run_id TEXT,slot INTEGER,png TEXT,PRIMARY KEY(run_id,slot))')
    c.execute('CREATE TABLE IF NOT EXISTS intent_run(id TEXT PRIMARY KEY,pid TEXT,n INTEGER,request TEXT,status TEXT,response TEXT,error TEXT)')
    c.execute("UPDATE intent_run SET status='interrupted',error='処理が中断しました。費用状態は不明です。自動再送しません' WHERE status IN ('queued','proposing','reviewQueued','reviewing')")


def start(c,pid,n,b,cfg,spec,base):
    from .module_integrity import check
    check(spec,base)
    require(isinstance(b.get('nonce'),str) and 8<=len(b['nonce'])<=100,'リクエスト識別子が必要です')
    require(b.get('imageConsent') is True,'立面図の外部送信を許可してください')
    require(isinstance(spec.get('intent'),str) and 0<len(spec['intent'].strip())<=4000,'設計意図を入力して保存してください')
    require(not spec.get('intentKeepOfficial') or b.get('releaseOfficial') is True,'公式配列の固定を解除した比較の確認が必要です')
    require(not spec.get('waveSequence') or b.get('releaseWaveSequence') is True,'領域波形の固定解除を確認してください')
    profile=multimodal.profile(cfg);image=multimodal.checked_image(b.get('image'))
    # Validate grid before incurring external cost.
    intent_v3.grid(spec,b['faceId'],base)
    policy=b.get('areaPolicy',dict(mode='auto',tolerance=None))
    sample=dict(title='検証',rationale='検証',background=None,peaks=[],regions=[],path=[dict(x=0,y=0),dict(x=1,y=1)],pathWidth=.1,pathStrength=.5)
    intent_v3.validate(spec,intent_v3.draft(spec,base,n,b['faceId'],sample,policy,bool(b.get('releaseWaveSequence'))),base)
    request=dict(faceId=b['faceId'],nonce=b['nonce'],image=image,areaPolicy=policy,releaseWaveSequence=bool(b.get('releaseWaveSequence')),
                 source=base['resultId'],basisHash=intent_v3.binding(spec),provider=profile['provider'],model=profile['model'],
                 promptVersion=multimodal.PROMPT_VERSION,promptHash=digest(multimodal.PROPOSE),reviewPromptHash=digest(multimodal.REVIEW),engineVersion='intent-design-v3-module-rhythm-1',direction=b.get('direction'))
    require(request['direction'] is None or isinstance(request['direction'],str) and len(request['direction'])<=2000,'再提案の方向を確認してください')
    key=digest([pid,n,b['nonce']])[:32]
    old=c.execute('SELECT * FROM intent_run WHERE id=?',(key,)).fetchone()
    if old:
        old_request=json.loads(old['request']);old_request.pop('reviewImages',None);old_request.pop('reviewAttempts',None)
        require(old_request==request,'同じリクエストIDで内容を変更できません')
        return key,False
    c.execute('INSERT INTO intent_run VALUES(?,?,?,?,?,?,?)',(key,pid,n,json.dumps(request), 'queued','{}',''))
    c.execute('INSERT INTO intent_run_image VALUES(?,?,?)',(key,0,b['image']))
    return key,True


def read(c,pid,key):
    row=c.execute('SELECT * FROM intent_run WHERE id=? AND pid=?',(key,pid)).fetchone()
    require(row is not None,'この案件の処理ではありません')
    return dict(id=key,status=row['status'],response=json.loads(row['response']),error=row['error'],provenance=json.loads(row['request']))


def claim(db,key,stage,previous):
    with db() as c:
        return bool(c.execute('UPDATE intent_run SET status=? WHERE id=? AND status=?',(stage,key,previous)).rowcount)


def work(db,key,cfg,image,review_images=None):
    review=review_images is not None;stage='reviewing' if review else 'proposing'
    if not claim(db,key,stage,'reviewQueued' if review else 'queued'):return
    try:
        with db() as c:
            row=c.execute('SELECT * FROM intent_run WHERE id=?',(key,)).fetchone();req=json.loads(row['request'])
            saved=c.execute('SELECT spec,result FROM revision WHERE pid=? AND n=?',(row['pid'],row['n'])).fetchone()
            require(saved is not None,'基準版がありません')
            spec=json.loads(saved['spec']);base=json.loads(saved['result']);reply=json.loads(row['response'])
        if review:
            body=dict(intent=spec['intent'],imageOrder=['baseline']+[v['candidateId'] for v in reply['candidates']],scope='展開立面のみ。現場視点は未評価',candidates=[dict(candidateId=v['candidateId'],facts=v['result']['intentFacts']) for v in reply['candidates']])
            value=multimodal.request(cfg,body,[image]+review_images,True)
            require(isinstance(value,dict) and set(value)=={'reviews'} and isinstance(value['reviews'],list),'視覚評価の形式が不正です')
            ids={v['candidateId'] for v in reply['candidates']}
            require(len(value['reviews'])==len(ids) and {v.get('candidateId') for v in value['reviews']}==ids,'視覚評価の候補IDが一致しません')
            for v in reply['candidates']:
                review_item=next(x for x in value['reviews'] if x['candidateId']==v['candidateId'])
                require(set(review_item)=={'candidateId','reason','caution'} and all(isinstance(review_item[k],str) and len(review_item[k])<=2000 for k in ('reason','caution')),'視覚評価の説明が不正です')
                v.update(visualStatus='reviewed',visual=review_item)
            status='complete'
        else:
            body=design_context(spec,base,row['n'],req['faceId'],False,req['releaseWaveSequence']);body.update(task='intent-pattern-v3',direction=req['direction'],areaPolicy=req['areaPolicy'],
                colors=dict(Silver=silver_hex(spec),Accent=accent_hex(spec) or ('#F8F8F5' if spec['stock']=='cs' else '#607895')),scope='展開立面のみ',patternPolicy=spec.get('patternPolicy',{'version':1,'maxHorizontalModules':2}))
            from .layout import RULE
            kind=body['face']['moduleType']
            body['standardModules']=dict(type=kind,bits=RULE['bits'][kind],direction='top-to-bottom' if kind in ('A','B') else 'left-to-right',meaning='0=Silver; 1=Accent. Only the engine selects these verified patterns.')
            # Remove legacy strategy semantics from the new request.
            body['constraints'].pop('strictLayers',None)
            value=multimodal.request(cfg,body,[image])
            reply=intent_v3.previews(spec,base,row['n'],req['faceId'],value,req['areaPolicy'],req['releaseWaveSequence'])
            for v in reply['candidates']:v['result']['appearance']=appearance(spec,v['result'])
            reply['provenance']=req;reply['strategyResponse']=value;status='candidates'
        with db() as c:
            c.execute('UPDATE intent_run SET status=?,response=?,error=? WHERE id=? AND status=?',(status,json.dumps(reply,ensure_ascii=False),'',key,stage))
    except Exception as exc:
        # Provider exceptions may contain sensitive request details; only expose controlled errors.
        message=str(exc) if isinstance(exc,ValueError) else 'AI処理が完了しませんでした。自動再送しません。接続設定とサーバーを確認してください'
        with db() as c:c.execute('UPDATE intent_run SET status=?,error=? WHERE id=? AND status=?',('reviewFailed' if review else 'failed',message[:1000],key,stage))


def saved_candidate(c,pid,spec):
    record=spec['intentDesignV3']
    require(isinstance(record,dict) and set(record)=={'runId','candidateId','basisHash'},'V3選択の形式が不正です')
    run=read(c,pid,record['runId'])
    require(record['basisHash']==intent_v3.binding(spec)==run['provenance']['basisHash'],'板割・意図・色・条件が変更されました。意図計画を解除して再作成してください')
    candidate=next((v for v in run['response'].get('candidates',[]) if v['candidateId']==record['candidateId']),None)
    require(candidate is not None,'保存された候補がありません')
    result=deepcopy(candidate['result'])
    result['intentFacts']['runId']=record['runId']
    result['intentFacts']['provenance']=run['provenance']
    result['intentFacts']['visualStatus']=candidate['visualStatus']
    if candidate.get('visual'):result['intentFacts']['visual']=candidate['visual']
    return result
