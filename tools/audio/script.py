"""The 2050 skin's voice scripts (docs/skins/2050/voice/<faction>.json): load them as a flat list of lines and check them.

    python3 tools/audio/script.py --reference <zh-reference-lines.tsv> [docs/skins/2050/voice/*.json]

Checks, all of which must pass before the bulk run speaks a line:
  - counts: a unit has 4 select, 4 move, 4 attack and 1 create line; a hero 6 / 6 / 6 / 2 plus 2 die lines; the EVA its seven events
  - every cast key is in cast.py
  - no line appears twice anywhere in the skin
  - no line is too close to Zero Hour's dialog (lines.py)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import dataclass

sys.path.insert(0, os.path.dirname(__file__))
import cast  # noqa: E402
import lines  # noqa: E402

UNIT_COUNTS = {'select': 4, 'move': 4, 'attack': 4, 'create': 1}
HERO_COUNTS = {'select': 6, 'move': 6, 'attack': 6, 'create': 2, 'die': 2}
EVA_COUNTS = {'BaseUnderAttack': 3, 'UnitUnderAttack': 3, 'BuildingComplete': 2, 'UpgradeComplete': 2, 'LowPower': 2, 'Victory': 1, 'Defeat': 1,
              'InsufficientFunds': 2,
              # hacking (2026-10-27): one line per category and event, said by the announcer of the side that hears it
              'HackedPower': 1, 'HackedSupply': 1, 'HackedProduction': 1, 'HackedDefences': 1, 'HackedRadar': 1, 'HackedCash': 1, 'HackIncoming': 1,
              'HackLaunched': 1, 'SystemsRestored': 1, 'FirewallOnline': 1,
              # the Blackout (2026-11-03), said by all four sides: to the victim at the warning, to the launcher, to the victim when the power returns
              'BlackoutIncoming': 1, 'BlackoutLaunched': 1, 'BlackoutRestored': 1}
# lines only one faction says: Null Directive's brown-out tiers (2026-11-02), because only its power has tiers (the other three scripts have no such lines)
FACTION_EVA_COUNTS = {'nulldirective': {'BrownoutTier2': 1, 'BrownoutTier3': 1, 'BrownoutRecovered': 1}}
# an infantryman may also have death lines (2026-10-23: the 19 infantry died silent); a vehicle's death is a sound effect
UNIT_DIE = 2
FACTIONS = ('argent', 'kiln', 'fray', 'nulldirective')


def side_of(faction: str) -> str:
    """The side a faction's events and catalogue use: `EvaArgent_...`, and the game's own spelling `EvaNullDirective_...`."""
    return 'NullDirective' if faction == 'nulldirective' else faction.capitalize()


def faction_scripts(directory: str) -> list[str]:
    """The faction voice scripts in a directory (designs.json, the part voices, lives beside them and is not a script)."""
    return [p for p in (os.path.join(directory, f'{f}.json') for f in FACTIONS) if os.path.exists(p)]


SUFFIX = {'select': 'VoiceSelect', 'move': 'VoiceMove', 'attack': 'VoiceAttack', 'create': 'VoiceCreate', 'die': 'VoiceDie', 'hack': 'VoiceHack'}
# A pilot script ("pilot": true, the Null Directive's) is an audition set: any number of lines per action, any EVA events, casts named in designs.json.


@dataclass(frozen=True)
class Line:
    event: str          # the audio event it plays in, e.g. WardenVoiceSelect, EvaArgent_LowPower
    take: int           # 1-based
    text: str
    cast: tuple[str, ...]
    treatment: str


def event_stem(name: str) -> str:
    return ''.join(w[:1].upper() + w[1:] for w in name.split())


def load(path: str) -> tuple[list[Line], list[str]]:
    """The lines of one faction script, and the problems found while reading it."""
    with open(path) as f:
        doc = json.load(f)
    out: list[Line] = []
    problems: list[str] = []
    fname = os.path.basename(path)
    eva = doc['eva']
    pilot = bool(doc.get('pilot'))
    for event, want in (({k: len(v) for k, v in eva.items() if k not in ('cast', 'treatment')} if pilot else {**EVA_COUNTS, **FACTION_EVA_COUNTS.get(doc['faction'], {})})).items():
        got = eva.get(event, [])
        if len(got) != want:
            problems.append(f'{fname}: EVA {event} has {len(got)} lines, wants {want}')
        for i, t in enumerate(got, 1):
            out.append(Line(f'Eva{side_of(doc["faction"])}_{event}', i, t, tuple(eva['cast']), eva['treatment']))
    for u in doc['units']:
        want = HERO_COUNTS if u.get('hero') else ({**UNIT_COUNTS, 'die': UNIT_DIE} if 'die' in u else UNIT_COUNTS)
        if pilot:
            want = {k: len(u[k]) for k in SUFFIX if k in u}
        for action, n in want.items():
            got = u.get(action, [])
            if len(got) != n:
                problems.append(f'{fname}: {u["name"]} {action} has {len(got)} lines, wants {n}')
            for i, t in enumerate(got, 1):
                out.append(Line(event_stem(u['name']) + SUFFIX[action], i, t, tuple(u['cast']), u.get('treatment', doc['treatment'])))
        extra = set(u) - set(want) - {'name', 'cast', 'hero', 'treatment'}
        if extra:
            problems.append(f'{fname}: {u["name"]} has unknown keys {sorted(extra)}')
    known = cast.VOICES
    if pilot or doc.get('designed'):
        with open(os.path.join(os.path.dirname(path), 'designs.json')) as f:
            known = {k for k in json.load(f) if not k.startswith('_')}
    for ln in out:
        for c in ln.cast:
            if c not in known:
                problems.append(f'{fname}: {ln.event} casts unknown voice {c!r}')
    return out, problems


def check(paths: list[str], checker: lines.Checker) -> tuple[list[Line], list[str]]:
    all_lines: list[Line] = []
    problems: list[str] = []
    for p in paths:
        ls, pr = load(p)
        all_lines += ls
        problems += pr
    seen: dict[tuple[str, ...], Line] = {}
    for ln in all_lines:
        key = tuple(lines.words(ln.text))
        if key in seen:
            problems.append(f'{ln.event} {ln.take} repeats {seen[key].event} {seen[key].take}: "{ln.text}"')
        else:
            seen[key] = ln
        c = checker.clash(ln.text)
        if c:
            problems.append(f'{ln.event} {ln.take} "{ln.text}" is too close to Zero Hour\'s "{c[1]}" ({c[0]})')
    return all_lines, problems


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--reference', required=True)
    ap.add_argument('scripts', nargs='*')
    a = ap.parse_args()
    paths = a.scripts or faction_scripts(os.path.join(os.path.dirname(__file__), '../../docs/skins/2050/voice'))
    all_lines, problems = check(paths, lines.Checker(lines.load_reference(a.reference)))
    for p in problems:
        print(p)
    by_faction: dict[str, int] = {}
    for p in paths:
        by_faction[os.path.basename(p)] = len(load(p)[0])
    print(f'{len(all_lines)} lines {by_faction}; {len(problems)} problems')
    sys.exit(1 if problems else 0)


if __name__ == '__main__':
    main()
