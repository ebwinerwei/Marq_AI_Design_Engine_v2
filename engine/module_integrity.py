"""Standard module identity and verification, independent of arbitrary finish overrides.

Archived results are never rewritten. Callers opt in at new-design boundaries.
"""
from copy import deepcopy
import math
from .layout import RULE, columns, levels, calculate_groups, digest
from .policy import normalize
from .geometry import rect

VERSION = 'p18-integrity-1'


def require(ok, message):
    if not ok:
        raise ValueError(message)


def inputs(spec):
    require(spec.get('rules', 'p18-baseline') == 'p18-baseline',
            'P.18標準図块を選択してください。C4・C6比較用は規則比較画面で確認できます')
    require(not spec.get('mirrorBits'), '図块内部の鏡像は標準未確認です。元版を保持して鏡像条件を確認してください')
    for f in spec['faces']:
        require(not any(v['kind'] == 'silver' for v in f.get('features', [])),
                f['id']+'：任意の銀色被覆を標準図块として扱えません。元版を保持して構件条件を確認してください')


def geometry(spec, result):
    """Return all logical modules, including clipped/hidden cells, in stored scan order."""
    p = normalize(spec)
    groups = {}
    for f in p['faces']:
        groups.setdefault(f.get('group', f['id']), []).append(f)
    matrices, cells = {}, []
    t = 'A' if p['mode'] == 'H' and p['pitch'] <= 750 else 'B' if p['mode'] == 'H' else 'C'
    for faces in groups.values():
        gid = faces[0]['id']
        floors = faces[0].get('floors', p['floors'])
        H = sum(floors)+faces[0].get('parapet', 0)
        require(all(f.get('floors', p['floors']) == floors and f.get('parapet',0)==faces[0].get('parapet',0) for f in faces),
                '連続面の階高が異なります。共通モジュール網を確認してください')
        cols = columns(faces, p['pitch'], t)
        W = sum(sum(f['spans']) for f in faces)
        reverse = p.get('scan') == 'right' or (p.get('scan','auto') == 'auto' and len(faces)==1 and any(
            v['kind']=='logo' and v.get('corner')=='right' for v in faces[0].get('features',[])))
        if reverse:
            cols = [(W-x-w,w) for x,w in cols] if t=='C' else list(reversed(cols))
        rows = list(reversed(floors)); rows[0] += faces[0].get('parapet',0)
        if t!='C':
            height=p['pitch']*len(RULE['bits'][t][0]);rows=[height]*math.ceil(H/height)
        matrix = deepcopy(result.get('intentSelections',{}).get(gid))
        if matrix is None:
            matrix=levels(p,faces,len(rows),cols,p.get('wave','234565432'),result['seed'])
        require(len(matrix)==len(rows) and all(len(row)==len(cols) for row in matrix),'保存モジュール網が一致しません')
        observed={}
        face_ids={f['id'] for f in faces}
        for q in result['pieces']:
            if q['face'] not in face_ids:continue
            a,b,_=map(int,q['panel'].rsplit('/',1)[1].split('.'));key=(a-1,b-1)
            require(0<=a-1<len(rows) and 0<=b-1<len(cols),'保存モジュール位置が不正です')
            require(key not in observed or observed[key]==q['level'],'同一モジュールの番手が一致しません')
            if gid in result.get('intentSelections',{}):
                require(matrix[a-1][b-1]==q['level'],'保存矩陣と番手が一致しません')
            observed[key]=q['level'];matrix[a-1][b-1]=q['level']
        y=0
        for a,h in enumerate(rows):
            for b,(x,w) in enumerate(cols):
                n=matrix[a][b]
                require(type(n) is int and 0<=n<len(RULE['bits'][t]),'標準モジュールの番号が不正です')
                parts=[];offset=0
                for f in faces:
                    width=sum(f['spans']);left=max(x,offset);right=min(x+w,offset+width)
                    if right>left:
                        parts.append(dict(face=f['id'],poly=rect(left-offset,y,right-left,min(h,H-y)),offset=offset))
                    offset+=width
                cells.append(dict(id=gid+':'+str(a+1)+'.'+str(b+1),group=gid,row=a,col=b,
                                  type=t,level=n,x=x,y=y,width=w,height=min(h,H-y),parts=parts))
            y+=h
        matrices[gid]=matrix
    return matrices,cells


def check(spec, result):
    inputs(spec)
    matrices,cells=geometry(spec,result)
    p=normalize(spec);p['locks']={}
    # Reuse only geometry/approved feature operations; NEVER replay arbitrary locks.
    expected=calculate_groups(p,result['seed'],matrices)
    actual={q['id']:q for q in result['pieces']}
    require(len(actual)==len(expected['pieces']),'標準図块と裁片数が一致しません')
    mismatches=[]
    for q in expected['pieces']:
        a=actual.get(q['id'])
        require(a is not None and all(a[k]==q[k] for k in ('poly','panel','area','hidden','level','face')),
                '標準図块の形状・位置・番手が一致しません')
        if a['finish']!=q['finish']:mismatches.append(q['panel'])
    require(not mismatches,'標準図块と固定仕上が両立しません：'+', '.join(dict.fromkeys(mismatches))[:350]+'。モジュール調整で標準番手を選んでください')
    for c in cells:
        if spec.get('tenantTop') and c['row']==0:
            require(c['level']==0,'上段銀色帯の有効番手は0です。標準モジュールへ戻してください')
    require(expected['labels']==result['labels'] and expected['trims']==result['trims'],'構件が基準と一致しません')
    return dict(status='passed',version=VERSION,libraryHash=digest(RULE['bits']),modules=len(cells))

