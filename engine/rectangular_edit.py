"""Measured rectangle axes for a revision-bound, whole-building dimension change."""
import json
import math
from .geometry import rect
from .module_integrity import require


def supported(spec):
    faces = spec['faces']
    require(len(faces) == 4 and not spec.get('model'), '実測モデルまたは4面以外は個別に校正してください')
    for f in faces:
        width = sum(f['spans'])
        height = sum(f.get('floors', spec['floors'])) + f.get('parapet', 0)
        require(not (f.get('surfaceTriangles') or f.get('mesh')) and
                (not f.get('outline') or f['outline'] == rect(0, 0, width, height)),
                f['id'] + '：実測面・非矩形輪郭は個別に校正してください')


def point(face, end=False):
    x, y, z = face.get('origin', [0, 0, 0])
    angle = math.radians(face.get('azimuth', 0))
    distance = sum(face['spans']) if end else 0
    return [x + distance * math.cos(angle), y, z + distance * math.sin(angle)]


def axes(spec):
    supported(spec)
    faces = spec['faces']
    origin = point(faces[0])
    angle = math.radians(faces[0].get('azimuth', 0))
    u = [math.cos(angle), math.sin(angle)]
    v = [-u[1], u[0]]

    def project(p):
        x, y, z = [a-b for a, b in zip(p, origin)]
        require(abs(y) <= .01, '壁脚に段差があります。基準面を確認してください')
        return [x*u[0]+z*u[1], x*v[0]+z*v[1]]

    points = [[project(point(f)), project(point(f, True))] for f in faces]
    depth = max((p[1] for edge in points for p in edge), key=abs)
    extents = [sum(faces[0]['spans']), depth]
    require(min(map(abs, extents)) > .02, '有効な矩形の幅・奥行を確認してください')

    def corner(p):
        bits = [int(abs(x-span) < abs(x)) for x, span in zip(p, extents)]
        require(all(abs(x-bit*span) <= .01 for x, bit, span in zip(p, bits, extents)),
                '矩形が閉じていません。閉合していた保存版を基準に選択してください')
        return bits

    sides, keys, defaults = {}, set(), {}
    for f, edge in zip(faces, points):
        a, b = map(corner, edge)
        changed = [i for i in range(2) if a[i] != b[i]]
        require(len(changed) == 1, '矩形の辺と方位を確認してください')
        axis = changed[0]
        keys.add((axis, a[1-axis]))
        sides[f['id']] = (a, b, axis)
        spans = f['spans'] if a[axis] == 0 else f['spans'][::-1]
        if a[1-axis] == 0:
            defaults[axis] = spans
    require(len(keys) == 4, '矩形の辺が重複しています')
    if depth < 0:
        v = [-t for t in v]
    return origin, u, v, sides, defaults


def reference_spec(c, pid, n, head):
    require(type(n) is int and 0 < n <= head, '同じ建物の基準版を選んでください')
    row = c.execute('SELECT spec FROM revision WHERE pid=? AND n=?', (pid,n)).fetchone()
    require(row, '基準版がありません')
    return json.loads(row[0])


def compatible(source, reference):
    supported(source)
    frame = axes(reference)
    refs = {f['id']: f for f in reference['faces']}
    require(set(refs) == {f['id'] for f in source['faces']}, '基準版と面の対応が一致しません')
    for f in source['faces']:
        ref = refs[f['id']]
        turn = (f.get('azimuth',0)-ref.get('azimuth',0)+180)%360-180
        require(abs(turn) < 1e-7 and math.dist(point(f), point(ref)) <= .01,
                f['id']+'：基準点または方位が異なります。図面で校正してください')
    return frame


def describe(source, reference):
    origin, u, v, sides, defaults = compatible(source, reference)
    names = [next(k for k, (a,b,i) in sides.items() if i == axis and a[1-i] == 0) for axis in range(2)]
    return dict(origin=origin, names=names, x=defaults[0], z=defaults[1])


def place(source, target, reference, plan):
    require(isinstance(plan,dict) and set(plan)=={'referenceRevision','x','z'}, '矩形の変更条件が不正です')
    origin,u,v,sides,_ = compatible(source, reference)
    spans = [plan['x'],plan['z']]
    for values in spans:
        require(isinstance(values,list) and 0<len(values)<=2000 and all(
            type(n) in (int,float) and math.isfinite(n) and 0<n<=1e7 for n in values), '柱スパンを正のmm値で入力してください')
    width,depth = map(sum,spans)
    for f in target['faces']:
        a,b,i = sides[f['id']]
        f['origin'] = [origin[0]+width*a[0]*u[0]+depth*a[1]*v[0], origin[1],
                       origin[2]+width*a[0]*u[1]+depth*a[1]*v[1]]
        # JSON.stringify serializes integral coordinates as integers. Keep the
        # preview geometry hash stable across a browser save and backend replay.
        f['origin'] = [int(t) if t == int(t) else t for t in f['origin']]
        f['spans'] = list(spans[i] if a[i]==0 else reversed(spans[i]))
    target.pop('camera',None)
