#!/usr/bin/env python3
"""The 2050 object upgrades' icons, rendered in Blender from our own unit models (solar.io, 2026-10-25: no outside or generated pictures).

    python3 tools/skin-art/render_upgrade_icons.py render [ids ...] [--models DIR] [--samples N] [--keep-raw DIR]
    python3 tools/skin-art/render_upgrade_icons.py sheet [ids ...] [--out docs/skins/2050/ui/upgrade-icons.webp] [--inbar <cropped bar shots>]
    python3 tools/skin-art/render_upgrade_icons.py plan            # the per-upgrade plan as a table

`tools/skin-art/upgrade-icons.json` says, for each upgrade id of the 2050 rules, which model (or part of a model) shows it, how it is shown and
from where. `render` runs `bl_upgrade_icon.py` headless for each upgrade that has a `render` entry (or the ids given), then sets the render on the
studio backdrop of the build icons, adds the upgrade mark and writes
    docs/skins/2050/<faction>/icon512/<slug>.webp   (512 px)
    docs/skins/2050/<faction>/icon/<slug>.webp      (256 px, the bar's tile picture)
Models are the unit build's pack staging, `<models>/u2050-<faction>/models/<slug>.glb` (gitignored; default `.scratch/candidates` of this
checkout, else `GEN_MODEL_SOURCES`). The shipped packs carry KTX2 textures, which Blender cannot read. At most two Blender processes run at once
(`--jobs`, default 1).
"""
import argparse, json, math, os, subprocess, sys, tempfile, textwrap, threading, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
PLAN = os.path.join(HERE, 'upgrade-icons.json')
SKINS = os.path.join(REPO, 'docs', 'skins', '2050')
BLENDER = os.environ.get('BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')
SLOTS = threading.BoundedSemaphore(2)   # never more than two Blender processes at once


def load_plan():
    return json.load(open(PLAN))


def models_dir(arg):
    for d in (arg, os.environ.get('GEN_MODEL_SOURCES'), os.path.join(REPO, '.scratch', 'candidates')):
        if d and os.path.isdir(d): return d
    sys.exit('no model sources: pass --models <dir of u2050-<faction>/models/*.glb> or set GEN_MODEL_SOURCES')


def glb_of(models, ref):
    """A model by `<faction>/<slug>`: the pack staging first, else the unit build's own output (a model built for icons only, not packed)."""
    faction, slug = ref.split('/')
    for p in (os.path.join(models, f'u2050-{faction}', 'models', f'{slug}.glb'),
              os.path.join(REPO, '.scratch', 'work', faction, slug, 'out', 'models', f'{slug}.glb'),
              os.path.join(models, '..', 'work', faction, slug, 'out', 'models', f'{slug}.glb')):
        if os.path.exists(p): return os.path.abspath(p)
    sys.exit(f'missing model {ref} (looked in {models} and the build work folders)')


# ---------------------------------------------------------------- backdrop and mark
def backdrop(px, look):
    """The build icons' studio: graphite, lightest a little above the centre, darker to the corners, with a faint floor grid in the lower half
    (measured on docs/skins/2050/*/icon512: corners about sRGB (22, 23, 27), centre (32, 34, 38))."""
    b = look['backdrop']
    y, x = np.mgrid[0:px, 0:px] / (px - 1)
    r = np.sqrt(((x - 0.5) / 0.62) ** 2 + ((y - 0.42) / 0.7) ** 2).clip(0, 1)
    t = r ** 1.6
    inner, outer = np.array(b['inner'], float), np.array(b['outer'], float)
    img = inner[None, None, :] * (1 - t[..., None]) + outer[None, None, :] * t[..., None]
    # floor grid: lines of a ground plane seen from about 24 degrees, fading in from the horizon at 45% height
    g = Image.new('L', (px, px), 0); d = ImageDraw.Draw(g)
    horizon, vx = 0.45 * px, 0.5 * px
    lw = max(1, round(px / 512))
    for k in range(-14, 15):
        d.line([(vx, horizon), (vx + k * px * 0.16 * 6, horizon + px * 6)], fill=255, width=lw)
    for k in range(1, 12):
        z = horizon + px * 0.55 * (1 - 1 / (1 + 0.38 * k))
        d.line([(0, z), (px, z)], fill=255, width=lw)
    grid = np.asarray(g, float) / 255
    fade = ((y - 0.45) / 0.55).clip(0, 1) ** 0.8
    img = img + grid[..., None] * fade[..., None] * b.get('grid', 5.0)
    rng = np.random.default_rng(7)
    img = img + rng.normal(0, 0.6, img.shape)   # a little grain, so the gradient does not band
    return img.clip(0, 255)


GLYPH_UPGRADE = [[(12, 20), (12, 8)], [(7, 12.5), (12, 7.5), (17, 12.5)], [(5, 4), (19, 4)]]   # glyphs.ts `upgrade`, 24 x 24 grid


def draw_mark(img, mark):
    """The upgrade mark: the theme's upgrade glyph in accent ink on a signal-orange tag in a corner, as the bar's own count badge is drawn."""
    px = img.size[0]
    s = round(px * mark['size']); inset = round(px * mark['inset'])
    x0 = px - inset - s if 'right' in mark['corner'] else inset
    y0 = inset if 'top' in mark['corner'] else px - inset - s
    ss = 4   # draw supersampled, then shrink, for clean edges
    tag = Image.new('RGBA', (s * ss, s * ss), (0, 0, 0, 0)); d = ImageDraw.Draw(tag)
    rad = round(s * ss * mark['radius'])
    edge = mark.get('edge')
    d.rounded_rectangle([0, 0, s * ss - 1, s * ss - 1], radius=rad, fill=tuple(mark['fill']) + (mark.get('fill_alpha', 255),),
                        outline=tuple(edge) + (255,) if edge else None, width=round(s * ss * mark.get('edge_width', 0.0)) if edge else 0)
    k = s * ss * mark['glyph_scale'] / 24; o = (s * ss - 24 * k) / 2
    w = round(mark['stroke'] * k)
    for line in GLYPH_UPGRADE:
        pts = [(o + x * k, o + y * k) for x, y in line]
        d.line(pts, fill=tuple(mark['ink']) + (255,), width=w, joint='curve')
        for p in (pts[0], pts[-1]): d.ellipse([p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2], fill=tuple(mark['ink']) + (255,))
    tag = tag.resize((s, s), Image.LANCZOS)
    # a soft dark halo so the tag holds on a light part of the picture
    halo = Image.new('RGBA', img.size, (0, 0, 0, 0)); hd = ImageDraw.Draw(halo)
    pad = max(2, round(px * 0.012))
    hd.rounded_rectangle([x0 - pad, y0 - pad, x0 + s + pad, y0 + s + pad], radius=rad // ss + pad, fill=(8, 9, 11, 150))
    halo = halo.filter(ImageFilter.GaussianBlur(pad))
    out = Image.alpha_composite(img.convert('RGBA'), halo)
    out.alpha_composite(tag, (x0, y0))
    return out.convert('RGB')


def compose(raw_png, entry, plan):
    """Render (straight alpha) over the backdrop, then the grade and the mark; returns the 1024 px RGB image."""
    look = plan['look']
    fg = Image.open(raw_png)
    fg = fg.convert('RGBA') if fg.mode != 'RGBA' else fg
    a = np.asarray(fg, float)
    px = a.shape[0]
    bg = backdrop(px, look)
    rgb, al = a[..., :3], a[..., 3:4] / 255
    grade = {**look.get('grade', {}), **entry.get('grade', {})}
    sat = grade.get('saturation', 1.0)
    if sat != 1.0:
        lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
        rgb = (lum[..., None] + (rgb - lum[..., None]) * sat).clip(0, 255)
    out = rgb * al + bg * (1 - al)
    img = Image.fromarray(out.clip(0, 255).astype(np.uint8), 'RGB')
    return draw_mark(img, {**plan['mark'], **entry.get('mark', {})}) if entry.get('mark', True) is not False else img


# ---------------------------------------------------------------- render
def job_of(uid, entry, plan, models, out_png, samples):
    st = plan['studio']
    cam = {**st['camera'], **entry['render'].get('camera', {})}
    ms = []
    for m in entry['render']['models']:
        spec = {k: v for k, v in m.items() if k != 'model'}
        if 'model' in m: spec['glb'] = glb_of(models, m['model'])
        ms.append(spec)
    return {'out': out_png, 'res': st['res'], 'samples': samples or st['samples'], 'models': ms, 'camera': cam,
            'floor': entry['render'].get('floor', 'ground'), 'lights': {**st.get('lights', {}), **entry['render'].get('lights', {})},
            'ambient': st.get('ambient', 0.15), 'exposure': entry['render'].get('exposure', st.get('exposure', 0.0)),
            'agx_look': st.get('agx_look', 'AgX - Medium High Contrast')}


def blender(job_path):
    with SLOTS:
        t = time.time()
        r = subprocess.run([BLENDER, '-b', '--factory-startup', '-P', os.path.join(HERE, 'bl_upgrade_icon.py'), '--', job_path],
                           capture_output=True, text=True, timeout=1800)
        if r.returncode != 0 or 'ICON ' not in r.stdout:
            sys.stderr.write(r.stdout[-4000:] + r.stderr[-4000:]); raise SystemExit(f'blender failed on {job_path}')
        return time.time() - t


def write_icon(img, faction, slug):
    for folder, px in (('icon512', 512), ('icon', 256)):
        d = os.path.join(SKINS, faction, folder); os.makedirs(d, exist_ok=True)
        img.resize((px, px), Image.LANCZOS).save(os.path.join(d, f'{slug}.webp'), 'WEBP', quality=90, method=6)


def render(ids, models, samples, keep_raw, jobs):
    plan = load_plan(); ups = plan['upgrades']
    todo = ids or [u for u, e in ups.items() if 'render' in e]
    for u in todo:
        if u not in ups: sys.exit(f'unknown upgrade {u}')
        if 'render' not in ups[u]: sys.exit(f'{u} has no render entry yet ({ups[u]["plan"]})')
    tmp = keep_raw or tempfile.mkdtemp(prefix='upgrade-icons-')
    os.makedirs(tmp, exist_ok=True)

    def one(u):
        e = ups[u]; raw = os.path.join(tmp, f'{e["slug"]}.png'); jp = os.path.join(tmp, f'{e["slug"]}.json')
        json.dump(job_of(u, e, plan, models, raw, samples), open(jp, 'w'), indent=1)
        secs = blender(jp)
        write_icon(compose(raw, e, plan), e['faction'], e['slug'])
        print(f'{u}: {e["faction"]}/{e["slug"]} in {secs:.0f} s', flush=True)
        return secs

    with ThreadPoolExecutor(max_workers=max(1, min(2, jobs))) as ex:
        list(ex.map(one, todo))


# ---------------------------------------------------------------- contact sheet
def sheet(ids, out, reference, bar_sizes, inbar=()):
    """The contact sheet: per faction, three of its build icons for reference, then each upgrade icon at 256 px with the bar's two tile sizes
    under it; `inbar` adds screenshots of the game's bar (already cropped) as last strips."""
    from PIL import ImageFont
    plan = load_plan(); ups = plan['upgrades']
    todo = ids or [u for u, e in ups.items() if 'render' in e]
    fp = next((p for p in ('/System/Library/Fonts/Supplemental/Arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf') if os.path.exists(p)), None)
    font = lambda n: ImageFont.truetype(fp, n) if fp else ImageFont.load_default()
    ground, well, edge, ink, ink2, accent = (24, 25, 28), (14, 15, 17), (74, 76, 83), (226, 222, 214), (150, 154, 160), (255, 138, 31)
    pad, gap, big, cols = 28, 18, 256, 6
    cell_h = 22 + big + 10 + max(bar_sizes) + 30
    factions = [f for f in ('argent', 'kiln', 'fray') if any(ups[u]['faction'] == f for u in todo)]
    W = pad * 2 + cols * big + (cols - 1) * gap
    strip = [Image.open(p).convert('RGB') for p in inbar]
    strip = [im if im.width <= W - 2 * pad else im.resize((W - 2 * pad, round(im.height * (W - 2 * pad) / im.width)), Image.LANCZOS) for im in strip]
    rows = sum(1 + -(-sum(ups[u]['faction'] == f for u in todo) // cols) for f in factions)
    H = pad + 84 + len(factions) * 40 + rows * cell_h + (40 if strip else 0) + sum(im.height + 24 for im in strip) + pad
    img = Image.new('RGB', (W, H), ground); d = ImageDraw.Draw(img)
    d.text((pad, pad), '2050 upgrade icons: rendered in Blender from our own models', fill=ink, font=font(26))
    d.text((pad, pad + 36), f'Per faction: three build icons for reference, then each upgrade at 256 px with the bar\'s tile sizes under it '
           f'({bar_sizes[0]} px at 1054 x 640, {bar_sizes[-1]} px at 2274 x 1299).', fill=ink2, font=font(17))
    y = pad + 84

    def tile(path, x, y, name, new):
        im = Image.open(path).convert('RGB')
        d.text((x, y), name, fill=accent if new else ink2, font=font(16))
        img.paste(im.resize((big, big), Image.LANCZOS), (x, y + 22)); d.rectangle([x - 1, y + 21, x + big, y + 22 + big], outline=accent if new else edge)
        tx = x
        for s in bar_sizes:
            ty = y + 22 + big + 10
            d.rectangle([tx - 1, ty - 1, tx + s, ty + s], outline=edge, fill=well)
            img.paste(im.resize((s, s), Image.LANCZOS), (tx, ty)); tx += s + 10

    for f in factions:
        d.text((pad, y), f.title(), fill=ink, font=font(22)); y += 40
        for i, slug in enumerate(reference.get(f, [])[:3]):
            tile(os.path.join(SKINS, f, 'icon', f'{slug}.webp'), pad + i * (big + gap), y, slug.replace('-', ' ').title() + ' (build icon)', False)
        y += cell_h
        mine = [u for u in todo if ups[u]['faction'] == f]
        for i, u in enumerate(mine):
            if i and i % cols == 0: y += cell_h
            e = ups[u]
            tile(os.path.join(SKINS, f, 'icon', f'{e["slug"]}.webp'), pad + (i % cols) * (big + gap), y, e['label'], True)
        y += cell_h
    if strip:
        d.text((pad, y), 'In the game: the bar\'s glyph tiles, then the bar (dev build, 2050 theme) of each upgrade\'s seller', fill=ink, font=font(22)); y += 40
    for im in strip:
        img.paste(im, (pad, y)); y += im.height + 24
    os.makedirs(os.path.dirname(out), exist_ok=True)
    img.save(out, 'WEBP', quality=90, method=6) if out.endswith('.webp') else img.save(out, optimize=True)
    print('sheet', out, img.size)


def show_plan():
    plan = load_plan()
    for u, e in plan['upgrades'].items():
        print(f'{u:34} {e["faction"]:7} {"RENDER" if "render" in e else "planned":8} {e["plan"]}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['render', 'sheet', 'plan'])
    ap.add_argument('ids', nargs='*')
    ap.add_argument('--models'); ap.add_argument('--samples', type=int); ap.add_argument('--keep-raw'); ap.add_argument('--jobs', type=int, default=1)
    ap.add_argument('--out', default=os.path.join(SKINS, 'ui', 'upgrade-icons.webp'))
    ap.add_argument('--inbar', nargs='*', default=[], help='screenshots of the game bar, already cropped, for the sheet\'s last strip')
    a = ap.parse_args()
    if a.cmd == 'render': render(a.ids, models_dir(a.models), a.samples, a.keep_raw, a.jobs)
    elif a.cmd == 'sheet':
        p = load_plan(); sheet(a.ids, a.out, p['sheet']['reference'], p['sheet']['bar_px'], a.inbar)
    else: show_plan()
