#!/usr/bin/env python3
"""The Audit and Veto stand-ins on the 2050 bar (tools/skin-art/glyph-icons.json): lit symbols until their model renders are picked, and the sheet of every
command icon with no model of its own (docs/skins/2050/ui/command-icons.webp).

    python3 tools/skin-art/draw_glyph_icons.py draw [<faction>/<slug> ...]
    python3 tools/skin-art/draw_glyph_icons.py draw-cards [<faction>/<slug> ...]   (the trait cards' pictures, card-icons.json)
    python3 tools/skin-art/draw_glyph_icons.py sheet [--out <file.png|.webp>] [--inbar <cropped bar shots> ...]

Each stand-in is a symbol lit in its faction's own light (theme.css --fa-<faction>) on the studio backdrop of the build icons
(render_upgrade_icons.backdrop), with a soft bloom and a faint pool of that light on the floor. The symbols are drawn on the theme
glyphs' 24 x 24 grid (apps/game/src/ui/theme2050/glyphs.ts) and rasterised with cairosvg. `draw` writes
    docs/skins/2050/<faction>/icon512/<slug>.webp   (512 px)
    docs/skins/2050/<faction>/icon/<slug>.webp      (256 px, the bar's tile picture)
and `npx tsx scripts/make-2050-icon-index.ts` then lists each of the entry's `ids` in the icon index.
Every other command with no model (the powers and promotions, hacks, uplinks and firewalls, player upgrades and unit abilities) is a render of a unit
doing the action (render_ability_icons.py, ability-renders.json). Those replaced the hand-drawn SVG pictures here on 2026-11-15: solar.io liked the five
Kiln pilot renders ("I like this style ... You can do the rest of the icons in this style"), which ended the 2026-10-25 rule that no generated picture
goes into these. `draw_level` (the level tag) is shared with render_ability_icons.py.
"""
import argparse, io, json, os, sys
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import render_upgrade_icons as R   # noqa: E402  the backdrop and the upgrade tag

SPEC = os.path.join(HERE, 'glyph-icons.json')
CARD_SPEC = os.path.join(HERE, 'card-icons.json')
SKINS = R.SKINS
RES = 1024
INK = (236, 234, 228)   # theme.css --ed-ink


def load_spec():
    return json.load(open(SPEC))


def load_card_spec():
    """The trait cards' pictures (card-icons.json) drawn with the stand-ins' look: glyph-icons.json's `draw` and `colors`, the cards' own glyphs and icons."""
    base = load_spec()
    cards = json.load(open(CARD_SPEC))
    return {**base, 'glyphs': cards['glyphs'], 'icons': cards['icons']}


def hex_rgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)


def raster(svg_body, px):
    """Alpha (0..1) of an SVG fragment drawn in white on a px x px canvas."""
    import cairosvg
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{px}" height="{px}" viewBox="0 0 {px} {px}">{svg_body}</svg>'
    png = cairosvg.svg2png(bytestring=svg.encode(), output_width=px, output_height=px)
    return np.asarray(Image.open(io.BytesIO(png)).convert('RGBA'), float)[..., 3] / 255


def placed(item, glyphs):
    """An icon's glyph item: a glyph name, or {"g": name, "at": [dx, dy, s]} for that glyph moved by (dx, dy) and scaled by s about the grid's centre (12, 12),
    so one symbol (a mine, a rocket, a coin) serves at several places and sizes. Returns (glyph, extra svg transform, scale)."""
    if isinstance(item, str):
        return glyphs[item], '', 1.0
    dx, dy, s = (list(item.get('at', [])) + [0, 0, 1][len(item.get('at', [])):])[:3]
    return glyphs[item['g']], f' translate({12 + dx:.3f} {12 + dy:.3f}) scale({s:.4f}) translate(-12 -12)', float(s)


def glyph_names(entry):
    """The names of an icon's glyphs, moved or not."""
    return [n if isinstance(n, str) else n['g'] for n in entry['glyphs']]


def layers(entry, spec, px):
    """The symbol's masks at px: `line` (the strokes), `core` (their bright middle), `body` (filled parts at low strength), `ink` (the level numerals)."""
    d = spec['draw']; g = spec['glyphs']
    k = px * d['scale'] / 24
    tx, ty = px * d['center'][0] - 12 * k, px * d['center'][1] - 12 * k
    base = f'translate({tx:.3f} {ty:.3f}) scale({k:.5f})'

    # a moved glyph keeps the stroke weight of the rest (its width is divided by its own scale)
    def stroke(items, width):
        return ''.join(f'<path d="{s["d"]}" fill="none" stroke="#fff" stroke-width="{width / sc:.4f}" stroke-linecap="round" stroke-linejoin="round" transform="{base}{t}"/>'
                       for s, t, sc in items if s['d'])

    def fill(items):
        return ''.join(f'<path d="{s["fill"]}" fill="#fff" fill-rule="evenodd" transform="{base}{t}"/>' for s, t, sc in items if s['fill'])

    items = [placed(n, g) for n in entry['glyphs']]
    plain = [i for i in items if not i[0].get('ink')]
    ink = [i for i in items if i[0].get('ink')]
    w = d['stroke']
    line = raster(stroke(plain, w) + fill([i for i in plain if not i[0].get('body')]), px)
    core = raster(stroke(plain, w * d['core']) + fill([i for i in plain if not i[0].get('body')]), px)
    body = raster(fill([i for i in plain if i[0].get('body')]), px)
    numer = raster(stroke(ink, w * d.get('ink_stroke', 1.15)), px)
    # the body never covers what is drawn over it; the numerals cut a dark gap into the body so they hold at 54 px
    return {'line': line, 'core': core * (1 - numer), 'body': body, 'ink': numer}


def draw(entry, spec, faction, px=RES):
    """The picture at px (RGB)."""
    plan = R.load_plan()
    d = spec['draw']
    col = hex_rgb(spec['colors'][faction])
    hot = col + (255 - col) * d['core_mix']
    img = R.backdrop(px, plan['look'])
    m = layers(entry, spec, px)
    # a faint pool of the faction's light on the floor below the symbol
    pool = d['pool']
    y, x = np.mgrid[0:px, 0:px] / (px - 1)
    pr = ((x - 0.5) / (pool['width'] / 2)) ** 2 + ((y - pool['y']) / (pool['height'] / 2)) ** 2
    pool_a = np.exp(-3 * pr) * pool['alpha']
    img = img * (1 - pool_a[..., None]) + col * pool_a[..., None]

    def over(rgb, a):
        nonlocal img
        img = img * (1 - a[..., None]) + np.asarray(rgb, float) * a[..., None]

    shape = np.maximum(m['line'], m['ink'])
    bloom = np.asarray(Image.fromarray((shape * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(px * d['bloom']['radius'])), float) / 255
    img = img + col * (bloom * d['bloom']['alpha'])[..., None] * 0.6
    over(col, m['body'] * d['fill_alpha'])
    # the numerals sit in a dark well cut into the body, so they read against the lit fill
    well = np.asarray(Image.fromarray((m['ink'] * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(_odd(px * 0.035))), float) / 255
    over((14, 15, 18), well * m['body'] * 0.55)
    over(col, m['line'])
    over(hot, m['core'])
    # the level numerals in the theme's warm ink with a touch of the faction's light: the brightest thing in the picture, so I and II read first
    over(col + (np.array(INK) - col) * 0.78, m['ink'])
    out = Image.fromarray(img.clip(0, 255).astype(np.uint8), 'RGB')
    if entry.get('mark'):
        out = R.draw_mark(out, plan['mark'])
    if entry.get('level'):
        out = draw_level(out, int(entry['level']), col, spec['level_tag'])
    return out


def draw_level(img, level, col, tag, at=None):
    """The level of a promotion that comes in steps (Drop Pods 1, 2, 3) or a firewall's I and II: a graphite tag in the top-left corner, edged in the faction's
    light, with one upright tally stroke per level in the theme's ink, the mirror of the orange upgrade tag on the right. Strokes, not numerals, so 3 still
    reads as three at 54 px.
    `at` (x, y in px) places the tag elsewhere: a firewall's level sits under its upgrade tag (render_ability_icons.tagged)."""
    from PIL import ImageDraw
    px = img.size[0]
    s = round(px * tag['size']); inset = round(px * tag['inset']); ss = 4
    x0, y0 = at if at is not None else (inset, inset)
    t = Image.new('RGBA', (s * ss, s * ss), (0, 0, 0, 0)); d = ImageDraw.Draw(t)
    rad = round(s * ss * tag['radius'])
    edge = tuple(int(c) for c in col) + (255,)
    d.rounded_rectangle([0, 0, s * ss - 1, s * ss - 1], radius=rad, fill=tuple(tag['fill']) + (255,), outline=edge, width=max(1, round(s * ss * tag['edge_width'])))
    w = round(s * ss * tag['stroke']); gap = s * ss * tag['gap']; h = s * ss * tag['height']
    x = s * ss / 2 - (level - 1) * gap / 2
    for i in range(level):
        cx = x + i * gap
        d.rounded_rectangle([cx - w / 2, s * ss / 2 - h / 2, cx + w / 2, s * ss / 2 + h / 2], radius=w / 2, fill=tuple(INK) + (255,))
    t = t.resize((s, s), Image.LANCZOS)
    halo = Image.new('RGBA', img.size, (0, 0, 0, 0)); hd = ImageDraw.Draw(halo)
    pad = max(2, round(px * 0.012))
    hd.rounded_rectangle([x0 - pad, y0 - pad, x0 + s + pad, y0 + s + pad], radius=rad // ss + pad, fill=(8, 9, 11, 150))
    halo = halo.filter(ImageFilter.GaussianBlur(pad))
    out = Image.alpha_composite(img.convert('RGBA'), halo)
    out.alpha_composite(t, (x0, y0))
    return out.convert('RGB')


def _odd(v):
    n = max(3, int(round(v)))
    return n if n % 2 else n + 1


def write(img, faction, slug):
    for folder, px in (('icon512', 512), ('icon', 256)):
        dd = os.path.join(SKINS, faction, folder); os.makedirs(dd, exist_ok=True)
        img.resize((px, px), Image.LANCZOS).save(os.path.join(dd, f'{slug}.webp'), 'WEBP', quality=92, method=6)


def draw_all(keys, spec=None):
    spec = spec or load_spec()
    todo = keys or list(spec['icons'])
    for key in todo:
        if key not in spec['icons']: sys.exit(f'unknown icon {key}')
        faction, slug = key.split('/')
        write(draw(spec['icons'][key], spec, faction), faction, slug)
        print(f'{key}: {", ".join(spec["icons"][key].get("ids", [])) or spec["icons"][key]["label"]}')


def command_icons():
    """Every bar picture of a command with no model of its own, per faction: (faction, slug, label) for each button a render serves (ability-renders.json,
    an entry then its `also`), then the lit stand-ins of glyph-icons.json."""
    renders = json.load(open(os.path.join(HERE, 'ability-renders.json')))['icons']
    out = []
    for key, e in renders.items():
        for k, label in [(key, e['label'])] + [(a['key'], a['label']) for a in e.get('also', [])]:
            out.append((*k.split('/'), label))
    for key, e in load_spec()['icons'].items():
        out.append((*key.split('/'), e['label']))
    return out


def sheet(out, inbar=(), big=176, cols=10):
    """The contact sheet: per faction, three existing build icons for reference, then every command icon with no model (the renders of ability-renders.json
    and the two stand-ins) at `big` px with the bar's two tile sizes under it, `cols` to a row."""
    from PIL import ImageDraw, ImageFont
    plan = R.load_plan()
    fp = next((p for p in ('/System/Library/Fonts/Supplemental/Arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf') if os.path.exists(p)), None)
    font = lambda n: ImageFont.truetype(fp, n) if fp else ImageFont.load_default()
    ground, well, edge, ink, ink2, accent = (24, 25, 28), (14, 15, 17), (74, 76, 83), (226, 222, 214), (150, 154, 160), (255, 138, 31)
    bar = plan['sheet']['bar_px']
    pad, gap = 28, 18
    ref = {'argent': ['command-hub', 'sabre', 'upgrade-repair-drone'], 'kiln': ['command-bunker', 'anvil', 'upgrade-rotary-gun'],
           'fray': ['hideout', 'tinker', 'upgrade-camo-netting'], 'null-directive': []}
    cell_h = 22 + big + 10 + max(bar) + 26
    factions = ['argent', 'kiln', 'fray', 'null-directive']
    tiles = {f: [(os.path.join(SKINS, f, 'icon', f'{slug}.webp'), slug.replace('-', ' ').title(), False) for slug in ref[f]] for f in factions}
    for fa, slug, label in command_icons():
        tiles[fa].append((os.path.join(SKINS, fa, 'icon', f'{slug}.webp'), label, True))
    W = pad * 2 + cols * big + (cols - 1) * gap
    strip = [Image.open(p).convert('RGB') for p in inbar]
    strip = [im if im.width <= W - 2 * pad else im.resize((W - 2 * pad, round(im.height * (W - 2 * pad) / im.width)), Image.LANCZOS) for im in strip]
    rows = sum(-(-len(tiles[f]) // cols) for f in factions)
    H = pad + 84 + len(factions) * 40 + rows * cell_h + (40 if strip else 0) + sum(im.height + 24 for im in strip) + pad
    img = Image.new('RGB', (W, H), ground); dr = ImageDraw.Draw(img)
    dr.text((pad, pad), '2050 command icons', fill=ink, font=font(26))
    dr.text((pad, pad + 36), f'Per faction: three build icons for reference (grey label), then every command icon with no model of its own (orange label) at {big} px, '
            f'with the bar\'s tile sizes under each ({bar[0]} px at 1054 x 640, {bar[-1]} px at 2274 x 1299).', fill=ink2, font=font(17))
    y = pad + 84

    def tile(path, x, y, name, new):
        im = Image.open(path).convert('RGB')
        label = name if dr.textlength(name, font=font(15)) <= big else name[:max(1, int(len(name) * big / dr.textlength(name, font=font(15))) - 1)] + '…'
        dr.text((x, y), label, fill=accent if new else ink2, font=font(15))
        img.paste(im.resize((big, big), Image.LANCZOS), (x, y + 22)); dr.rectangle([x - 1, y + 21, x + big, y + 22 + big], outline=accent if new else edge)
        tx = x
        for s in bar:
            ty = y + 22 + big + 10
            dr.rectangle([tx - 1, ty - 1, tx + s, ty + s], outline=edge, fill=well)
            img.paste(im.resize((s, s), Image.LANCZOS), (tx, ty)); tx += s + 10

    for f in factions:
        dr.text((pad, y), f.replace('-', ' ').title(), fill=ink, font=font(22)); y += 40
        for i, (path, name, new) in enumerate(tiles[f]):
            tile(path, pad + (i % cols) * (big + gap), y + (i // cols) * cell_h, name, new)
        y += -(-len(tiles[f]) // cols) * cell_h
    if strip:
        dr.text((pad, y), 'In the game', fill=ink, font=font(22)); y += 40
    for im in strip:
        img.paste(im, (pad, y)); y += im.height + 24
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    img.save(out, 'WEBP', quality=90, method=6) if out.endswith('.webp') else img.save(out, optimize=True)
    print('sheet', out, img.size)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['draw', 'draw-cards', 'sheet'])
    ap.add_argument('keys', nargs='*')
    ap.add_argument('--out')
    ap.add_argument('--inbar', nargs='*', default=[])
    a = ap.parse_args()
    if a.cmd == 'draw': draw_all(a.keys)
    elif a.cmd == 'draw-cards': draw_all(a.keys, load_card_spec())
    else: sheet(a.out or os.path.join(SKINS, 'ui', 'command-icons.webp'), a.inbar)
