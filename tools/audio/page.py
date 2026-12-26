"""Self-contained listening pages for sign-off.

    python3 tools/audio/page.py <batch dir> <out.html>                          every take of a batch (manifest.json), grouped by route
    python3 tools/audio/page.py --compare <out.html> <dir>=<label> ...           voice lines of several batches side by side, one row per line
    python3 tools/audio/page.py --voices <batch dir> <out dir>                    a bulk voice run (voices.py): one page per faction, grouped by unit

Each take is embedded as a small AAC data URI, so the page works offline and from a phone. It holds library-derived sounds, so it is a
local review file, never published.
"""
from __future__ import annotations

import base64
import html
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import post  # noqa: E402

ORDER = {'Voice': 0, 'Synth': 1, 'Mix': 2, 'Lib': 3, 'AI': 4}
NAMES = {
    'Voice': 'Voices (ElevenLabs voice + faction radio treatment)',
    'Synth': 'Synthesised (tools/audio/synth.py, free)',
    'Mix': 'Layered: library recording + synth',
    'Lib': 'Library recording (Sonniss GDC 2019, free)',
    'AI': 'AI sound effects (ElevenLabs)',
}
CSS = '''
:root{--bg:#f6f7f9;--fg:#1b2128;--muted:#5d6873;--card:#fff;--line:#dde2e7;--accent:#ff8a1f}
@media (prefers-color-scheme:dark){:root{--bg:#0d1219;--fg:#e8edf2;--muted:#9aa7b4;--card:#18202b;--line:#2a3441}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,-apple-system,sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}
h1{font-size:24px;margin:0 0 4px} h2{font-size:16px;margin:28px 0 10px;border-bottom:2px solid var(--accent);padding-bottom:4px}
p{color:var(--muted);margin:4px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr));gap:10px}
.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 12px}
.card.flag{border-color:var(--accent);border-width:2px}
.ev{font-weight:600} .ev span{color:var(--muted);font-weight:400;font-size:13px}
.d{color:var(--muted);font-size:13px;margin:2px 0 8px;overflow-wrap:anywhere}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:8px}
.lab{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
audio{width:100%;height:36px}
'''


def shell(title: str, intro: str, body: str) -> str:
    return (f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{html.escape(title)}</title><style>{CSS}</style></head><body><main><h1>Threat Command — {html.escape(title.lower())}</h1>'
            f'<p>{html.escape(intro)}</p>{body}</main></body></html>')


def audio_tag(wav: str) -> str:
    m4a = wav[:-4] + '.m4a'
    post.to_m4a(wav, m4a, 96)
    with open(m4a, 'rb') as f:
        b64 = base64.b64encode(f.read()).decode()
    return f'<audio controls preload="metadata" src="data:audio/mp4;base64,{b64}"></audio>'


def take_wav(batch: str, e: dict) -> str:
    return os.path.join(batch, e['event'], f"{e['event']}_{e['take']}.wav")


def manifest(batch: str) -> list[dict]:
    with open(os.path.join(batch, 'manifest.json')) as f:
        return json.load(f)


def describe(e: dict) -> str:
    r = e['route']
    if r == 'Voice':
        return f"“{e['text']}” — {e['treatment'].replace('_', ' ')}"
    if r == 'Synth':
        return f"recipe {e['recipe']}, seed {e['seed']}"
    if r == 'AI':
        return f"prompt: {e['prompt']}"
    if r == 'Lib':
        return e['source'].split('/')[0]
    return ' + '.join(layer[0].replace('synth:', 'synth ').split('/')[0] for layer in e['layers'])


def build(batch: str, out: str) -> int:
    m = manifest(batch)
    rows: list[str] = []
    route = None
    for e in sorted(m, key=lambda e: (ORDER[e['route']], e['event'], e['take'])):
        if e['route'] != route:
            if route is not None:
                rows.append('</div>')
            route = e['route']
            rows.append(f'<h2>{NAMES[route]}</h2><div class="grid">')
        rows.append(f'<div class="card"><div class="ev">{html.escape(e["event"])} <span>take {e["take"]}</span></div>'
                    f'<div class="d">{html.escape(describe(e))}</div>{audio_tag(take_wav(batch, e))}</div>')
    rows.append('</div>')
    intro = (f'{len(m)} takes across five routes, for judging the recipe before the bulk run. Not final mixes: the game adds pitch and '
             "volume variation per play. Every voice line is original and checked against Zero Hour's dialog.")
    with open(out, 'w') as f:
        f.write(shell('Sound Pilot', intro, ''.join(rows)))
    return len(m)


def compare(out: str, batches: list[tuple[str, str]]) -> int:
    """One card per voice line present in every batch, with each batch's take side by side."""
    by_batch = [{(e['event'], e['take']): e for e in manifest(d) if e['route'] == 'Voice'} for d, _ in batches]
    common = sorted(set.intersection(*(set(b) for b in by_batch)))
    cards = []
    for key in common:
        e = by_batch[0][key]
        players = ''.join(f'<div><div class="lab">{html.escape(label)}</div>{audio_tag(take_wav(d, b[key]))}</div>'
                          for (d, label), b in zip(batches, by_batch))
        cards.append(f'<div class="card"><div class="ev">{html.escape(e["event"])}</div><div class="d">{html.escape(describe(e))}</div>'
                     f'<div class="pair">{players}</div></div>')
    labels = ' vs '.join(label for _, label in batches)
    intro = (f'{len(common)} voice lines, {labels}. Same lines and the same faction radio treatment; only the voice engine differs. '
             'Fish voices are original designs (Fish Voice Design). The local engines run on our own machine with open licences and are the only '
             'routes whose files can go in an open-source repository: Chatterbox (MIT) and Qwen3-TTS (Apache-2.0) speak with CC0 / CC-BY-4.0 '
             "reference voices, Kokoro (Apache-2.0) with its own preset voices. Qwen3 voice design writes the voice and delivery from a "
             "description; design + clone designs each part once and clones it, so the voice stays the same across a unit's lines. "
             "Every local take was transcribed and matched to the script.")
    with open(out, 'w') as f:
        f.write(shell('Voice Comparison', intro, f'<div class="grid">{"".join(cards)}</div>'))
    return len(common)


def voices(batch: str, out_dir: str) -> dict[str, int]:
    """One page per faction for a voices.py run, units in script order, each line with what the check heard and its match."""
    import script
    scripts = script.faction_scripts(os.path.join(os.path.dirname(__file__), '../../docs/skins/2050/voice'))
    done = {(e['event'], e['take']): e for e in manifest(batch)}
    os.makedirs(out_dir, exist_ok=True)
    counts = {}
    for path in scripts:
        faction = os.path.basename(path)[:-5]
        ls, _ = script.load(path)
        groups: dict[str, list] = {}
        for ln in ls:
            unit = ln.event.split('_')[0] if ln.event.startswith('Eva') else ln.event.split('Voice')[0]
            groups.setdefault(unit, []).append(ln)
        sections, n = [], 0
        for unit, unit_lines in groups.items():
            cards = []
            for ln in unit_lines:
                e = done.get((ln.event, ln.take))
                wav = os.path.join(batch, ln.event, f'{ln.event}_{ln.take}.wav')
                if e is None or not os.path.exists(wav):
                    cards.append(f'<div class="card"><div class="ev">{html.escape(ln.event)} <span>take {ln.take}</span></div>'
                                 f'<div class="d">“{html.escape(ln.text)}” — not recorded</div></div>')
                    continue
                n += 1
                heard = '; '.join(f"heard “{c['heard']}” ({c['match']:.2f})" for c in e.get('checks', []))
                flag = any(c['match'] < 0.95 for c in e.get('checks', []))
                cards.append(f'<div class="card{" flag" if flag else ""}"><div class="ev">{html.escape(ln.event)} <span>take {ln.take}'
                             f'{" · listen to this one" if flag else ""}</span></div>'
                             f'<div class="d">“{html.escape(ln.text)}”<br>{html.escape(heard)}</div>{audio_tag(wav)}</div>')
            sections.append(f'<h2>{html.escape(unit)}</h2><div class="grid">{"".join(cards)}</div>')
        intro = (f'{n} of {len(ls)} {faction.capitalize()} lines, design + clone (Qwen3-TTS, local, open licences). Each take was '
                 'transcribed and pitch-checked; the heard text and word match are under each line.')
        with open(os.path.join(out_dir, f'{faction}.html'), 'w') as f:
            f.write(shell(f'{faction.capitalize()} Voices', intro, ''.join(sections)))
        counts[faction] = n
    return counts


if __name__ == '__main__':
    if sys.argv[1] == '--voices':
        print(voices(sys.argv[2], sys.argv[3]))
    elif sys.argv[1] == '--compare':
        pairs = [(d, label) for d, label in (a.split('=', 1) for a in sys.argv[3:])]
        print(compare(sys.argv[2], pairs), 'lines')
    else:
        print(build(sys.argv[1], sys.argv[2]), 'takes')
