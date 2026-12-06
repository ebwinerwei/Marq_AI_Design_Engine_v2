"""Independent post-solve checks. No implicit GLP colour percentage."""
from fractions import Fraction
from .intent import require, face_for, measures


def verify(spec, base, result, fid):
    require(result['status']=='feasible' and not result['issues'],'工程条件に未達があります')
    original={q['id']:q for q in base['pieces']}
    require(len(original)==len(result['pieces']),'裁片数が変わりました')
    finishes={}
    for q in result['pieces']:
        old=original.get(q['id'])
        require(old is not None and all(q[k]==old[k] for k in ('poly','panel','area','hidden')),'原板・裁片の形状が変わりました')
        if q['face']!=fid or q['panel'] in spec.get('locks',{}):
            require(q['finish']==old['finish'],'対象外または固定板が変わりました')
        # Existing forced finishes can legitimately differ; do not invent a new rule.
        if q['panel'] in finishes and finishes[q['panel']]!=q['finish']:
            prior={v['finish'] for v in base['pieces'] if v['panel']==q['panel']}
            require(len(prior)>1,'同一原板の窓上下で色が分かれています')
        finishes[q['panel']]=q['finish']
    require(result['labels']==base['labels'] and result['trims']==base['trims'],'構件が変わりました')
    f=face_for(spec,fid);a,den=measures(spec,f,result['pieces']);limit=f.get('limit',spec.get('limit'))
    require(limit is None or Fraction(str(a))*100<=Fraction(str(limit))*Fraction(str(den)),'案件の面積上限を超えています')
    from .module_integrity import check
    check(spec,result)
    return dict(status='passed',limitPercent=limit,scope=fid,denominator=f.get('denominator','net'),source='既存案件の設定' if limit is not None else '案件未指定')
