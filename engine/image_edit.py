"""Encode the aligned design frame for photographic rendering."""
import base64
import secrets
import struct


def png(body, field):
    value = body.get(field, '')
    if not isinstance(value, str) or not value.startswith('data:image/png;base64,'):
        raise ValueError(field + ' のPNG画像が必要です')
    raw = base64.b64decode(value.split(',', 1)[1], validate=True)
    if raw[:16] != bytes.fromhex('89504e470d0a1a0a0000000d49484452') or len(raw) < 33:
        raise ValueError('PNGヘッダーが不正です')
    return raw, struct.unpack('>II', raw[16:24])


PRESETS = {
    'sunny': 'Clear skies and natural daylight consistent with the reference.',
    'greenery': 'Refine planting around the site edges without obscuring access or signage.',
    'truck': 'Place a realistically scaled logistics truck only in an existing accessible loading area.',
}


def scene_prompt(stock, settings, environment, accent_color=None, silver_color='#E0E1E5'):
    from .layout import COLORS
    accent = 'White' if stock == 'cs' else 'Slate Navy'
    if not isinstance(settings, dict):
        raise ValueError('撮影演出の設定を確認してください')
    tags = settings.get('presets', [])
    note = settings.get('note', '')
    if not isinstance(tags, list) or len(tags)>len(PRESETS) or any(t not in PRESETS for t in tags):
        raise ValueError('撮影演出のタグを確認してください')
    if not isinstance(note,str) or len(note)>200:
        raise ValueError('補足は200文字以内で入力してください')
    return (
        'You are an architectural visualization photography engine for Marq Logistics (Nippon GLP). '
        'The sole visual reference and approved design is the manually aligned site composite. '
        'Keep 100% of its camera angle, roll, horizon, vanishing points, perspective, full framing and aspect ratio. '
        'Maintain building width, height and scale relative to the site. Keep roof corners, facade corners and '
        'ground contacts at their reference proportional image coordinates. Scale uniformly if resolution changes. '
        'Do not crop, zoom, recenter, stretch or change the viewpoint. '
        'Preserve the silhouette, massing, roofline, facade planes, openings, bays, entrances, canopies, ramps '
        'and road alignment. Do not invent hidden structures or details. '
        'Keep every visible panel joint (目地): its position, direction, apparent width, spacing, continuity and '
        'termination at openings and corners. Do not add, omit, move, regularize or exaggerate seams. '
        f'Keep the exact panel dimensions, orientation and layout of Silver ({silver_color}) and '
        f'{"project accent" if accent_color else accent} ({accent_color or COLORS[accent]}) panels. Preserve the metal cladding, base colors, finish and gloss. '
        'Render restrained highlights and soft environmental reflections following each facade plane; keep joints '
        'legible without a mirror finish or a new surface pattern. '
        'Use Electric Blue (sRGB 7, 68, 247; #0744F7) as the base artwork color of the Marq logo. '
        'Convey a vivid, energetic presence through faithful color and clear contrast. Preserve the lettering, '
        'shape, placement, size, orientation, existing frame, white backing and negative space. '
        'Do not add glow, halos, outlines, signs or duplicate logos. Preserve the Electric Blue ramp stripe. '
        'Match site sunlight and contact shadows. Apply scene directions only to daylight, weather, planting, '
        'vehicles and surroundings. Keep entrances, loading access and logos visible. The approved camera, '
        'structure, materials and brand requirements take precedence over conflicting scene directions. '
        'Return one commercial architectural photograph with crisp detail, natural optics and no watermark. '
        + 'Lighting: '+{'day':'daylight','dusk':'dusk','night':'night'}.get(environment,'match the reference')+'. '
        + ' '.join(PRESETS[t] for t in tags)+' Architect scene note: '+note
    )


def edit_request(model, body):
    boundary = secrets.token_hex(18)
    parts = []

    def append(name, value, filename=None):
        header = f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"'
        if filename:
            header += f'; filename="{filename}"\r\nContent-Type: image/png'
        parts.extend([(header+'\r\n\r\n').encode(), value, b'\r\n'])

    append('model', model.encode())
    prompt = body['prompt'] if 'prompt' in body else scene_prompt('dry',{},body.get('environment'))
    append('prompt', prompt.encode())
    raw, (width, height) = png(body, 'composite')
    if not (0 < width <= 1536 and 0 < height <= 1536):
        raise ValueError('合成図の寸法を確認してください')
    size = b'auto'
    for w, h in ((1536, 1024), (1024, 1536), (1024, 1024)):
        if width * h == height * w:
            size = f'{w}x{h}'.encode()
            break
    append('size', size)
    append('image', raw, 'composite.png')
    parts.append(f'--{boundary}--\r\n'.encode())
    return b''.join(parts), 'multipart/form-data; boundary='+boundary
