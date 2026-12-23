"""Explicit, source-bound height changes. Never reinterpret archived coordinates."""
from copy import deepcopy
import math
from . import rectangular_edit as rectangle
from .geometry import bounds, area, classify, rect, polygon
from .layout import solve, digest
from .module_integrity import check, require
from .intent import geometry_input
from .pattern_adjacency import diagnose

MODES = ('base', 'floor', 'top', 'coordinate')
DERIVED = ('intentDraft', 'intentDesignV2', 'intentDesignV3', 'moduleEdits',
           'forkedIntentResult', 'designConcept', 'aiNarrative', 'heightEdit')


def dimensions(spec):
    return {f['id']: dict(floors=f.get('floors', spec['floors']), parapet=f.get('parapet', 0)) for f in spec['faces']}


def total(value):
    return sum(value['floors']) + value['parapet']


def number(value, zero=False):
    return type(value) in (int, float) and math.isfinite(value) and (value >= 0 if zero else value > 0) and value <= 1e7


def anchor(feature):
    # Offset is derived from the current polygon, so dragging never leaves a stale offset.
    value = feature.get('heightAnchor')
    if value is None:
        return dict(mode='base' if feature['kind'] in ('berth', 'entrance') else 'top' if feature['kind']=='logo' else 'coordinate', floor=None)
    require(isinstance(value, dict) and set(value)=={'mode', 'floor'} and value['mode'] in MODES, '構件の高さ基準が不正です')
    require(type(value['floor']) is int and value['floor']>0 if value['mode']=='floor' else value['floor'] is None, '基準階を確認してください')
    return dict(value)


def catalog(spec):
    dims=dimensions(spec)
    return [dict(face=f['id'], group=f.get('group',f['id']), **dims[f['id']], features=[
        dict(index=i, hash=digest(v), kind=v['kind'], name=str(v.get('number', v.get('text', i+1))),
             anchor=anchor(v), bottom=total(dims[f['id']])-bounds(v['poly'])[3], suggested='heightAnchor' not in v)
        for i,v in enumerate(f.get('features',[]))]) for f in spec['faces']]


def prepare(source, base, request, pid, revision, reference=None):
    plan = request.get('rectangle') if isinstance(request,dict) else None
    keys = {'faces','releaseLocks','acceptBaseline','acknowledgeWarnings'}
    if plan is not None:
        keys.add('rectangle')
        require(reference is not None, '矩形の基準版がありません')
    require(isinstance(request,dict) and set(request)==keys, '寸法変更の項目を確認してください')
    require(type(request['acceptBaseline']) is bool and type(request['acknowledgeWarnings']) is bool, '変更確認を選択してください')
    changes=request['faces'];require(isinstance(changes,list) and 0<len(changes)<=64, '変更する立面を選択してください')
    require(all(isinstance(v,dict) and set(v)=={'id','floors','parapet','anchors'} and isinstance(v['id'],str) for v in changes), '変更面の項目が不正です')
    targets={v['id']:v for v in changes};old=dimensions(source)
    require(len(targets)==len(changes) and set(targets)<=set(old), '変更する立面が一致しません')
    require(plan is not None or any(old[k]!=dict(floors=v['floors'],parapet=v['parapet']) for k,v in targets.items()), '階高・パラペットに変更がありません')
    next_spec=deepcopy(source)
    for key in DERIVED:next_spec.pop(key,None)
    next_spec['intentKeepOfficial']=False
    require(not source.get('model'), '取込3Dモデルは自動変形できません。元版を保持し、寸法を確認したモデルで別案を作成してください')
    originals = {f['id']: f for f in source['faces']}
    if plan is not None:
        require(set(targets)==set(originals), '矩形変更は全4面を対象にしてください')
        rectangle.place(source,next_spec,reference,plan)
        changed = any(f['spans'] != originals[f['id']]['spans'] or
                      math.dist(rectangle.point(f), rectangle.point(originals[f['id']])) > .01 or
                      old[f['id']] != {k: targets[f['id']][k] for k in ('floors','parapet')}
                      for f in next_spec['faces'])
        require(changed, '元版と同じ寸法・基準点です')
        next_spec.pop('passes', None)
        # Retain individual floor schedules unless the operator selected a common one.
        schedules = [v['floors'] for v in changes]
        if all(h == schedules[0] for h in schedules):
            next_spec['floors'] = deepcopy(schedules[0])
    moves=[];warnings=[]
    for face in next_spec['faces']:
        if face['id'] not in targets:continue
        change=targets[face['id']];before=old[face['id']]
        require(isinstance(change['floors'],list) and 1<=len(change['floors'])<=200 and all(number(v) for v in change['floors']) and number(change['parapet'],True), '階高は正の有限値、パラペットは0以上で指定してください')
        H=total(before);newH=sum(change['floors'])+change['parapet'];W=sum(face['spans'])
        require(not face.get('surfaceTriangles') and not face.get('mesh'), face['id']+'：実測面は自動変形できません。再校准が必要です')
        oldW=sum(originals[face['id']]['spans'])
        if face.get('outline'):
            require(face['outline']==rect(0,0,oldW,H),face['id']+'：非矩形輪郭は自動変形できません。別案で輪郭を再確認してください')
            face['outline']=rect(0,0,W,newH)
        entries=change['anchors'];features=face.get('features',[])
        require(isinstance(entries,list) and len(entries)==len(features), '全構件の定位基準を確認してください')
        for i,(feat,entry) in enumerate(zip(features,entries)):
            anchor_keys = {'index','hash','mode','floor'}
            dx = 0
            if plan is not None:
                anchor_keys.add('end')
                require(isinstance(entry,dict) and entry.get('end') in ('left','right'), '構件の水平基準を確認してください')
                if entry['end']=='right':
                    dx=W-oldW
            require(isinstance(entry,dict) and set(entry)==anchor_keys and type(entry['index']) is int and entry['index']==i and entry['hash']==digest(feat), '構件が元版から変更されています。元版を保存し直してください')
            chosen=anchor(dict(feat,heightAnchor=dict(mode=entry['mode'],floor=entry['floor'])))
            mode=chosen['mode'];delta=newH-H if mode in ('base','floor') else 0
            if mode=='floor':
                k=chosen['floor'];require(k<=len(before['floors']) and k<=len(change['floors']),face['id']+'：基準階が存在しません。別の定位基準を選んでください')
                delta-=sum(change['floors'][:k-1])-sum(before['floors'][:k-1])
            if feat['kind'] in ('equipment','slope','road','return','notch','column','ramp'):
                warnings.append(face['id']+' '+str(i+1)+' '+feat['kind']+'：特殊構件の剛体移動と納まりを確認してください')
            prior=deepcopy(feat['poly']);feat['poly']=[[x+dx,y+delta] for x,y in prior];feat['heightAnchor']=chosen
            x,y,X,Y=bounds(polygon(feat['poly']))
            require(x>=0 and y>=0 and X<=W+.0001 and Y<=newH+.0001,face['id']+' '+str(i+1)+'：構件が壁面範囲外です。定位基準または寸法を確認してください')
            require(feat['kind']!='logo' or y>=feat.get('clearanceM',0), 'ロゴ上部のクリアランス不足です')
            moves.append(dict(face=face['id'],index=i,kind=feat['kind'],deltaY=delta,oldPoly=prior,newPoly=feat['poly'],oldBottom=H-max(v[1] for v in prior),newBottom=newH-Y))
        # Only newly introduced overlaps need attention; old legal overlays stay intact.
        old_features=originals[face['id']].get('features',[])
        for i,a in enumerate(features):
            for j,b in enumerate(features[:i]):
                intersects=lambda x,y:sum(area(poly) for poly,inside in classify(x,y) if inside)>1
                if intersects(a['poly'],b['poly']) and not intersects(old_features[i]['poly'],old_features[j]['poly']):
                    warnings.append(face['id']+f'：構件 {j+1} と {i+1} が新たに重なります')
        face['floors']=deepcopy(change['floors']);face['parapet']=change['parapet']
    dims=dimensions(next_spec);groups={}
    for face in next_spec['faces']:groups.setdefault(face.get('group',face['id']),[]).append(face['id'])
    for ids in groups.values():
        require(len({digest(dims[k]) for k in ids})==1,'連続展開グループの階高を揃えてください：'+'・'.join(ids))
    if len({total(v) for v in dims.values()})>1:
        warnings.append('立面ごとに総高さが異なります。屋面と隣接面の納まりを確認してください')
    release=request['releaseLocks'];locks=source.get('locks',{})
    require(isinstance(release,list) and all(isinstance(k,str) and k in locks and k.rsplit('/',1)[0] in targets for k in release), '解除する固定板を確認してください')
    if locks:next_spec['locks']={k:v for k,v in locks.items() if k not in release}
    sample=deepcopy(next_spec);sample['locks']={};plain=solve(sample)
    def shapes(result,key):return sorted(digest([q['poly'],q['hidden'],q['face']]) for q in result['pieces'] if q['panel']==key)
    new_faces = {f['id']: f for f in next_spec['faces']}
    for key in next_spec.get('locks',{}):
        if plan is not None:
            fid = key.rsplit('/',1)[0]
            require(fid in originals and math.dist(rectangle.point(originals[fid]), rectangle.point(new_faces[fid])) <= .01
                    and abs(total(dims[fid])-total(old[fid])) <= .01,
                    '固定板の実位置が変わります：'+key+'。元版を保持するか旧固定を明示的に解除してください')
        require(shapes(base,key) and shapes(base,key)==shapes(plain,key),'旧固定板の形状対応を確認できません：'+key+'。選択面の旧固定を明示的に解除するか、元版を保持してください')
    result=solve(next_spec);result['moduleIntegrity']=check(next_spec,result)
    require(not result['issues'],' ／ '.join(result['issues']))
    result['patternCheck']=diagnose(next_spec,result)
    if source.get('photo'):
        next_spec['photo']['heightReviewRequired']=True;next_spec['photo']['view']='design'
        if source['photo'].get('final'):next_spec['photo']['heightAIStale']=True
        next_spec['photo'].pop('binding',None)
    marker=dict(version=2 if plan is not None else 1,pid=pid,sourceRevision=revision,sourceResult=base['resultId'],request=deepcopy(request))
    next_spec['heightEdit']=marker
    result['heightEdit']=dict(sourceRevision=revision,state='baseline')
    result['meaning']='寸法変更後の基準案・AI再提案前。'+result['meaning']
    if plan is not None:
        from .appearance import roof, floor
        require(roof(next_spec,result) and floor(next_spec,result),'新しい矩形の屋根・床を構築できません')
    return dict(spec=next_spec,result=result,moves=moves,warnings=warnings,heights=dims,
                canApply=request['acceptBaseline'] and (not warnings or request['acknowledgeWarnings']))


def verify(c,pid,spec):
    """Check a new transition; already saved transitions allow ordinary subsequent edits."""
    record=spec.get('heightEdit')
    if record is None:return
    require(isinstance(record,dict) and set(record)=={'version','pid','sourceRevision','sourceResult','request'} and record['version'] in (1,2) and type(record['sourceRevision']) is int, '寸法変更の元版記録が不正です')
    import json
    require(isinstance(record['request'],dict) and ('rectangle' in record['request'])==(record['version']==2),'寸法変更の記録形式が不正です')
    for row in c.execute('select spec from revision where pid=? order by n desc',(pid,)):
        saved=json.loads(row['spec'])
        if saved.get('heightEdit')==record:
            a,b=dimensions(saved),dimensions(spec)
            require(all(a[k]==b[k] for k in a.keys() & b.keys()),'階高変更の確認から新しい寸法変更を作成してください')
            return
    require(c.execute('select head from project where id=?',(pid,)).fetchone()[0]==record['sourceRevision'],'元版が更新されています。最新版から寸法変更してください')
    require(record['pid']==pid,'別案件の寸法変更を適用できません')
    row=c.execute('select spec,result from revision where pid=? and n=?',(pid,record['sourceRevision'])).fetchone()
    require(row is not None,'同じ案件の元版がありません')
    source,base=json.loads(row['spec']),json.loads(row['result'])
    require(base['resultId']==record['sourceResult'],'元版の結果が一致しません')
    out=preview(c,source,base,record['request'],pid,record['sourceRevision'])
    require(out['canApply'],'基準案への変更と確認事項を確認してください')
    require(geometry_input(out['spec'])==geometry_input(spec),'寸法変更プレビューと条件が異なります。まず適用結果を保存してください')
    require(not any(k in spec for k in DERIVED if k!='heightEdit'),'旧AI案を新寸法へ引き継げません')


def guard_save(c,pid,spec,head):
    if not head:return
    import json
    row=c.execute('select spec from revision where pid=? and n=?',(pid,head)).fetchone()
    if not row:return
    previous=json.loads(row['spec']);a,b=dimensions(previous),dimensions(spec)
    if not any(a[k]!=b[k] for k in a.keys() & b.keys()):return
    # Explicitly reopening a real archive is safe; it is not an unvalidated new height edit.
    for saved in c.execute('select spec from revision where pid=?',(pid,)):
        if geometry_input(json.loads(saved['spec']))==geometry_input(spec):return
    require(spec.get('heightEdit') and spec.get('heightEdit')!=previous.get('heightEdit'), '構件の高さ基準を確認するため「階高変更を確認」から変更してください')
    verify(c,pid,spec)

def preview(c,source,base,request,pid,n):
    reference = None
    if isinstance(request,dict) and 'rectangle' in request:
        plan = request['rectangle']
        require(isinstance(plan,dict), '矩形の変更条件が不正です')
        reference = rectangle.reference_spec(c,pid,plan.get('referenceRevision'),n)
    return prepare(source,base,request,pid,n,reference)
