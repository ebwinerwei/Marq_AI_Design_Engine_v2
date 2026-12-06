"""V2 colour proposals on the original A/B/C panel grid. Legacy solvers stay unchanged."""
from collections import defaultdict
from copy import deepcopy
from fractions import Fraction
import math

from .geometry import bounds, area
from .intent import (RULE_HASH, MAX_CELLS, NODE_BUDGET, require, unit, anchor_features,
                     face_for, geometry_input, accent, measures, choose, build_target)
from .layout import pattern, columns, levels, calculate, calculate_groups, finish_solution, digest, solve as baseline
from .policy import normalize

FIELDS={'version','revisionId','baseResultId','basisHash','ruleHash','faceId','mode','anchors',
        'quietIntervals','peaks','layerBias','heightRegions','overallTrend','strictLayers',
        'keepOfficial','releaseWaveSequence'}


def grid(spec, fid, base):
    p=normalize(spec);face=face_for(p,fid)
    group=[f for f in p['faces'] if f.get('group',f['id'])==face.get('group',fid)]
    t='A' if p['mode']=='H' and p['pitch']<=750 else 'B' if p['mode']=='H' else 'C'
    heights=[sum(f.get('floors',p['floors']))+f.get('parapet',0) for f in group]
    # Different vertical grids within one expansion group cannot share a selection matrix.
    require(len(set(tuple(f.get('floors',p['floors']))+(f.get('parapet',0),) for f in group))==1,
            '連続立面の階高が異なります。共通グリッドを確認してください')
    H=heights[0];cols=columns(group,p['pitch'],t);W=sum(sum(f['spans']) for f in group)
    reverse=p.get('scan')=='right' or (p.get('scan','auto')=='auto' and len(group)==1 and any(
        f['kind']=='logo' and f.get('corner')=='right' for f in group[0].get('features',[])))
    if reverse:cols=[(W-x-w,w) for x,w in cols] if t=='C' else list(reversed(cols))
    rows=list(reversed(group[0].get('floors',p['floors'])))
    rows[0]+=group[0].get('parapet',0)
    if t!='C':rows=[p['pitch']*len(pattern(p)[t][0])]*math.ceil(H/(p['pitch']*len(pattern(p)[t][0])))
    require(len(rows)*len(cols)<=MAX_CELLS,'意図試算は展開グループ96モジュールまでです。対象範囲を確認してください')
    prior=levels(p,group,len(rows),cols,p.get('wave','234565432'),base['seed'])
    observed={}
    for q in base['pieces']:
        if q['face'] not in {f['id'] for f in group}:continue
        r,c,_=map(int,q['panel'].rsplit('/',1)[1].split('.'));key=(r-1,c-1)
        require(key not in observed or observed[key]==q['level'],'連続モジュールの番手が一致しません')
        observed[key]=q['level'];prior[r-1][c-1]=q['level']
    offset=0
    for f in group:
        if f['id']==fid:break
        offset+=sum(f['spans'])
    return p,face,group,t,rows,cols,prior,offset,H


def validate(spec,d,base):
    require(isinstance(d,dict) and set(d)==FIELDS,'AI配色提案の項目を確認してください')
    require(type(d['version']) is int and d['version']==2 and type(d['revisionId']) is int and d['revisionId']>0,
            'AI配色提案の版を確認してください')
    require(d['mode']==spec['mode'] and d['basisHash']==geometry_input(spec) and d['ruleHash']==RULE_HASH
            and d['baseResultId']==base['resultId'],'基準版・板割・規則が変更されています。保存して候補を再作成してください')
    require(base.get('dependencies',{}).get('ruleHash',RULE_HASH)==RULE_HASH,'保存版の規則と現在の規則が異なります')
    require(spec.get('intentPlanVersion')==1,'意図計画を有効にしてください')
    require(spec.get('rules','p18-baseline')=='p18-baseline','比較用位図では配色提案を適用できません')
    f=face_for(spec,d['faceId'])
    require(isinstance(d['anchors'],list) and len(d['anchors'])<=4 and all(isinstance(k,str) and k in anchor_features(f) for k in d['anchors']),
            '入口・ロゴの参照を確認してください')
    require(all(type(d[k]) is bool for k in ('strictLayers','keepOfficial','releaseWaveSequence'))
            and d['overallTrend'] in ('reduce','increase','balance') and unit(d['layerBias']),'設計目標を確認してください')
    for name,keys in [('quietIntervals',{'start','end'}),('peaks',{'center','width','strength'}),
                      ('heightRegions',{'start','end','top','bottom','density'})]:
        require(isinstance(d[name],list) and len(d[name])<=4,'目標領域は各4件以内です')
        for v in d[name]:
            require(isinstance(v,dict) and set(v)==keys and all(unit(x) for x in v.values()),'目標領域の座標が不正です')
            require(v['width']>0 if name=='peaks' else v['start']<v['end'],'正の幅が必要です')
            if name=='heightRegions':require(v['top']<v['bottom'],'正の高さが必要です')
    for i,a in enumerate(d['heightRegions']):
        for b in d['heightRegions'][i+1:]:
            require(not (max(a['start'],b['start'])<min(a['end'],b['end']) and max(a['top'],b['top'])<min(a['bottom'],b['bottom'])),
                    '高さ別の目標領域が重複しています。範囲を分けてください')
    return f


def target(d,u,v):
    if any(q['start']<=u<=q['end'] for q in d['quietIntervals']):return 0
    background=0
    for region in d['heightRegions']:
        if region['start']<=u<=region['end'] and region['top']<=v<=region['bottom']:
            background=region['density'];break
    return min(10000,round(background*10000)+build_target(d,u,1-v,2))


def solve(spec,d,base):
    validate(spec,d,base)
    from .module_integrity import check
    check(spec,base)
    require(not d['keepOfficial'],'公式配列の固定により配色の可変項目がありません。貼り方向を保ったAI配色案を比較できます')
    require(not spec.get('waveSequence') or d['releaseWaveSequence'],
            '領域波形が固定されています。固定を外した比較案の作成を明示的に選択してください')
    p,f,group,t,rows,cols,prior,offset,H=grid(spec,d['faceId'],base)
    fid=f['id'];width=sum(f['spans']);nr=len(rows);nc=len(cols);num=len(pattern(p)[t])
    # Evaluate the original cutter on the full expansion group, preserving IDs and junctions.
    samples=[calculate(dict(p,faces=group,locks={}),base['seed'],[[n]*nc for _ in rows]) for n in range(num)]
    original={q['id']:q for q in base['pieces']};cells=defaultdict(list)
    for q in base['pieces']:
        if q['face']==fid:
            r,c,_=map(int,q['panel'].rsplit('/',1)[1].split('.'));cells[r-1,c-1].append(q)
    tables=[]
    for sample in samples:
        table=defaultdict(lambda:dict(accent=Fraction(),den=Fraction(),visible=Fraction(),valid=True))
        for q in sample['pieces']:
            r,c,_=map(int,q['panel'].rsplit('/',1)[1].split('.'));cell=table[r-1,c-1];old=original.get(q['id'])
            require(old is not None and all(q[k]==old[k] for k in ('poly','panel','area','hidden')),'配色候補で板割が変わりました')
            if q['face']!=fid or q['panel'] in p.get('locks',{}):
                if q['finish']!=old['finish']:cell['valid']=False
            if q['face']!=fid:continue
            ar=Fraction(str(area(q['poly'])))
            if not q['hidden']:cell['visible']+=ar
            if f.get('denominator')!='visible' or not q['hidden']:
                cell['den']+=ar
                if q['finish']==accent(p):cell['accent']+=ar
        tables.append(table)
    options=[];targets=[];den=Fraction();top=0;baseline_cost=0
    for r,rh in enumerate(rows):
        row=[]
        for c,(x,w) in enumerate(cols):
            lo=max(x,offset);hi=min(x+w,offset+width)
            u=(lo+hi)/2/width-offset/width;v=(top+min(H,top+rh))/2/H
            goal=target(d,u,v);row.append(goal)
            q=tables[0][r,c];den+=q['den'];old=prior[r][c]
            # Freeze cross-boundary modules even when their non-target fragments are covered.
            frozen=(lo>=hi or (x<offset-1e-7 and offset>1e-7) or
                    (x+w>offset+width+1e-7 and offset+width<sum(sum(a['spans']) for a in group)-1e-7))
            allowed=[old] if frozen or not q['visible'] else range(num)
            if p.get('tenantTop') and r==0:allowed=[old]
            if p['mode']=='wave' and c in p.get('blankCols',[]):allowed=[n for n in allowed if n<2 or n==old]
            values=[]
            for n in allowed:
                a=tables[n][r,c]
                if not a['valid']:continue
                cost=round(abs(a['accent']-goal*a['den']/10000))
                values.append((cost*(MAX_CELLS*num+1)+abs(n-old),n,a['accent']))
            require(values,'固定板と強制被覆が両立しません')
            options.append(values)
            baseline_cost+=round(abs(tables[old][r,c]['accent']-goal*q['den']/10000))
        targets.append(row);top+=rh
    before,_=measures(p,f,base['pieces']);limit=f.get('limit',p.get('limit'))
    effective=limit
    if d['overallTrend']=='reduce' and den:
        cap=max(Fraction(),Fraction(str(before))-1)*100/den
        effective=min(Fraction(str(limit)),cap) if limit is not None else cap
    chosen,state=choose(options,effective,den,NODE_BUDGET,nc if d['strictLayers'] else 0)
    require(state!='incomplete','計算未完了です。探索予算内に可行解が見つかりませんでした')
    require(chosen is not None,'面積上限・固定板・層間条件が両立しません')
    def objective(ns):
        return sum(round(abs(tables[n][i//nc,i%nc]['accent']-targets[i//nc][i%nc]*tables[n][i//nc,i%nc]['den']/10000)) for i,n in enumerate(ns))
    # One bounded retry; never flip an arbitrary panel merely to manufacture a difference.
    if objective(chosen)>=baseline_cost:
        alternatives=[]
        for i,opts in enumerate(options):
            r,c=divmod(i,nc);old=prior[r][c]
            better=[v for v in opts if v[1]!=old and v[0]//(MAX_CELLS*num+1)<round(abs(tables[old][r,c]['accent']-targets[r][c]*tables[old][r,c]['den']/10000))]
            if better:alternatives.append((min(v[0] for v in better),i,better))
        if alternatives:
            _,i,better=min(alternatives);retry=list(options);retry[i]=better
            next_choice,next_state=choose(retry,effective,den,NODE_BUDGET,nc if d['strictLayers'] else 0)
            if next_choice is not None and objective(next_choice)<objective(chosen):chosen,state=next_choice,next_state
    require(objective(chosen)<baseline_cost,'現在案より目標分布が改善する変更案は見つかりませんでした。固定条件と目標を確認してください')
    matrix=[chosen[i:i+nc] for i in range(0,len(chosen),nc)]
    # Preserve previous explicit selections; untouched standard groups use their saved seed.
    # The 96-cell search bound applies to the target group, not other frozen elevations.
    selections=deepcopy(base.get('intentSelections',{}));selections[group[0]['id']]=matrix
    result=finish_solution(p,deepcopy(calculate_groups(p,base['seed'],selections)))
    require(not result['issues'],' ／ '.join(result['issues']))
    changed=set();visible_area=0
    require(len(result['pieces'])==len(original),'裁片数が変わっています')
    for q in result['pieces']:
        old=original[q['id']]
        require(all(q[k]==old[k] for k in ('poly','panel','area','hidden')),'幾何の照合に失敗しました')
        if q['face']!=fid:
            require(all(q[k]==old[k] for k in ('finish','level')),'非対象立面が変更されています')
            q.update(deepcopy(old));continue
        if q['panel'] in p.get('locks',{}):require(q['finish']==old['finish'],'固定板が変更されています')
        if q['finish']!=old['finish'] and not q['hidden']:
            changed.add(q['panel']);visible_area+=area(q['poly'])
        # Generated ordering is not the official P20 sequence.
        q['trace']=[v for v in q['trace'] if v not in ('P20','V31-33')]+['AI.design.v2']
    require(changed and visible_area>0,'可視の配色変更がありません。原図は新案として採用できません')
    require(result['labels']==base['labels'] and result['trims']==base['trims'],'開口・ロゴ・見切りが変わっています')
    actual,denominator=measures(p,f,result['pieces'])
    require(limit is None or Fraction(str(actual))*100<=Fraction(str(limit))*Fraction(str(denominator)),'面積上限を超えています')
    if d['overallTrend']=='reduce':require(actual<before,'強調を減らす目標に対して面積が減っていません')
    if d['overallTrend']=='increase':require(actual>before,'強調を増やす目標に対して面積が増えていません')
    summary=next(s for s in result['faces'] if s['face']==fid)
    require(math.isclose(summary['ratio'],100*actual/denominator if denominator else 0,abs_tol=1e-8),'面積集計が一致しません')
    reference={k:v for k,v in spec.items() if k not in ('intentDraft','intentDesignV2','forkedIntentResult')}
    if spec['mode']=='wave':reference['mode']='V'
    official=baseline(reference)
    official_colors={q['id']:q['finish'] for q in official['pieces']}
    differs=any(official_colors.get(q['id'])!=q['finish'] for q in result['pieces'])
    profile=defaultdict(lambda:[0,0,0,1,0]);regions=[]
    for (r,c),pieces in cells.items():
        x,w=cols[c];u=(max(x,offset)+min(x+w,offset+width))/2/width-offset/width
        a=tables[matrix[r][c]][r,c];v=profile[c];v[0]+=float(a['accent']);v[1]+=float(a['den']);v[2]+=float(a['den'])*targets[r][c]/10000;v[3]=min(v[3],max(0,(x-offset)/width));v[4]=max(v[4],min(1,(x+w-offset)/width))
    for region in d['heightRegions']:
        totals=[]
        for pieces in (base['pieces'],result['pieces']):
            a=denr=0
            for q in pieces:
                if q['face']!=fid or q['hidden']:continue
                x,y,X,Y=bounds(q['poly']);u=(x+X)/2/width;v=(y+Y)/2/H
                if region['start']<=u<=region['end'] and region['top']<=v<=region['bottom']:
                    denr+=area(q['poly']);a+=area(q['poly']) if q['finish']==accent(p) else 0
            totals.append(a/denr if denr else None)
        regions.append(dict(**region,before=totals[0],actual=totals[1],basis='可視裁片の中心が領域内の板面積'))
    facts=dict(faceId=fid,baseRevision=d['revisionId'],baseResultId=base['resultId'],ruleHash=RULE_HASH,
               selectedLevels=matrix,targetBasisPoints=targets,search=state,baseAccentMM2=before,accentMM2=actual,
               denominatorMM2=denominator,denominator=f.get('denominator','net'),limitPercent=limit,
               limitStatus='未設定' if limit is None else '上限内',changedPanels=sorted(changed),changedVisibleMM2=visible_area,
               source=['G18','AI配色提案 v2'],quietIntervals=d['quietIntervals'],regions=[],heightRegions=regions,
               profile=sorted([dict(u=(lo+hi)/2,actual=a/de,target=ta/de) for a,de,ta,lo,hi in profile.values() if de],key=lambda v:v['u']),
               objectiveBefore=baseline_cost,objectiveAfter=objective(chosen),officialSequence='difference' if differs else 'same',
               designVersion=2,brandReview='版の照査記録を参照')
    facts['factId']=digest([d,facts])[:24]
    result.update(intentSelections=selections,intentFacts=facts)
    result['moduleIntegrity']=check(spec,result)
    result['meaning']=f"{fid}面の貼り方向・板割を保持したAI配色提案です。アクセント {before/1e6:.2f} → {actual/1e6:.2f} m²、可視変更 {len(changed)} 枚・{visible_area/1e6:.2f} m²。公式配列との差分：{'あり' if differs else 'なし'}。ブランド承認は版の照査記録で確認してください。"
    result['engineVersion']='3.1.0 + intent-design-v2'
    result['resultId']=digest([result['resultId'],facts['factId'],result['pieces']])[:24]
    return result
