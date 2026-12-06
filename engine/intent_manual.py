"""Immutable saved source + sparse whole-module replacements. No external AI calls."""
from copy import deepcopy
from . import module_integrity as integrity
from . import pattern_adjacency as adjacency
from .layout import calculate_groups, finish_solution, digest, RULE
from .policy import normalize
from .intent import geometry_input


def record(source_revision,base):
    return dict(version=1,sourceRevision=source_revision,sourceResult=base['resultId'],edits={},releaseModules=[],allowIndependent=False)


def validate_record(value):
    integrity.require(isinstance(value,dict) and set(value)=={'version','sourceRevision','sourceResult','edits','releaseModules','allowIndependent'},'モジュール調整記録が不正です')
    integrity.require(value['version']==1 and type(value['sourceRevision']) is int and value['sourceRevision']>0 and isinstance(value['sourceResult'],str),'元版が不正です')
    integrity.require(isinstance(value['edits'],dict) and len(value['edits'])<=2000 and isinstance(value['releaseModules'],list) and len(value['releaseModules'])<=2000 and all(isinstance(k,str) for k in value['releaseModules']) and type(value['allowIndependent']) is bool,'変更モジュールを確認してください')


def apply(source,base,spec):
    v=spec['moduleEdits'];validate_record(v)
    integrity.require(v['sourceResult']==base['resultId'],'元版の結果が一致しません')
    matrices,cells=integrity.geometry(source,base);byid={c['id']:c for c in cells}
    integrity.require(all(k in byid for k in [*v['edits'],*v['releaseModules']]),'この版に存在しないモジュールです')
    integrity.require(set(v['releaseModules'])<=set(v['edits']),'固定解除は選択モジュールの標準化と同時に行ってください')
    expected=deepcopy(source)
    release=set(v['releaseModules'])
    def cell_id(panel):
        fid,tail=panel.rsplit('/',1);a,b,_=map(int,tail.split('.'))
        return next((c['id'] for c in cells if c['row']==a-1 and c['col']==b-1 and any(t['face']==fid for t in c['parts'])),None)
    released=[k for k in source.get('locks',{}) if cell_id(k) in release]
    expected['locks']={k:x for k,x in source.get('locks',{}).items() if k not in released}
    # Empty/absent locks are semantically identical, but old hashes are left intact.
    actual=deepcopy(spec);actual['locks']=actual.get('locks',{})
    integrity.require(geometry_input(expected)==geometry_input(actual),'板割・構件・固定条件が元版と異なります。元版を開いてください')
    integrity.inputs(spec)
    changed=set()
    for key,n in v['edits'].items():
        c=byid[key]
        integrity.require(type(n) is int and 0<=n<len(RULE['bits'][c['type']]),'この系列にないモジュール番号です')
        matrices[c['group']][c['row']][c['col']]=n
        if n!=c['level'] or key in release:changed.add(key)
    independent=bool(source.get('intentFacts')) or any(source.get(k) for k in ('intentDesignV3','intentDesignV2','moduleEdits','forkedIntentResult','intentDraft')) or source['mode']=='wave'
    integrity.require(not changed or independent or v['allowIndependent'],'P.20公式配列の変更です。「独立提案として調整」を選択してください。元版は保持されます')
    p=normalize(spec);p['locks']={}
    result=finish_solution(p,deepcopy(calculate_groups(p,base['seed'],matrices)))
    result['intentSelections']=matrices
    old={q['id']:q for q in base['pieces']}
    integrity.require(len(old)==len(result['pieces']),'裁片数が変わっています')
    changed_panels=set()
    for q in result['pieces']:
        original=old.get(q['id'])
        integrity.require(original is not None and all(q[k]==original[k] for k in ('poly','panel','area','hidden','face')),'モジュール調整で板割が変わっています')
        mid=cell_id(q['panel'])
        if mid not in changed:
            integrity.require(q['finish']==original['finish'] and q['level']==original['level'],'未選択モジュールに非標準仕上があります。該当モジュールも標準化してください：'+str(mid))
        if q['panel'] in spec.get('locks',{}):
            integrity.require(q['finish']==spec['locks'][q['panel']],'固定条件を満たす標準モジュールがありません：'+str(mid))
        if q['finish']!=original['finish']:changed_panels.add(q['panel'])
        q['trace']=[t for t in q['trace'] if t not in ('P20','V31-33')]+['module.edit.v1']
    integrity.require(not result['issues'],' ／ '.join(result['issues']))
    result['moduleIntegrity']=integrity.check(spec,result)
    after=adjacency.diagnose(spec,result);before=adjacency.diagnose(spec,base)
    # Historic rhythm issues may be repaired incrementally; no new violation is accepted.
    previous={(i['kind'],tuple(i['modules'])) for i in before['issues']}
    new=[i for i in after['issues'] if (i['kind'],tuple(i['modules'])) not in previous]
    integrity.require(not new,' ／ '.join(i['message']+'：'+','.join(i['modules']) for i in new[:3]))
    facts=deepcopy(base.get('intentFacts',{}));facts.update(visualStatus='stale',changedPanels=sorted(changed_panels),
        manualModules=sorted(changed),manualSource=base['resultId'],officialSequence='difference' if changed else facts.get('officialSequence','same'))
    facts.pop('visual',None)
    fid=facts.get('faceId')
    if fid:
        from .intent import measures,face_for
        a,den=measures(spec,face_for(spec,fid),result['pieces'])
        before,_=measures(source,face_for(source,fid),base['pieces'])
        facts.update(baseRevision=v['sourceRevision'],baseResultId=base['resultId'],baseAccentMM2=before)
        facts.update(accentMM2=a,denominatorMM2=den,profile=[],regions=[],selectedLevels=matrices.get(next((c['group'] for c in cells if any(t['face']==fid for t in c['parts'])),'')))
    facts['factId']=digest([base['resultId'],v,sorted(changed_panels)])[:24]
    if base.get('intentFacts'):result['intentFacts']=facts
    result.update(patternCheck=after,moduleEdit=dict(sourceRevision=v['sourceRevision'],sourceResult=base['resultId'],changedModules=sorted(changed),changedPanels=len(changed_panels)))
    result['meaning']='P.18標準図块によるモジュール調整。'+str(len(changed))+'モジュール変更／P.20配列との差分は元版と比較してください。'
    result['resultId']=digest([result['resultId'],v,after,integrity.VERSION])[:24]
    return result,released


def prepare(source,base,spec,value):
    next_spec=deepcopy(spec);next_spec['moduleEdits']=deepcopy(value)
    next_spec['locks']=deepcopy(source.get('locks',{}))
    matrices,cells=integrity.geometry(source,base)
    selected=set(value['releaseModules'])
    for c in cells:
        if c['id'] not in selected:continue
        for q in base['pieces']:
            a,b,_=map(int,q['panel'].rsplit('/',1)[1].split('.'))
            if (a-1,b-1)==(c['row'],c['col']) and any(p['face']==q['face'] for p in c['parts']):next_spec.setdefault('locks',{}).pop(q['panel'],None)
    next_spec.pop('designConcept',None);next_spec.pop('aiNarrative',None)
    result,_=apply(source,base,next_spec)
    return next_spec,result
