"""Bounded joint module choice and physical edge continuity checks."""
from fractions import Fraction
from .module_integrity import geometry
from .layout import RULE

VERSION='module-rhythm-1'
DEFAULT=dict(version=1,maxHorizontalModules=2)


def policy(spec):
    value=spec.get('patternPolicy',DEFAULT)
    if not isinstance(value,dict) or set(value)!=set(DEFAULT) or value['version']!=1 or type(value['maxHorizontalModules']) is not int or not 2<=value['maxHorizontalModules']<=8:
        raise ValueError('横ラインの連続は2〜8モジュールで指定してください')
    return dict(value)


def intervals(poly,y):
    xs=[]
    for a,b in zip(poly,poly[1:]+poly[:1]):
        if (a[1]<=y<b[1]) or (b[1]<=y<a[1]):xs.append(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]))
    xs.sort()
    return list(zip(xs[::2],xs[1::2]))


def merge(items):
    out=[]
    for lo,hi in sorted(items):
        if hi-lo<1e-7:continue
        if out and lo<=out[-1][1]+1e-5:out[-1]=(out[-1][0],max(out[-1][1],hi))
        else:out.append((lo,hi))
    return out


def intersect(a,b):
    return merge((max(x,u),min(y,v)) for x,y in a for u,v in b if min(y,v)-max(x,u)>1e-7)


def contacts(cell,pieces):
    offsets={p['face']:p['offset'] for p in cell['parts']}
    polys=[]
    for q in pieces:
        if q['face'] not in offsets or q['hidden'] or q['finish'] not in ('Slate Navy','White'):continue
        a,b,_=map(int,q['panel'].rsplit('/',1)[1].split('.'))
        if (a-1,b-1)!=(cell['row'],cell['col']):continue
        polys.append([[x+offsets[q['face']],y] for x,y in q['poly']])
    ys=sorted({y for poly in polys for x,y in poly})
    left=[];right=[];full=[]
    # Event slabs avoid treating windows or real holes as continuous coloured bands.
    for lo,hi in zip(ys,ys[1:]):
        spans=merge(v for poly in polys for v in intervals(poly,(lo+hi)/2))
        l=cell['x'];r=l+cell['width']
        if any(a<=l+1e-5 and b>l for a,b in spans):left.append((lo,hi))
        if any(b>=r-1e-5 and a<r for a,b in spans):right.append((lo,hi))
        if any(a<=l+1e-5 and b>=r-1e-5 for a,b in spans):full.append((lo,hi))
    return dict(left=merge(left),right=merge(right),full=merge(full),visible=bool(polys))


def problems(cells,selected,signatures,limit=2):
    issues=[];lookup={(c['group'],c['row'],c['col']):c for c in cells}
    rows={}
    for c in cells:rows.setdefault((c['group'],c['row']),[]).append(c)
    for row in rows.values():
        row.sort(key=lambda c:c['x'])
        for i,c in enumerate(row):
            if c['id'] not in selected:continue
            n=selected[c['id']]
            if c['type'] in ('A','B'):
                if i and row[i-1]['id'] in selected:
                    prev=row[i-1];pn=selected[prev['id']]
                    if n>0 and pn==n and signatures[c['id'],n]['visible'] and signatures[prev['id'],pn]['visible']:
                        issues.append(dict(kind='sameHorizontal',modules=[prev['id'],c['id']],message='横隣の非零番手が同じです'))
                if i>=limit:
                    chain=row[i-limit:i+1]
                    if all(v['id'] in selected for v in chain):
                        band=signatures[chain[0]['id'],selected[chain[0]['id']]]['right']
                        for v in chain[1:-1]:band=intersect(band,signatures[v['id'],selected[v['id']]]['full'])
                        band=intersect(band,signatures[c['id'],n]['left'])
                        if band:issues.append(dict(kind='longLine',modules=[v['id'] for v in chain],message=f'横ラインが{limit}モジュールを超えます'))
            else:
                above=lookup.get((c['group'],c['row']-1,c['col']))
                if above and above['id'] in selected and n>=2 and n==selected[above['id']]:
                    if signatures[c['id'],n]['visible'] and signatures[above['id'],n]['visible']:
                        issues.append(dict(kind='sameLayer',modules=[above['id'],c['id']],message='上下階層のアクセント番手が同じです'))
                if i>=5:
                    chain=row[i-5:i+1]
                    if all(v['id'] in selected for v in chain):
                        ns=[selected[v['id']] for v in chain]
                        if ns[0]!=ns[1] and min(ns)>=2 and ns==ns[:2]*3:
                            issues.append(dict(kind='checker',modules=[v['id'] for v in chain],message='千鳥状の反復が続いています'))
    return issues


def diagnose(spec,result,face=None):
    _,cells=geometry(spec,result)
    if face is not None:cells=[c for c in cells if any(p['face']==face for p in c['parts'])]
    ns={c['id']:c['level'] for c in cells}
    sig={(c['id'],c['level']):contacts(c,result['pieces']) for c in cells}
    issues=problems(cells,ns,sig,policy(spec)['maxHorizontalModules'])
    return dict(version=VERSION,policy=policy(spec),scope=face,status='passed' if not issues else 'review',issues=issues,
                note='配置の計算チェックです。余白の尺度・上強下弱・遠景の意匠は別途確認してください')


def select(spec,group,rows,cols,options,samples,limit,den,minimum=0,beam_width=96,preferred_area=0):
    """Search actual module contacts, deterministic and bounded; never claim optimality."""
    fid=group[0]['id'];cells=[];top=0
    for r,h in enumerate(rows):
        for c,(x,w) in enumerate(cols):
            parts=[];offset=0
            for f in group:
                W=sum(f['spans'])
                if min(x+w,offset+W)>max(x,offset):parts.append(dict(face=f['id'],offset=offset))
                offset+=W
            cells.append(dict(id=fid+':'+str(r+1)+'.'+str(c+1),group=fid,row=r,col=c,x=x,y=top,width=w,height=h,
                              type='A' if spec['mode']=='H' and spec['pitch']<=750 else 'B' if spec['mode']=='H' else 'C',parts=parts,index=r*len(cols)+c))
        top+=h
    ordered=sorted(cells,key=lambda c:(c['row'],c['x']))
    sig={(c['id'],n):contacts(c,samples[n]['pieces']) for c in cells for _,n,_ in options[c['index']]}
    cap=None if limit is None else Fraction(str(limit))*den/100
    minima=[min(v[2] for v in options[c['index']]) for c in ordered]
    maxima=[max(v[2] for v in options[c['index']]) for c in ordered]
    remaining_min=sum(minima);remaining_max=sum(maxima)
    beam=[(0,Fraction(),{})];visited=[];bound=policy(spec)['maxHorizontalModules']
    for index,c in enumerate(ordered):
        visited.append(c);remaining_min-=minima[index];remaining_max-=maxima[index]
        expanded=[]
        for cost,used,ns in beam:
            for price,n,ar in sorted(options[c['index']]):
                total=used+ar
                if cap is not None and total+remaining_min>cap:continue
                if total+remaining_max<minimum:continue
                next_ns=dict(ns);next_ns[c['id']]=n
                if problems(visited,next_ns,sig,bound):continue
                expanded.append((cost+price,total,next_ns))
        expanded.sort(key=lambda v:(v[0],abs(v[1]-preferred_area),tuple(v[2].values())))
        # Keep both good fits and area extremes; otherwise a late cap can erase all paths.
        if len(expanded)>beam_width:
            main=expanded[:beam_width*3//4]
            edge=sorted(expanded,key=lambda v:(v[1],v[0]))
            main+=edge[:beam_width//8]+edge[-beam_width//8:]
            unique={tuple(v[2].values()):v for v in main};beam=list(unique.values())
        else:beam=expanded
        if not beam:return None,'incomplete'
    valid=[v for v in beam if v[1]>=minimum and (cap is None or v[1]<=cap)]
    if not valid:return None,'incomplete'
    best=min(valid,key=lambda v:(v[0],abs(v[1]-preferred_area),tuple(v[2].values())))
    return [best[2][c['id']] for c in cells],'budgetFeasible'
