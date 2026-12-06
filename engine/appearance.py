"""Presentation geometry in facade millimetres (windows) and world metres (roof)."""
import math
import re

from .geometry import area, bounds, classify, edges, inside, polygon, rect, side


def accent_hex(spec):
    value = spec.get('accentHex')
    if value is not None and (not isinstance(value, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', value)):
        raise ValueError('アクセント色は6桁のHEXで指定してください')
    return value.upper() if value else None


def silver_hex(spec):
    value = spec.get('silverHex', '#E0E1E5')
    if not isinstance(value, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', value):
        raise ValueError('ベース板の色は6桁のHEXで指定してください')
    return value.upper()


def ribbon(face, shape):
    x, y, right, bottom = bounds(shape)
    width, height = right-x, bottom-y
    jamb = min(65, height/8, width/8)
    pane_width = max(1200, min(2400, height*1.2))
    count = max(1, min(128, round(width/pane_width)))
    frame, glass = [], []
    outline = face.get('outline')
    rectangular = len(shape) == 4 and set(map(tuple, shape)) == set(map(tuple, rect(x,y,width,height)))

    def tile(dest, a, b, w, h):
        cell = rect(a,b,w,h)
        pieces = [cell] if rectangular else [p for p,hit in classify(cell,shape) if hit]
        for piece in pieces:
            if outline:
                dest.extend(p for p,hit in classify(piece,outline) if hit)
            else:
                dest.append(piece)

    tile(frame,x,y,width,jamb)
    tile(frame,x,bottom-jamb,width,jamb)
    top, clear = y+jamb, height-2*jamb
    tile(frame,x,top,jamb,clear)
    tile(frame,right-jamb,top,jamb,clear)
    step = (width-2*jamb)/count
    mullion = min(jamb*.65, step/4)
    left = x+jamb
    for i in range(1,count+1):
        stop = right-jamb if i == count else x+jamb+i*step-mullion/2
        tile(glass,left,top,stop-left,clear)
        if i < count:
            tile(frame,stop,top,mullion,clear)
        left = stop+mullion
    return dict(face=face['id'], frame=frame, glass=glass, bounds=[x,y,right,bottom])


def wall_loop(spec, result):
    # Join measured wall endpoints in plan, including drawings with reversed or unordered faces.
    if len(spec['faces'])<3:
        return None
    heights = {f['face']:f['height'] for f in result['faces']}
    walls = []
    for f in spec['faces']:
        origin, angle = f.get('origin',[0,0,0]), f.get('azimuth',0)
        if (not isinstance(origin,(tuple,list)) or len(origin)!=3 or
                not all(isinstance(v,(float,int)) and math.isfinite(v) for v in [*origin,angle])):
            return None
        x,y,z = origin
        a = math.radians(angle)
        w = sum(f['spans'])
        walls.append(((x,z),(x+w*math.cos(a),z+w*math.sin(a)),y+heights[f['id']],y))
    start, end, _, _ = walls[0]
    ring, remaining = [start], walls[1:]
    while remaining:
        matches = [(i,rev) for i,(a,b,_,_) in enumerate(remaining)
                   for rev,pt in enumerate((a,b)) if math.dist(pt,end)<=25]
        if len(matches)!=1:
            return None
        i,rev = matches[0]
        a,b,_,_ = remaining.pop(i)
        ring.append(b if rev else a)
        end = a if rev else b
    if math.dist(end,start)>25:
        return None
    return walls, ring


def floor(spec, result):
    """Presentation-only 150 mm concrete slab, below the common wall base."""
    loop = wall_loop(spec,result)
    if not loop:
        return None
    walls, ring = loop
    bases = [wall[3] for wall in walls]
    # Do not invent a stepped foundation for walls on different levels.
    if max(bases)-min(bases)>.01:
        return None
    footprint = [[round(x/1000,6),round(z/1000,6)] for x,z in ring]
    try:
        polygon(footprint)
        x,z,X,Z = bounds(footprint)
        cells = [p for p,hit in classify(rect(x,z,X-x,Z-z),footprint) if hit]
    except ValueError:
        return None
    if not cells:
        return None
    if sum(a[0]*b[1]-a[1]*b[0] for a,b in edges(footprint))<0:
        footprint.reverse()
    top, bottom = bases[0]/1000, bases[0]/1000-.15
    world = lambda poly,y: [[x,y,z] for x,z in poly]
    return dict(top=[world(p[::-1],top) for p in cells],
                bottom=[world(p,bottom) for p in cells],
                sides=[world([a,b],top)+world([b,a],bottom) for a,b in edges(footprint)])


def roof(spec, result):
    for f in spec['faces']:
        if f.get('outline'):
            # An irregular upper profile requires an explicit roof design.
            if not any(abs(b[1])+abs(c[1]) < .01 and abs(abs(b[0]-c[0])-sum(f['spans']))<.01 for b,c in edges(f['outline'])):
                return None
    loop = wall_loop(spec,result)
    if not loop:
        return None
    walls, ring = loop
    start = ring[0]
    heights = {f['face']:f['height'] for f in result['faces']}
    top = min(w[2] for w in walls)
    if top <= max(w[3] for w in walls):
        return None
    # Work in axes parallel to the first wall so rotated plans retain the same PV layout.
    angle = math.atan2(walls[0][1][1]-start[1],walls[0][1][0]-start[0])
    c,s = math.cos(angle),math.sin(angle)
    footprint = [[round(((x-start[0])*c+(z-start[1])*s)/1000,6),
                  round((-(x-start[0])*s+(z-start[1])*c)/1000,6)] for x,z in ring]
    try:
        polygon(footprint)
        x,y,X,Y = bounds(footprint)
        deck = [p for p,hit in classify(rect(x,y,X-x,Y-y),footprint) if hit]
    except ValueError:
        return None
    if not deck:
        return None

    def world(poly, elevation):
        return [[round(start[0]/1000+u*c-v*s,6),elevation,round(start[1]/1000+u*s+v*c,6)] for u,v in poly]

    # At normal scales each tile is a PV module. On large sites show groups at the same coverage.
    width,depth = X-x,Y-y
    setback = min(1.5, min(width,depth)*.08)
    grouping = max(1,math.ceil(math.sqrt(width*depth/(2.2*1.15*1200))))
    dx,dy = 2.2*grouping,1.15*grouping
    nx,ny = int((width-2*setback)/dx),int((depth-2*setback)/dy)
    panels = []
    rectangular = abs(area(footprint)-width*depth)<1e-5
    for row in range(ny if nx else 0):
        for col in range(nx):
            u,v = (X+x-nx*dx)/2+col*dx,(Y+y-ny*dy)/2+row*dy
            cell = rect(u+.025,v+.025,dx-.05,dy-.05)
            if not rectangular:
                padded = rect(u-setback,v-setback,dx+2*setback,dy+2*setback)
                if not all(inside(pt,footprint) for pt in padded):
                    continue
                if any(inside(pt,padded) for pt in footprint) or any(
                    side(a,b,p)*side(a,b,q)<0 and side(p,q,a)*side(p,q,b)<0
                    for a,b in edges(footprint) for p,q in edges(padded)):
                    continue
            panels.append(world(cell,top/1000+.025))
    # Convex cells from the X/Z drawing run clockwise when seen from above.
    coping = []
    for f, (a,b,wall_top,_) in zip(spec['faces'],walls):
        if abs(wall_top-top)>.01:
            continue
        # The edge flashing runs down the top 60 mm of the wall, within its design height.
        depth=min(60,heights[f['id']])
        coping.append(dict(face=f['id'],poly=rect(0,0,sum(f['spans']),depth)))
    return dict(deck=[world(poly[::-1],top/1000) for poly in deck],solar=panels,coping=coping)


def appearance(spec, result):
    return dict(roof=roof(spec,result), floor=floor(spec,result), windows=[ribbon(f,feature['poly'])
                for f in spec['faces'] for feature in f.get('features',[]) if feature['kind']=='band'])
