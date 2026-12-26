#!/usr/bin/env python3
"""The 2050 unit-ability icons drawn as realistic renders of the unit doing the action (tools/skin-art/ability-renders.json; solar.io, 2026-11-15).

    python3 tools/skin-art/render_ability_icons.py prompt <faction>/<slug>                 # the system text and prompt sent to Wiro
    python3 tools/skin-art/render_ability_icons.py gen [<faction>/<slug> ...] [--n 2]     # candidates in .scratch/ability-renders/ (about $0.06 each)
    python3 tools/skin-art/render_ability_icons.py cut <faction>/<slug> [<file or url>]  # the picked render (default: the entry's `render`) to the icon files
    python3 tools/skin-art/render_ability_icons.py sheet [<key> ... | --faction F] --out <png> [--old <rev>] [--big 512] [--inbar <bar crops>]
                                                                                          # review sheet: each icon big and at 64 px beside the one it replaced
    python3 tools/skin-art/render_ability_icons.py picker                                # docs/design/icon-picker.html shows the renders

`gen` sends each entry's prompt to Nano Banana 2.1 Advanced on Wiro (relay tool /misc/wiro/run_model, through ~/.buzz/scripts/relay-call.sh) with the
unit's concept render as inputImage, two at a time (--jobs; Wiro allows two or three tasks at once by the balance), and writes each candidate with its Wiro URL in
.scratch/ability-renders/urls.txt. Put the picked one's URL in the entry's `render`, then `cut` writes
    docs/skins/2050/<faction>/ability-art/<slug>.webp   (1024 px master, outside the game bundle)
    docs/skins/2050/<faction>/icon512/<slug>.webp       (512 px)
    docs/skins/2050/<faction>/icon/<slug>.webp          (256 px, the bar's tile picture)
cropped to the entry's `crop` ([left, top, side] as fractions of the render) when it has one. `npx tsx scripts/make-2050-icon-index.ts` then lists the
entry's `ids` in the icon index.
"""
import argparse, io, json, os, re, subprocess, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
SPEC = os.path.join(HERE, 'ability-renders.json')
SKINS = os.path.join(REPO, 'docs', 'skins', '2050')
SCRATCH = os.path.join(REPO, '.scratch', 'ability-renders')
RELAY = os.path.expanduser('~/.buzz/scripts/relay-call.sh')
WIRO_URL = re.compile(r'https://cdn1\.wiro\.ai/[^)\s"\\]+\.(?:webp|png|jpe?g)')


def load_spec():
    return json.load(open(SPEC))


KIND = {'ability': 'Ability', 'power': 'Power', 'science': 'Promotion', 'upgrade': 'Upgrade', 'order': 'Order'}


def prompt_of(spec, key):
    """(system instructions, prompt) for an entry: the shared system text with its faction's materials, foe and glow, the corners the button keeps clear
    (an upgrade keeps the top right for its tag, one with a level the upper right for the tag and the level under it), what the reference image is for
    (`unit`: the unit in the scene; `style`: the faction's finish only), and the entry's scene."""
    e = spec['icons'][key]
    f = spec['factions'][key.split('/')[0]]
    corners = spec['corners']['tiered' if e.get('level') and e.get('mark') else 'upgrade' if e.get('mark') else 'default']
    system = (spec['system'].replace('{materials}', f['materials']).replace('{foe}', f['foe']).replace('{glow}', f['glow'])
              .replace('{corners}', corners).replace('{reference}', spec['reference'][e.get('reference', 'unit')]))
    kind = KIND.get(key.split('/')[1].split('-')[0], 'Ability')
    return system, f"{kind} icon: {e['label']}. {e['scene']}"


def outputs(spec, key):
    """The icon files one render makes: the entry itself, then each of its `also` (a promotion level, a firewall's second level, Hammerfall's upgrade),
    as (key, ids, mark, level)."""
    e = spec['icons'][key]
    return [(key, e['ids'], bool(e.get('mark')), e.get('level'))] + [(a['key'], a['ids'], bool(a.get('mark')), a.get('level')) for a in e.get('also', [])]


def relay(tool, args, timeout=200):
    r = subprocess.run([RELAY, tool, json.dumps(args)], capture_output=True, text=True, timeout=timeout)
    return r.stdout + r.stderr


def run_model(model, params, out, name):
    """One Wiro run to `out`; returns (its URL, Wiro's last report). A task still running when run_model returns is polled with get_task, never started
    again: each run_model call is a new task Wiro charges for (on 2026-11-15 re-calling it after its 45 s default wait left nine paid renders unread).
    Only a call Wiro refused before making a task (no task id: its three-at-once limit) is sent again, after a pause."""
    for _attempt in range(4):
        text = relay('/misc/wiro/run_model', {'model': model, 'params': params, 'timeout_seconds': 150})   # relay-call.sh gives up at 180 s
        task = None
        for _ in range(20):   # up to about 15 more minutes
            urls = WIRO_URL.findall(text)
            if urls:
                fetch(urls[0], out)
                return urls[0], text
            task = re.search(r'Task ID:\*\*\s*(\d+)', text) or re.search(r'taskid\W+(\d+)', text, re.I) or task
            if task is None or re.search(r'Status:\*\*\s*task_(?:cancel|error|fail)', text): break
            print(f'waiting {name}: task {task.group(1)}', file=sys.stderr, flush=True)
            text = relay('/misc/wiro/get_task', {'taskid': task.group(1), 'wait_seconds': 40})
        else:
            raise RuntimeError(f'{name}: Wiro task {task.group(1)} still running; read it later with get_task')
        if task is not None:   # a task was made and failed: Wiro's answer, not a busy queue; never pay for it twice
            raise RuntimeError(f'{name}: Wiro task {task.group(1)} ended with no image: {text[-300:]}')
        if 'concurrent' not in text.lower(): break
        time.sleep(30)
    raise RuntimeError(f'{name}: no image and no task from Wiro: {text[-300:]}')


def wiro(spec, key, out):
    """One render of an entry to `out`; returns its Wiro URL."""
    system, prompt = prompt_of(spec, key)
    params = {'prompt': prompt, 'resolution': '2K', 'aspectRatio': '1:1', 'outputFormat': 'webp', 'thinkingLevel': 'high',
              'systemInstructions': system, 'inputImage': [spec['icons'][key]['ref']]}
    url, text = run_model(spec['model'], params, out, key)
    with open(os.path.join(SCRATCH, 'tasks.log'), 'a') as f:   # Wiro's own report of the finished task (its cost line, when it prints one)
        f.write(json.dumps({'key': key, 'url': url, 'report': text[-1500:]}) + '\n')
    return url


def fetch(url, out):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=60) as r, open(out, 'wb') as f:
        f.write(r.read())


def gen(keys, n, workers=2):
    spec = load_spec()
    keys = keys or list(spec['icons'])
    os.makedirs(SCRATCH, exist_ok=True)
    jobs = []
    for key in keys:
        stem = key.replace('/', '-')
        have = len([f for f in os.listdir(SCRATCH) if f.startswith(stem + '-')])
        jobs += [(key, os.path.join(SCRATCH, f'{stem}-{have + i + 1}.webp')) for i in range(n)]

    def one(job):
        key, out = job
        try:
            url = wiro(spec, key, out)
        except Exception as e:  # one failed candidate does not stop the others
            print(f'FAIL {key}: {e}', flush=True)
            return None
        with open(os.path.join(SCRATCH, 'urls.txt'), 'a') as f:
            f.write(f'{os.path.basename(out)} {url}\n')
        print(f'{os.path.relpath(out, REPO)} {url}', flush=True)
        return out

    with ThreadPoolExecutor(workers) as pool:
        made = [m for m in pool.map(one, jobs) if m]
    print(f'{len(made)} of {len(jobs)} renders, about ${0.06 * len(made):.2f}')


def open_src(src):
    if src.startswith('http'):
        req = urllib.request.Request(src, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=60) as r:
            return Image.open(io.BytesIO(r.read())).convert('RGB')
    return Image.open(src).convert('RGB')


def tagged(img, faction, mark, level):
    """The picture as a button shows it: an upgrade gets the orange upgrade tag top right (render_upgrade_icons.draw_mark, as every upgrade icon has); a
    level (a promotion bought in steps, a firewall's I or II) is tally strokes on a graphite tag edged in the faction's light (draw_glyph_icons.draw_level),
    top left on a promotion, and under the upgrade tag on an upgrade, whose top left is the bar's key letter."""
    sys.path.insert(0, HERE)
    import render_upgrade_icons as U, draw_glyph_icons as G
    plan, glyphs = U.load_plan(), G.load_spec()
    if mark: img = U.draw_mark(img, plan['mark'])
    if level:
        tag = glyphs['level_tag']
        at = None
        if mark:   # right edge, just under the orange tag
            px = img.size[0]; s = round(px * tag['size']); inset = round(px * tag['inset'])
            at = (px - inset - s, inset + round(px * plan['mark']['size']) + round(px * 0.02))
        img = G.draw_level(img, int(level), G.hex_rgb(glyphs['colors'][faction]), tag, at=at)
    return img


def cut(key, src=None):
    """The picked render to the master (ability-art, 1024 px, bare) and to the icon files of every button it serves (icon512, icon), each with its tags."""
    spec = load_spec()
    e = spec['icons'][key]
    img = open_src(src or e['render'])
    if 'crop' in e:
        l, t, s = e['crop']
        W, H = img.size
        img = img.crop((round(l * W), round(t * H), round((l + s) * W), round((t + s) * H)))
    img = img.resize((1024, 1024), Image.LANCZOS)
    faction, slug = key.split('/')
    os.makedirs(os.path.join(SKINS, faction, 'ability-art'), exist_ok=True)
    img.save(os.path.join(SKINS, faction, 'ability-art', f'{slug}.webp'), quality=90, method=6)
    for out_key, _, mark, level in outputs(spec, key):
        f2, s2 = out_key.split('/')
        pic = tagged(img, f2, mark, level)
        for folder, px in (('icon512', 512), ('icon', 256)):
            d = os.path.join(SKINS, f2, folder)
            os.makedirs(d, exist_ok=True)
            pic.resize((px, px), Image.LANCZOS).save(os.path.join(d, f'{s2}.webp'), quality=90, method=6)
        print(f'{out_key}: icon512, icon' + (' (upgrade tag)' if mark else '') + (f' (level {level})' if level else ''))


def git_image(rev, path):
    data = subprocess.run(['git', '-C', REPO, 'show', f'{rev}:{path}'], capture_output=True, check=True).stdout
    return Image.open(io.BytesIO(data)).convert('RGB')


def font(px, bold=False):
    for p in ('/System/Library/Fonts/Supplemental/Arial Bold.ttf' if bold else '/System/Library/Fonts/Supplemental/Arial.ttf', '/System/Library/Fonts/Helvetica.ttc'):
        if os.path.exists(p): return ImageFont.truetype(p, px)
    return ImageFont.load_default()


def sheet(out, old_rev=None, keys=None, inbar=(), big=512, title=None):
    """Each render on a row: the new icon at `big` px and the one it replaced beside it, then both at the bar's sizes (64 px and 54 px, shown at 1:1), and
    the other buttons the same render serves (promotion levels, a firewall's II, Hammerfall's upgrade) at 64 px; under the rows every button side by side
    at 64 px, new and old, so the set reads as the bar shows it; last any crops of the game's bar showing them (`inbar`, screenshots at their own size).
    An icon that had no picture before (old rev lacks the file) shows only the new one."""
    spec = load_spec()
    keys = keys or list(spec['icons'])
    BG, INK, MUTED, RULE = (24, 25, 28), (236, 234, 228), (150, 150, 146), (52, 54, 58)
    PAD, BIG = 40, big
    row_h = max(BIG, 380) + 100
    W = max(PAD * 3 + BIG * 2 + 380, 1200)
    per_row = (W - PAD * 2 - 60) // 72
    buttons = [o[0] for k in keys for o in outputs(spec, k)]
    strip_rows = -(-len(buttons) // per_row)
    shots = [Image.open(f).convert('RGB') for f in inbar]
    shots = [im.resize((W - 2 * PAD, round(im.height * (W - 2 * PAD) / im.width)), Image.LANCZOS) if im.width > W - 2 * PAD else im for im in shots]
    H = 150 + row_h * len(keys) + 90 + strip_rows * 2 * 80 + 40 + (60 + sum(im.height + 16 for im in shots) if shots else 0)
    S = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(S)
    cache = {}

    def icon(key, rev):
        if (key, rev) not in cache:
            faction, slug = key.split('/')
            if rev is None:
                cache[key, rev] = Image.open(os.path.join(SKINS, faction, 'icon512', f'{slug}.webp')).convert('RGB')
            else:
                try: cache[key, rev] = git_image(rev, f'docs/skins/2050/{faction}/icon512/{slug}.webp')
                except subprocess.CalledProcessError: cache[key, rev] = None
        return cache[key, rev]

    d.text((PAD, 36), title or 'Icons: renders of the unit doing the action, replacing the drawn icons', font=font(30, True), fill=INK)
    d.text((PAD, 80), f'Each row: the new icon at {BIG} px and the old one beside it, then both at the bar’s tile sizes, 64 px and 54 px, shown at actual size.',
           font=font(18), fill=MUTED)
    y = 150
    for key in keys:
        e = spec['icons'][key]
        new, old = icon(key, None), (icon(key, old_rev) if old_rev else None)
        d.line((PAD, y - 18, W - PAD, y - 18), fill=RULE, width=1)
        d.text((PAD, y), e['label'], font=font(24, True), fill=INK)
        d.text((PAD + 14 + d.textlength(e['label'], font=font(24, True)), y + 4), f"{key}  ·  {', '.join(e['ids'])}", font=font(16), fill=MUTED)
        top = y + 44
        S.paste(new.resize((BIG, BIG), Image.LANCZOS), (PAD, top))
        d.text((PAD, top + BIG + 4), 'new', font=font(16), fill=INK)
        if old is not None:
            S.paste(old.resize((BIG, BIG), Image.LANCZOS), (PAD * 2 + BIG, top))
            d.text((PAD * 2 + BIG, top + BIG + 4), 'old', font=font(16), fill=MUTED)
        x = PAD * 3 + BIG * 2
        for i, (img, tag) in enumerate(((new, 'new'), (old, 'old'))):
            if img is None: continue
            yy = top + i * 120
            d.text((x, yy), f'{tag}, 64 and 54 px', font=font(16), fill=INK if tag == 'new' else MUTED)
            S.paste(img.resize((64, 64), Image.LANCZOS), (x, yy + 28))
            S.paste(img.resize((54, 54), Image.LANCZOS), (x + 84, yy + 38))
        more = outputs(spec, key)[1:]
        if more:
            yy = top + 250
            d.text((x, yy), 'the same render on', font=font(16), fill=INK)
            for i, (k2, *_rest) in enumerate(more):
                S.paste(icon(k2, None).resize((64, 64), Image.LANCZOS), (x + i * 76, yy + 28))
                d.text((x + i * 76, yy + 96), k2.split('/')[1].split('-', 1)[1][-11:], font=font(11), fill=MUTED)
        y += row_h
    d.line((PAD, y - 18, W - PAD, y - 18), fill=RULE, width=1)
    d.text((PAD, y), 'Every button at 64 px, as on the bar', font=font(24, True), fill=INK)
    y += 50
    for r in range(strip_rows):
        for row, (rev, tag) in enumerate(((None, 'new'), (old_rev, 'old'))):
            if tag == 'old' and old_rev is None: continue
            yy = y + (r * 2 + row) * 80
            d.text((PAD, yy + 22), tag, font=font(16), fill=INK if tag == 'new' else MUTED)
            for i, k2 in enumerate(buttons[r * per_row:(r + 1) * per_row]):
                img = icon(k2, rev)
                if img is not None: S.paste(img.resize((64, 64), Image.LANCZOS), (PAD + 60 + i * 72, yy))
    y += strip_rows * 2 * 80 + 40
    if shots:
        d.line((PAD, y - 18, W - PAD, y - 18), fill=RULE, width=1)
        d.text((PAD, y), 'In the game’s bar', font=font(24, True), fill=INK)
        y += 50
        for im in shots:
            S.paste(im, (PAD, y))
            y += im.height + 16
    S.save(out)
    print(f'wrote {out} ({W} x {H})')


PICKER = os.path.join(REPO, 'docs', 'design', 'icon-picker.html')
# the picker's earlier sections show these under symbol ids of their own (MESH and MATCH in the page)
PICKER_EARLIER = {'ip-s-uplink': 'argent/upgrade-mesh-uplink', 'ip-s-firewall-1': 'argent/upgrade-mesh-firewall-1', 'ip-s-firewall-2': 'argent/upgrade-mesh-firewall-2',
                  'ip-s-mesh-hack': 'argent/power-mesh-hack', 'ip-s-capture': 'argent/ability-capture'}
# `shared` holds the five orders every faction's bar shows (Guard, Guard area, Evacuate, Rally point, Sell; 2026-11-23), drawn in no faction's look
PICKER_FACTIONS = {'argent': 'argent', 'kiln': 'kiln', 'fray': 'fray', 'null-directive': 'nullDirective', 'shared': 'shared'}
PICKER_PX = 160


def picker_buttons(spec):
    """The buttons the picker shows, as (symbol id, key, label): the MESH and MATCH ones, then per faction every entry's own button and a firewall's II
    (a promotion's levels and Hammerfall's upgrade are its entry's picture with a tag, so they are not shown again)."""
    out = [(sym, key, None) for sym, key in PICKER_EARLIER.items()]
    for key, e in spec['icons'].items():
        for k2, *_ in outputs(spec, key):
            if k2 != key and not re.search(r'/upgrade-.+-2$', k2): continue
            if k2 in PICKER_EARLIER.values(): continue
            label = e['label'] if k2 == key else next(a['label'] for a in e['also'] if a['key'] == k2)
            out.append((f"ip-s-{k2.replace('/', '-')}", k2, label))
    return out


def picker_about(scene, does=None):
    """What a picture is for and what it shows, for the picker: the button's tooltip (what it does), then the first sentences of the entry's scene, without
    the prompt's pointers to the reference image."""
    s = re.sub(r', (?:the|its|our|a|an) [^,.]*?in the reference image,', '', scene)
    s = re.sub(r' \((?:the|its|our|a|an)? ?[^().]*?in the reference image\)', '', s)
    s = re.sub(r'(?:the|its|our) [^,.]*?in the reference image', lambda m: m.group(0).replace(' in the reference image', ''), s)
    s = s.replace('the reference image', 'its concept render')
    s = re.sub(r' ?No [^.]*? in the (?:image|frame|picture)\.', '', s)   # a prompt's "No enemy in the image." says nothing to a reader
    shown = ''
    for sentence in re.split(r'(?<=\.) ', s):
        if len(shown) >= 100 and len(shown) + len(sentence) > 240: break
        shown = f'{shown} {sentence}'.strip()
    return f'{does.rstrip(".")}. Shows: {shown}' if does else f'Shows: {shown}'


def picker_tips():
    """Each id's tooltip from the rules' strings: that of the command that buys or fires it (the uplink upgrade's own button, not the hack it unlocks), else
    that of any command naming it."""
    rules = os.path.join(REPO, 'content', 'packs', 'u2050-rules')
    strings = {x['key'].lower(): x['value'] for x in json.load(open(os.path.join(rules, 'ui', 'strings', 'en.json')))['strings']}
    commands = [(c, strings.get(c['id'].lower() + '.tip')) for c in json.load(open(os.path.join(rules, 'rules', 'commands.json')))['entries']]
    def own(c):
        a = c['action']
        if a.startswith('specialPower'): return [c.get('specialPower')]
        if a.endswith('Upgrade'): return [c.get('upgrade')]
        if a == 'purchaseScience': return c.get('sciences') or []
        return []
    tips = {}
    for c, tip in commands:
        for i in (c['id'], *own(c)):
            if tip and i: tips.setdefault(i, tip)
    for c, tip in commands:
        for i in (c.get('specialPower'), c.get('upgrade'), *(c.get('sciences') or [])):
            if tip and i: tips.setdefault(i, tip)
    return tips


def unit_ability(entry):
    """A unit ability's line in its faction document (docs/skins/2050/<faction>.json, the unit's `abilities`): the one that names the button, for the buttons the
    rules give no tooltip (Blink, Brace, Perch)."""
    if not entry.get('unit') or not entry.get('label'): return None
    faction, slug = entry['unit'].split('/')
    doc = json.load(open(os.path.join(REPO, 'docs', 'skins', '2050', f'{faction}.json')))
    unit = next((u for u in doc['units'] + doc['structures'] if u['slug'] == slug), None)
    stem = entry['label'].lower().split()[0][:4]
    return next((a for a in (unit or {}).get('abilities', []) if re.search(rf'\b{re.escape(stem)}', a.lower())), None)


def does_of(tips, ids, entry=None):
    return next((tips[i] for i in ids if i in tips), None) or (entry and unit_ability(entry))


def picker():
    """docs/design/icon-picker.html shows the renders: every picture symbol (ip-s-*) becomes the button's icon at 160 px (webp, inline so the page stands
    alone), each faction's list (FACTION_ICONS) is rebuilt from ability-renders.json with what each picture shows, and the MESH and MATCH texts follow."""
    import base64
    spec = load_spec()
    page = open(PICKER, encoding='utf-8').read()
    buttons = picker_buttons(spec)
    first = page.index('<symbol id="ip-s-')
    page = re.sub(r'<symbol id="ip-s-[^"]+" viewBox="0 0 100 100"[^>]*>.*?</symbol>\n?\s*', '', page, flags=re.S)
    syms = []
    for sym, key, _ in buttons:
        f, slug = key.split('/')
        buf = io.BytesIO()
        Image.open(os.path.join(SKINS, f, 'icon', f'{slug}.webp')).convert('RGB').resize((PICKER_PX, PICKER_PX), Image.LANCZOS).save(buf, 'WEBP', quality=80, method=6)
        b64 = base64.b64encode(buf.getvalue()).decode()
        syms.append(f'<symbol id="{sym}" viewBox="0 0 100 100" data-icon="{key}"><image href="data:image/webp;base64,{b64}" width="100" height="100"/></symbol>')
    page = page[:first] + '\n  '.join(syms) + '\n  ' + page[first:]
    # each faction's list, with what each picture shows
    fa = {PICKER_FACTIONS[f]: {'name': n, 'items': []} for f, n in (('argent', 'Argent'), ('kiln', 'Kiln'), ('fray', 'Fray'), ('null-directive', 'Null Directive'), ('shared', 'Every faction'))}
    entry_of = {k2: e for k, e in spec['icons'].items() for k2, *_ in outputs(spec, k)}
    ids_of = {k2: ids for k in spec['icons'] for k2, ids, *_ in outputs(spec, k)}
    tips = picker_tips()
    for sym, key, label in buttons:
        if label is None: continue
        about = picker_about(entry_of[key]['scene'], does_of(tips, ids_of[key], entry_of[key]))
        fa[PICKER_FACTIONS[key.split('/')[0]]]['items'].append({'sym': sym, 'name': label, 'about': about})
    page = re.sub(r'  const FACTION_ICONS = \{.*\};\n', lambda m: f'  const FACTION_ICONS = {json.dumps(fa, ensure_ascii=False)};\n', page, count=1)
    for sym, key in PICKER_EARLIER.items():
        about = picker_about(entry_of[key]['scene'], does_of(tips, ids_of[key], entry_of[key])).replace('\\', '\\\\').replace("'", '’')
        page = re.sub(rf"(\{{ (?:id: '[a-zA-Z]+', )?sym: '{sym}', key: '[A-Z]', name: '[^']+', about: ')[^']*(' \}})", lambda m: m.group(1) + about + m.group(2), page, count=1)
    # the words round them: renders now, one per faction for Capture building
    counts = {PICKER_FACTIONS[f]: len(fa[PICKER_FACTIONS[f]]['items']) for f in PICKER_FACTIONS}
    for f, n in fa.items():
        words = (f'{counts[f]} pictures, the orders on every faction’s bar (since 2026-11-23, in place of the drawn pictures you picked in the five commands above): unmarked grey machines on the same studio floor as the rest of the bar, the order itself glowing signal orange. Say which to keep and which to change.'
                 if f == 'shared' else
                 f'{counts[f]} pictures, each a render of one of the faction’s own units doing the action (since 2026-11-15, in place of the drawn orange-and-blue pictures): the general powers (headquarters and shortcut column), the upgrades and the unit abilities. A promotion in levels shows its power’s render with the level tag; an upgrade carries the orange upgrade tag. Say which to keep and which to change.')
        page = re.sub(rf'(<h2 id="fa-{f}-h">[^<]*</h2>\s*<p class="muted">)[^<]*(</p>)', lambda m: m.group(1) + words + m.group(2), page, count=1)
    page = re.sub(r'(<h2 id="match-h">[^<]*</h2>\s*<p class="muted">)[^<]*(</p>)',
                  lambda m: m.group(1) + 'Renders of the unit doing the action, like the rest of the bar since 2026-11-15. Mesh Hack and Satellite Scan are on the Argent headquarters. Capture building sits beside Guard and Guard area on every faction’s capturing squad; each faction now has its own, its capturing unit going in (Argent’s Warden here, the other three in their sections).' + m.group(2), page, count=1)
    page = re.sub(r'(<h2 id="mesh-h">[^<]*</h2>\s*<p class="muted">)[^<]*(</p>)',
                  lambda m: m.group(1) + 'These two Argent upgrades sit beside Evacuate, Rally point and Sell on the headquarters, now as renders with the orange upgrade tag; a firewall’s level is the tally tag under it. Say what to keep or change.' + m.group(2), page, count=1)
    page = re.sub(r'(<p class="new-line">)[^<]*(?:<a [^>]*>[^<]*</a>[^<]*)*(</p>)',
                  lambda m: m.group(1) + 'New since your picks: every picture on the bar that had no unit of its own is now a render of a unit doing the action (2026-11-15), in a section for <a href="#fa-argent-h">Argent</a>, <a href="#fa-kiln-h">Kiln</a>, <a href="#fa-fray-h">Fray</a> and the <a href="#fa-nullDirective-h">Null Directive</a>, with <a href="#match-h">Satellite Scan, Mesh Hack and Capture building</a> and <a href="#mesh-h">Mesh Uplink and Mesh Firewall</a> above them, each ready for a note. Since 2026-11-23 the five commands are renders too, in <a href="#fa-shared-h">Every faction: the five commands</a>.' + m.group(2), page, count=1)
    page = re.sub(r'(<p class="bar-note">)[^<]*(</p>)', lambda m: m.group(1) + 'Mesh Uplink, Mesh Firewall I, Mesh Hack and Satellite Scan in the structure’s row, and Capture building first in the squad’s, are renders now; there is more on them further down. In the game the five commands are renders too (Every faction, further down); this strip still draws your 2026-11-14 picks.' + m.group(2), page, count=1)
    open(PICKER, 'w', encoding='utf-8').write(page)
    print(f'{PICKER}: {len(syms)} pictures, ' + ', '.join(f'{f} {n}' for f, n in counts.items()))


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    p = sub.add_parser('prompt'); p.add_argument('key')
    p = sub.add_parser('gen'); p.add_argument('keys', nargs='*'); p.add_argument('--n', type=int, default=2); p.add_argument('--jobs', type=int, default=2, help='tasks at once: Wiro allows 2 or 3 by balance')
    p = sub.add_parser('cut'); p.add_argument('key'); p.add_argument('src', nargs='?')
    p = sub.add_parser('sheet'); p.add_argument('keys', nargs='*'); p.add_argument('--out', required=True); p.add_argument('--old'); p.add_argument('--inbar', nargs='*', default=[])
    p.add_argument('--faction', help='every entry of one faction'); p.add_argument('--big', type=int, default=512); p.add_argument('--title')
    sub.add_parser('picker')
    a = ap.parse_args()
    if a.cmd == 'prompt':
        s, pr = prompt_of(load_spec(), a.key)
        print(f'SYSTEM:\n{s}\n\nPROMPT:\n{pr}')
    elif a.cmd == 'gen': gen(a.keys, a.n, a.jobs)
    elif a.cmd == 'cut': cut(a.key, a.src)
    elif a.cmd == 'sheet':
        keys = a.keys or ([k for k in load_spec()['icons'] if k.startswith(a.faction + '/')] if a.faction else None)
        sheet(a.out, a.old, keys, a.inbar, a.big, a.title)
    elif a.cmd == 'picker': picker()
