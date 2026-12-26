"""Render the 2050 skin's unmanned unit voices (docs/skins/2050/voice/synth.json) into a takes directory.

    python3 tools/audio/unmanned.py <takes dir>        # e.g. $GEN_ASSETS_ROOT/threat-command-audio/voices-2050

Writes <takes>/<Unit>Voice<Kind>/<Unit>Voice<Kind>_<n>.wav and replaces those takes' entries in <takes>/manifest.json (route Synth, with the
recipe, kind, pitch and seed that make it). Rendering is deterministic, so a rerun writes the same samples. tools/audio/pack.py then packs them.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import synth  # noqa: E402

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '../..'))
TABLE = os.path.join(ROOT, 'docs/skins/2050/voice/synth.json')
KINDS = {'select': 'VoiceSelect', 'move': 'VoiceMove', 'attack': 'VoiceAttack', 'create': 'VoiceCreate'}


def takes(table: dict) -> list[dict]:
    """Every take the table asks for, as manifest entries."""
    out = []
    for u in table['units']:
        for ki, (kind, suffix) in enumerate(KINDS.items()):
            for n in range(1, table['takes'].get(kind, 0) + 1):
                out.append({'event': f"{u['name']}{suffix}", 'take': n, 'route': 'Synth', 'recipe': u['recipe'], 'kind': kind,
                            'pitch': u['pitch'], 'seed': u['seed'] + 100 * ki + n})
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description='Render the unmanned units\' synth voices')
    ap.add_argument('takes')
    a = ap.parse_args()
    out = os.path.expanduser(a.takes)
    todo = takes(json.load(open(TABLE)))
    for e in todo:
        d = os.path.join(out, e['event'])
        os.makedirs(d, exist_ok=True)
        x = synth.render(e['recipe'], e['seed'], kind=e['kind'], pitch=e['pitch'])
        synth.write_wav(os.path.join(d, f"{e['event']}_{e['take']}.wav"), x, peak_db=-3.0)
    mpath = os.path.join(out, 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else []
    keys = {(e['event'], e['take']) for e in todo}
    manifest = [m for m in manifest if (m['event'], m['take']) not in keys] + todo
    with open(mpath, 'w') as f:
        json.dump(manifest, f, indent=1)
    print(f'{len(todo)} takes for {len({e["event"] for e in todo})} events; manifest has {len(manifest)}')


if __name__ == '__main__':
    main()
