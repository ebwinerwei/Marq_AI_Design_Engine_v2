"""V3 spatial proposals on the original A/B/C panel grid. Legacy solvers stay unchanged."""
from collections import defaultdict
from copy import deepcopy
from fractions import Fraction
import math

from .geometry import bounds, area, classify, rect
from .intent import (RULE_HASH, NODE_BUDGET, require, unit, anchor_features,
                     face_for, geometry_input, accent, measures, choose, build_target)
from .layout import pattern, columns, levels, calculate, calculate_groups, finish_solution, digest, solve as baseline
from .policy import normalize

V3_MAX_CELLS = 192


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
    cells = len(rows) * len(cols)
    require(cells <= V3_MAX_CELLS,
            f'対象面「{fid}」の展開グループ「{face.get("group",fid)}」は'
            f'{len(cols)}列 × {len(rows)}行 = {cells}モジュールです。'
            f'AI三案提案の上限は{V3_MAX_CELLS}モジュールです。対象の立面・連続面の設定を確認してください。')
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


def binding(spec):
    basis=[geometry_input(spec),spec.get('accentHex'),spec.get('silverHex'),spec.get('intent','')]
    # Preserve the binding of archived tasks when no new policy was configured.
    if spec.get('patternPolicy') is not None:basis.append(spec['patternPolicy'])
    return digest(basis)


def validate(spec,d,base):
    require(isinstance(d,dict) and set(d)=={'version','revisionId','baseResultId','basisHash','ruleHash','faceId','mode','strategy','areaPolicy','releaseWaveSequence'},'V3提案の項目が不正です')
    require(d['version']==3 and type(d['revisionId']) is int and d['revisionId']>0,'基準版が不正です')
    require(d['mode']==spec['mode'] and d['basisHash']==binding(spec) and d['ruleHash']==RULE_HASH and d['baseResultId']==base['resultId'],'基準版・意図・色・条件が変わりました。保存して再作成してください')
    require(spec.get('intentPlanVersion')==1 and spec.get('rules','p18-baseline')=='p18-baseline','意図計画とP18位図を有効にしてください')
    require(base.get('dependencies',{}).get('ruleHash',RULE_HASH)==RULE_HASH,'基準版の規則が異なります')
    require(type(d['releaseWaveSequence']) is bool,'波形固定の確認が必要です')
    check_strategy(d['strategy'])
    policy=d['areaPolicy']
    require(isinstance(policy,dict) and set(policy)=={'mode','tolerance'} and policy['mode'] in ('auto','keep','increase','reduce'),'色量条件が不正です')
    require(policy['tolerance'] is None if policy['mode']!='keep' else unit(policy['tolerance']),'保持の許容差を指定してください')
    return face_for(spec,d['faceId'])


def check_strategy(s):
    require(isinstance(s,dict) and set(s)=={'title','rationale','background','peaks','regions','path','pathWidth','pathStrength'},'構成方針の項目が不正です')
    require(all(isinstance(s[k],str) and 0<len(s[k])<=1600 for k in ('title','rationale')),'方針の説明が必要です')
    require(s['background'] is None or unit(s['background']),'背景密度が不正です')
    for key,fields in [('peaks',{'x','y','width','height','strength'}),('regions',{'start','end','top','bottom','density'}),('path',{'x','y'})]:
        require(isinstance(s[key],list) and len(s[key])<=4,'目標は各4件以内です')
        for v in s[key]:
            require(isinstance(v,dict) and set(v)==fields and all(unit(x) for x in v.values()),'目標座標が不正です')
            if key=='peaks':require(v['width']>0 and v['height']>0,'峰の幅と高さは正数です')
            if key=='regions':require(v['start']<v['end'] and v['top']<v['bottom'],'領域の幅と高さは正数です')
    require(unit(s['pathWidth']) and s['pathWidth']>0 and unit(s['pathStrength']),'重心経路が不正です')
    require(s['background'] is not None or s['peaks'] or s['regions'] or len(s['path'])>=2,'全域目標が未定義です')


def target(s,u,v,inherited):
    # Absence is not silver. Inheritance is a soft module-scale reference.
    value=inherited if s['background'] is None else s['background']
    for r in s['regions']:
        if r['start']<=u<=r['end'] and r['top']<=v<=r['bottom']:value=r['density']
    for peak in s['peaks']:
        value+=peak['strength']*math.exp(-.5*(((u-peak['x'])/peak['width'])**2+((v-peak['y'])/peak['height'])**2))
    distance=10
    for a,b in zip(s['path'],s['path'][1:]):
        dx=b['x']-a['x'];dy=b['y']-a['y'];length=dx*dx+dy*dy
        q=max(0,min(1,((u-a['x'])*dx+(v-a['y'])*dy)/length)) if length else 0
        distance=min(distance,math.hypot(u-a['x']-q*dx,v-a['y']-q*dy))
    if distance<10:value+=s['pathStrength']*math.exp(-.5*(distance/s['pathWidth'])**2)
    return max(0,min(1,value))


def solve(spec,d,base):
    validate(spec,d,base)
    from .module_integrity import check
    check(spec,base)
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
    tables=[];spatial_weights={}
    for sample in samples:
        table=defaultdict(lambda:dict(accent=Fraction(),den=Fraction(),visible=Fraction(),valid=True,changed=set(),bins=[[0.,0.] for _ in range(4)]))
        for q in sample['pieces']:
            r,c,_=map(int,q['panel'].rsplit('/',1)[1].split('.'));cell=table[r-1,c-1];old=original.get(q['id'])
            require(old is not None and all(q[k]==old[k] for k in ('poly','panel','area','hidden')),'配色候補で板割が変わりました')
            if q['face']!=fid or q['panel'] in p.get('locks',{}):
                if q['finish']!=old['finish']:cell['valid']=False
            if q['face']!=fid:continue
            ar=Fraction(str(area(q['poly'])))
            if not q['hidden']:
                cell['visible']+=ar
                if q['finish']!=old['finish']:cell['changed'].add(q['panel'])
                if q['id'] not in spatial_weights:
                    cx,cw=cols[c-1];cy=sum(rows[:r-1]);rh=rows[r-1]
                    spatial_weights[q['id']]=[sum(area(part) for part,hit in classify(q['poly'],rect(cx-offset+ix*cw/2,cy+iy*rh/2,cw/2,rh/2)) if hit) for iy in range(2) for ix in range(2)]
                    require(math.isclose(sum(spatial_weights[q['id']]),float(ar),abs_tol=.01),'形態評価の面積分割を照合できません')
                for index,weight in enumerate(spatial_weights[q['id']]):
                    cell['bins'][index][1]+=weight
                    if q['finish']==accent(p):cell['bins'][index][0]+=weight
            if f.get('denominator')!='visible' or not q['hidden']:
                cell['den']+=ar
                if q['finish']==accent(p):cell['accent']+=ar
        tables.append(table)
    options=[];targets=[];den=Fraction();top=0;baseline_cost=0;costs={}
    for r,rh in enumerate(rows):
        for c,(x,w) in enumerate(cols):
            old=tables[prior[r][c]][r,c];inherited=float(old['accent']/old['den']) if old['den'] else 0
            goals=[target(d['strategy'],(x+w*ux-offset)/width,(top+rh*vy)/H,inherited) for vy in (.25,.75) for ux in (.25,.75)]
            for n in range(num):
                # Four spatial cells distinguish equal-area patterns; area-normalized squared error
                # allows graded density without the all-silver bias of per-pixel absolute error.
                costs[r,c,n]=round(sum((a-g*de)**2/de if de else 0 for (a,de),g in zip(tables[n][r,c]['bins'],goals)))
        top+=rh
    top=0
    for r,rh in enumerate(rows):
        row=[]
        for c,(x,w) in enumerate(cols):
            lo=max(x,offset);hi=min(x+w,offset+width)
            u=(lo+hi)/2/width-offset/width;v=(top+min(H,top+rh))/2/H
            qold=tables[prior[r][c]][r,c];goal=round(10000*target(d['strategy'],u,v,float(qold['accent']/qold['den']) if qold['den'] else 0));row.append(goal)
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
                cost=costs[r,c,n]
                values.append((cost*(len({q['panel'] for q in base['pieces']})+1)+len(a['changed']),n,a['accent']))
            require(values,'固定板と強制被覆が両立しません')
            options.append(values)
            baseline_cost+=costs[r,c,old]
        targets.append(row);top+=rh
    before,_=measures(p,f,base['pieces']);limit=f.get('limit',p.get('limit'))
    effective=limit
    policy=d['areaPolicy']
    if policy['mode'] in ('keep','reduce') and den:
        cap=(Fraction(str(before))*(1+Fraction(str(policy['tolerance']))) if policy['mode']=='keep' else max(Fraction(),Fraction(str(before))-1))*100/den
        effective=min(Fraction(str(limit)),cap) if limit is not None else cap
    from .pattern_adjacency import select, diagnose
    minimum=0
    if policy['mode']=='keep':minimum=Fraction(str(before))*(1-Fraction(str(policy['tolerance'])))
    elif policy['mode']=='increase':minimum=Fraction(str(before))+1
    chosen,state=select(p,group,rows,cols,options,samples,effective,den,minimum,preferred_area=before)
    require(state!='incomplete','配置・固定・面積条件を満たす案を探索予算内で発見できませんでした。条件を確認してください')
    require(chosen is not None,'面積上限と固定板の条件が両立しません')
    def objective(ns):return sum(costs[i//nc,i%nc,n] for i,n in enumerate(ns))
    require(objective(chosen)<baseline_cost,'現在案より目標形態が改善する案を予算内で発見できませんでした')
    matrix=[chosen[i:i+nc] for i in range(0,len(chosen),nc)]
    # Preserve previous explicit selections; untouched standard groups use their saved seed.
    # The proposal capacity applies to the target group, not other frozen elevations.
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
        q['trace']=[v for v in q['trace'] if v not in ('P20','V31-33')]+['AI.design.v3']
    require(changed and visible_area>0,'可視の配色変更がありません。原図は新案として採用できません')
    require(result['labels']==base['labels'] and result['trims']==base['trims'],'開口・ロゴ・見切りが変わっています')
    actual,denominator=measures(p,f,result['pieces'])
    require(limit is None or Fraction(str(actual))*100<=Fraction(str(limit))*Fraction(str(denominator)),'面積上限を超えています')
    if policy['mode']=='reduce':require(actual<before,'強調を減らす目標に対して面積が減っていません')
    if policy['mode']=='increase':require(actual>before,'強調を増やす目標に対して面積が増えていません')
    if policy['mode']=='keep':require(abs(actual-before)<=before*policy['tolerance']+1e-7,'指定された色量保持の許容差に収まりません')
    summary=next(s for s in result['faces'] if s['face']==fid)
    require(math.isclose(summary['ratio'],100*actual/denominator if denominator else 0,abs_tol=1e-8),'面積集計が一致しません')
    reference={k:v for k,v in spec.items() if k not in ('intentDraft','intentDesignV2','intentDesignV3','forkedIntentResult')}
    if spec['mode']=='wave':reference['mode']='V'
    official=baseline(reference)
    official_colors={q['id']:q['finish'] for q in official['pieces']}
    differs=any(official_colors.get(q['id'])!=q['finish'] for q in result['pieces'])
    profile=defaultdict(lambda:[0,0,0,1,0]);regions=[]
    for (r,c),pieces in cells.items():
        x,w=cols[c];u=(max(x,offset)+min(x+w,offset+width))/2/width-offset/width
        a=tables[matrix[r][c]][r,c];v=profile[c];v[0]+=float(a['accent']);v[1]+=float(a['den']);v[2]+=float(a['den'])*targets[r][c]/10000;v[3]=min(v[3],max(0,(x-offset)/width));v[4]=max(v[4],min(1,(x+w-offset)/width))
    facts=dict(faceId=fid,baseRevision=d['revisionId'],baseResultId=base['resultId'],ruleHash=RULE_HASH,
               selectedLevels=matrix,targetBasisPoints=targets,search=state,baseAccentMM2=before,accentMM2=actual,
               denominatorMM2=denominator,denominator=f.get('denominator','net'),limitPercent=limit,
               limitStatus='なし（案件未指定）' if limit is None else '上限内',changedPanels=sorted(changed),changedVisibleMM2=visible_area,
               source=['G18','AIパターン提案 v3'],quietIntervals=[],regions=[],heightRegions=[],areaPolicy=policy,strategy=d['strategy'],
               profile=sorted([dict(u=(lo+hi)/2,actual=a/de,target=ta/de) for a,de,ta,lo,hi in profile.values() if de],key=lambda v:v['u']),
               objectiveBefore=baseline_cost,objectiveAfter=objective(chosen),officialSequence='difference' if differs else 'same',
               designVersion=3,brandReview='版の照査記録を参照')
    fixed=sum(area(q['poly']) for q in result['pieces'] if q['face']==fid and not q['hidden'] and q['panel'] in p.get('locks',{}))
    facts['diagnostics']=dict(background='current-local-soft-reference' if d['strategy']['background'] is None else d['strategy']['background'],
        explicitSilverRegions=[region for region in d['strategy']['regions'] if region['density']==0],lockedVisibleMM2=fixed,
        targetHash=digest(d['strategy']),searchNodeBudget=20000,defaultAreaCap=None,
        limitations='P18離散図块・実窓洞・銀地・固定板を反映。全棟の色率合格を示すものではありません')
    facts['factId']=digest([d,facts])[:24]
    result.update(intentSelections=selections,intentFacts=facts)
    result['meaning']=f"{fid}面の貼り方向・板割を保持したAI配色提案です。アクセント {before/1e6:.2f} → {actual/1e6:.2f} m²、可視変更 {len(changed)} 枚・{visible_area/1e6:.2f} m²。公式配列との差分：{'あり' if differs else 'なし'}。ブランド承認は版の照査記録で確認してください。"
    result['engineVersion']='3.1.0 + intent-design-v3'
    result['resultId']=digest([result['resultId'],facts['factId'],result['pieces']])[:24]
    from .intent_rules import verify
    verify(spec,base,result,fid)
    result['moduleIntegrity']=check(spec,result)
    result['patternCheck']=diagnose(spec,result,fid)
    require(result['patternCheck']['status']=='passed','配置チェックに未達があります')
    return result


def draft(spec,base,revision,fid,strategy,policy=None,release=False):
    return dict(version=3,revisionId=revision,baseResultId=base['resultId'],basisHash=binding(spec),
                ruleHash=RULE_HASH,faceId=fid,mode=spec['mode'],strategy=deepcopy(strategy),
                areaPolicy=policy or dict(mode='auto',tolerance=None),releaseWaveSequence=release)


def spatial_signature(spec,result,fid):
    f=next(f for f in result['faces'] if f['face']==fid);bins=[[0.,0.] for _ in range(24)]
    for q in result['pieces']:
        if q['face']!=fid or q['hidden']:continue
        x,y,X,Y=bounds(q['poly']);i=min(5,int((x+X)/2/f['width']*6))+6*min(3,int((y+Y)/2/f['height']*4))
        ar=area(q['poly']);bins[i][1]+=ar
        if q['finish']==accent(spec):bins[i][0]+=ar
    values=[a/b if b else 0 for a,b in bins];mean=sum(values)/len(values)
    norm=math.sqrt(sum((v-mean)**2 for v in values))
    return [(v-mean)/norm if norm else 0 for v in values]


def diverse(spec,a,b,fid):
    old={q['id']:q for q in a['pieces']};total=changed=0
    for q in b['pieces']:
        if q['face']==fid and not q['hidden']:
            ar=area(q['poly']);total+=ar
            if q['finish']!=old[q['id']]['finish']:changed+=ar
    # Product diversity thresholds, NOT brand rules or accent-area bounds.
    sa=spatial_signature(spec,a,fid);sb=spatial_signature(spec,b,fid)
    return changed>total*.025 and sum((x-y)**2 for x,y in zip(sa,sb))>.10


def previews(spec,base,revision,fid,value,policy=None,release=False):
    require(isinstance(value,dict) and set(value)=={'interpretation','proposals'},'AI提案形式が不正です')
    require(isinstance(value['interpretation'],str) and len(value['interpretation'])<=4000,'AI説明が不正です')
    require(isinstance(value['proposals'],list) and 4<=len(value['proposals'])<=6,'異なる方針を4〜6件取得できませんでした')
    out=dict(source='ai',revision=revision,baseResultId=base['resultId'],interpretation=value['interpretation'],candidates=[],failures=[],questions=[],scope='貼り方向・板割を保持。P20公式順序とは別のAI提案です。')
    for strategy in value['proposals']:
        try:
            d=draft(spec,base,revision,fid,strategy,policy,release);result=solve(spec,d,base)
            require(all(diverse(spec,result,c['result'],fid) for c in out['candidates']),'既存候補と形態が近いため統合しました')
            out['candidates'].append(dict(title=strategy['title'],rationale=strategy['rationale'],unmet=[],draft=d,result=result,visualStatus='pending',candidateId=result['resultId']))
            if len(out['candidates'])==3:break
        except ValueError as exc:out['failures'].append(str(exc))
    # One bounded spatial exploration of the first AI direction, never an arbitrary panel flip.
    # At most 7 solves x 20,000 nodes = 140,000 nodes per batch.
    if not out['candidates']:
        alternative=deepcopy(value['proposals'][0])
        if alternative.get('path') or alternative.get('peaks'):
            for point in alternative.get('path',[])+alternative.get('peaks',[]):point['x']=1-point['x']
            alternative['title']+='（反転リズムの局所試算）'
            try:
                d=draft(spec,base,revision,fid,alternative,policy,release);result=solve(spec,d,base)
                out['candidates'].append(dict(title=alternative['title'],rationale=alternative['rationale'],
                    unmet=['AI方針の左右リズムを反転した有界ローカル探索です。意図との対応を確認してください。'],
                    draft=d,result=result,visualStatus='pending',candidateId=result['resultId']))
            except ValueError as exc:out['failures'].append('局所探索：'+str(exc))
    if len(out['candidates'])<3:out['failures'].append('現在の条件と探索予算では独立した3案を発見できませんでした。固定条件を保持しています。')
    return out
