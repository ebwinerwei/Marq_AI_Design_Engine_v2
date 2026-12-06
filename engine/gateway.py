"""Optional approved commercial API connection; no platform-wide configuration."""
import base64,json,secrets,urllib.request
def commercial(cfg,kind,body):
    key=cfg['token'];model=cfg[kind+'Model']
    if kind=='text':
        url='https://api.openai.com/v1/responses'
        schema={'type':'object','properties':{'narrative':{'type':'string'},'mode':{'type':'string','enum':['H','V','wave']},'wave':{'type':'string','enum':['234565432','234323432','654323456','234555432','234567']}},'required':['narrative','mode','wave'],'additionalProperties':False}
        instructions='建築設計の日本語説明を提案する。確定済みの数量や所在地の法令適合を推測しない。'
        if body.get('task')=='intent-regions-v1':
            def regions(keys):
                return {'type':'array','items':{'type':'object','properties':{k:{'type':'number'} for k in keys},
                        'required':keys,'additionalProperties':False}}
            schema={'type':'object','properties':{'quietIntervals':regions(['start','end']),
                    'peaks':regions(['center','width','strength'])},'required':['quietIntervals','peaks'],'additionalProperties':False}
            instructions='設計意図の立地文脈と顧客要望を読み、観察方向と目標に沿って余白とピークを提案してください。各4件まで、位置・幅・強度は0〜1。正の幅としてください。'
        elif body.get('task')=='intent-design-v2':
            from .intent_candidates import DESIGN_INSTRUCTIONS, design_schema
            instructions=DESIGN_INSTRUCTIONS
            schema=design_schema()
        elif body.get('task')=='intent-candidates-v2':
            from .intent_candidates import INSTRUCTIONS, schema as candidate_schema
            instructions=INSTRUCTIONS
            schema=candidate_schema()
        elif body.get('task')=='facade-concept-v1':
            from .concept import INSTRUCTIONS, SECTIONS
            instructions=INSTRUCTIONS
            schema=dict(type='object',properties={key:{'type':'string'} for key in SECTIONS},
                        required=list(SECTIONS),additionalProperties=False)
        data=json.dumps({'model':model,'store':False,'instructions':instructions,'input':json.dumps(body,ensure_ascii=False),'text':{'format':{'type':'json_schema','name':'marq_design','strict':True,'schema':schema}}}).encode()
        content='application/json'
    else:
        url='https://api.openai.com/v1/images/edits'
        from .image_edit import edit_request
        data,content=edit_request(model,body)
    req=urllib.request.Request(url,data=data,headers={'Content-Type':content,'Authorization':'Bearer '+key})
    class Direct(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*a):return None
    try:
        with urllib.request.build_opener(Direct()).open(req,timeout=150) as resp:
            result=json.loads(resp.read(40*1024*1024))
    except urllib.error.HTTPError as exc:
        detail={400:'モデルの画像編集・マスク・指定寸法への対応を確認してください',
                401:'APIキーを確認してください',403:'モデルの利用権限を確認してください',
                429:'利用枠または混雑状況を確認してください'}.get(exc.code,'提供元の状態をご確認ください')
        raise ValueError(f'AIサービス HTTP {exc.code} · {detail}') from exc
    except (urllib.error.URLError,TimeoutError) as exc:
        raise ValueError('AIサービスに接続できません。通信状態を確認して再実行してください') from exc
    if kind=='image':return {'image':'data:image/png;base64,'+result['data'][0]['b64_json']}
    return json.loads(''.join(v['text'] for msg in result['output'] for v in msg.get('content',[]) if v.get('type')=='output_text'))
