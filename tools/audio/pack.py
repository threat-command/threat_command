"""Build the 2050 skin's audio pack (`gen.audio/0`, docs/formats/audio.md) from the recorded voice takes.

    python3 tools/audio/pack.py <takes dir> <out pack dir>        # e.g. $GEN_ASSETS_ROOT/threat-command-audio/voices-2050 packs/u2050-audio

Reads every `<Event>/<Event>_<take>.wav` the bulk run wrote (tools/audio/voices.py; the manifest names the takes), encodes each to Ogg Opus
(docs/decisions.md, "2050 audio pack") and writes:

    <out>/pack.json                    gen.pack/0, kind skin, id u2050.audio
    <out>/audio/events.json            gen.audio/0 with the optional `skin` block
    <out>/audio/voice/<Event>_<n>.ogg

Unit voice events copy Zero Hour's Voice.ini settings for unit voices (Volume 90, Control random, Type ui voice player, no pitch or volume
shift); the announcer lines are dialogs at Zero Hour's DefaultDialog volume (100). The `skin` block is an empty marker: the 2050 game finds its units,
weapons and deaths by their own names and its announcer by the viewer's side (the Zero Hour game plays Zero Hour's own sounds, so nothing maps a 2050
voice onto a Zero Hour object any more). The build stops on any problem. An existing .ogg newer than its .wav is kept (reruns are cheap).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys

from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(__file__))
import script  # noqa: E402

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '../..'))
SCRIPTS = os.path.join(ROOT, 'docs/skins/2050/voice')
# The unmanned units have no script lines; their synth takes (tools/audio/unmanned.py) are counted from this table instead.
SYNTH = os.path.join(SCRIPTS, 'synth.json')
FACTIONS = list(script.FACTIONS)
# cue kind -> event suffix
KINDS = {'select': 'VoiceSelect', 'move': 'VoiceMove', 'attack': 'VoiceAttack', 'create': 'VoiceCreate', 'die': 'VoiceDie'}
EVA_EVENTS = ['BaseUnderAttack', 'BuildingComplete', 'Defeat', 'InsufficientFunds', 'LowPower', 'UnitUnderAttack', 'UpgradeComplete', 'Victory',
              # hacking (2026-10-27): said to the target by category (the generic one when a category has no line), to the hacker at launch, and when systems come back
              'HackedPower', 'HackedSupply', 'HackedProduction', 'HackedDefences', 'HackedRadar', 'HackedCash', 'HackIncoming', 'HackLaunched', 'SystemsRestored',
              'FirewallOnline',
              # the Blackout (2026-11-03): all four sides
              'BlackoutIncoming', 'BlackoutLaunched', 'BlackoutRestored',
              # Null Directive brown-out tiers (2026-11-02): rising to tier 2, to tier 3, and back to full power; the other sides have no lines
              'BrownoutTier2', 'BrownoutTier3', 'BrownoutRecovered']
OPUS_KBPS = 48
# the 2050 skin's music (docs/skins/2050/music.json): solar.io's picks from the sound library, encoded stereo and loudness-normalised
MUSIC_TABLE = os.path.join(ROOT, 'docs/skins/2050/music.json')
LIBRARY_CATALOG = os.path.join(ROOT, 'content/audio-library/catalog.json')
DEFAULT_LIBRARY = os.path.expanduser(os.environ.get('GEN_ASSETS_ROOT', '~/threat-command-assets'))  # the catalogue's item paths are relative to this
# a screen's music is heard by the player alone, whatever the camera; one event plays at a time
MUSIC_SOUND = {'limit': 1, 'priority': 'normal', 'type': ['ui', 'player'], 'minRange': 0, 'maxRange': 0}
TAKE = re.compile(r'^(?P<event>.+)_(?P<take>\d+)\.wav$')


def stem(name: str) -> str:
    return name.replace(' ', '')


def sound_event(eid: str, files: list[str], kind: str, volume: int, **over) -> dict:
    e = {
        'id': eid, 'kind': kind, 'files': files, 'filesMorning': [], 'filesEvening': [], 'filesNight': [], 'attack': [], 'decay': [],
        'volume': volume, 'minVolume': 0, 'volumeShift': 0, 'pitchShift': [0, 0], 'delayMs': [0, 0], 'limit': 0, 'loopCount': 0,
        'priority': 'normal', 'control': ['random'], 'type': ['ui', 'voice', 'player'] if kind == 'sound' else ['ui', 'everyone'],
        'minRange': 0, 'maxRange': 0, 'lowPassCutoff': 0,
    }
    e.update(over)
    return e


# Weapon and death sounds (tools/audio/sfx.py, docs/skins/2050/sfx.json) play in the world, with the pitch and volume spread and voice
# limits Zero Hour gives its weapons (SoundEffects.ini: PitchShift about +-5 percent, VolumeShift about -10, a few voices at once).
SFX_TABLE = os.path.join(ROOT, 'docs/skins/2050/sfx.json')
WEAPON_SOUND = {'pitchShift': [-6, 6], 'volumeShift': -10, 'limit': 3, 'type': ['world', 'shrouded', 'everyone'], 'minRange': 50, 'maxRange': 600}
# a blow landing on an object (`<Stem>Hit`, `Hit<Class>`): heard nearby, low priority, never more than two of one object type at once
HIT_SOUND = {'pitchShift': [-5, 5], 'volumeShift': -8, 'limit': 2, 'priority': 'low', 'type': ['world', 'shrouded', 'everyone'], 'minRange': 40, 'maxRange': 450}
# a structure answering selection, and the interface: heard by the player only, whatever the camera
SELECT_SOUND = {'limit': 1, 'priority': 'normal', 'type': ['ui', 'player'], 'minRange': 0, 'maxRange': 0}
UI_SOUND = {'limit': 2, 'priority': 'high', 'type': ['ui', 'player'], 'minRange': 0, 'maxRange': 0}
# a structure's idle hum (`<Stem>Ambient`, sfx.json `ambience`): one loop per template, heard only close, the lowest priority so any one-shot may take its channel. The engine keeps one
# voice per template (the NEAREST structure, packages/client/src/audio/loopBank.ts) and starts and stops it with the structure (the loop.start and loop.stop cues)
AMBIENT_SOUND = {'limit': 1, 'priority': 'lowest', 'type': ['world', 'shrouded', 'everyone'], 'minRange': 40, 'maxRange': 350, 'control': ['loop'],
                 'pitchShift': [0, 0], 'volumeShift': 0}
AMBIENT_VOLUME = 35


def ambient_event(event: str, files: list[str], **over) -> dict:
    volume = over.pop('volume', AMBIENT_VOLUME)
    return sound_event(event, files, 'sound', volume, **{**AMBIENT_SOUND, **over})
# Step 3 (2026-11-11): the munitions in flight and the ground they leave. A flight is one loop per projectile (a salvo of ten is ten voices, so the limit is what
# keeps a salvo to a few), a field one per field; both heard in the world within a few hundred units. Other loops keep AMBIENT_SOUND.
LOOP_OVERRIDES = {
    'GuidedMissileAmbient': {'volume': 45, 'limit': 3, 'maxRange': 600}, 'UnguidedRocketAmbient': {'volume': 45, 'limit': 3, 'maxRange': 600},
    'BallisticMissileAmbient': {'volume': 50, 'limit': 2, 'maxRange': 800}, 'ArtilleryShellAmbient': {'volume': 45, 'limit': 3, 'maxRange': 700},
    'FlatShellAmbient': {'volume': 40, 'limit': 3, 'maxRange': 500},
    'FireFieldAmbient': {'volume': 40, 'limit': 2, 'maxRange': 400}, 'HeatZoneAmbient': {'volume': 40, 'limit': 2, 'maxRange': 400},
    'FireFieldSmallAmbient': {'volume': 35, 'limit': 2, 'maxRange': 350}, 'CorrosivePoolAmbient': {'volume': 40, 'limit': 2, 'maxRange': 400},
    'CorrosivePoolSmallAmbient': {'volume': 35, 'limit': 2, 'maxRange': 350}, 'FireWallSegmentAmbient': {'volume': 45, 'limit': 2, 'maxRange': 450},
    'StaticAmbient': {'volume': 40, 'limit': 1, 'maxRange': 450},
}
# Sounds that fire often get their own limit and level on top of the weapon defaults (Conductor swarm, 2026-10-25: a Conductor's four drones and itself fire
# every 0.4 s; the budget counts voices per event, so a limit here is what keeps four drones and several Conductors from stacking into a wall)
WEAPON_OVERRIDES = {
    'SwarmDroneWeapon': {'volume': 45, 'limit': 2, 'priority': 'low', 'maxRange': 450},
    'ConductorWeapon': {'volume': 60, 'limit': 2, 'priority': 'low', 'maxRange': 500},
}
HACK_UI = {'type': ['ui', 'player'], 'minRange': 0, 'maxRange': 0, 'pitchShift': [0, 0], 'volumeShift': 0}
# Special-recipe events that are not abilities: the income chime (the viewer's own, 2-D, quiet) and the Drop Pad drone's fly-by (in the world, rare)
SPECIAL_OVERRIDES = {
    'CashReceived': {'volume': 55, 'limit': 2, 'priority': 'low', 'type': ['ui', 'player'], 'minRange': 0, 'maxRange': 0, 'pitchShift': [0, 0], 'volumeShift': 0},
    # the Lumen's ground beam fires every 0.4 s: few voices at once, quiet, like the Conductor's swarm
    'Weapon_LumenBeam': {'volume': 55, 'limit': 2, 'priority': 'low', 'maxRange': 450},
    'DropPadDroneFlyby': {'volume': 70, 'limit': 2, 'priority': 'low', 'maxRange': 900},
    # Step 3 (2026-11-11): the detonations (the shell's the loudest, the heavy ballistic's the deepest) and the point-defence lasers (a fast-firing shot: few voices,
    # quiet). The shot-down and jam stings are positional at the munition: the sim gives their place (docs/audio-handoff.md, open items).
    'DetonationMissile': {'volume': 85, 'limit': 3, 'maxRange': 700},
    'DetonationShell': {'volume': 90, 'limit': 2, 'maxRange': 800},
    'DetonationBallistic': {'volume': 95, 'limit': 2, 'priority': 'high', 'maxRange': 1000},
    'Weapon_VigilPointDefense': {'volume': 60, 'limit': 2, 'priority': 'low', 'maxRange': 500},
    'Weapon_LumenPointDefense': {'volume': 55, 'limit': 2, 'priority': 'low', 'maxRange': 450},
    'MunitionShotDown': {'volume': 70, 'limit': 2, 'priority': 'low', 'maxRange': 700},
    'MunitionJammed': {'volume': 70, 'limit': 2, 'priority': 'low', 'maxRange': 600},
    # Hacking and modes (2026-10-27): heard by the player alone (the engine only raises them for the two players in a hack, and for the local player's own mode and
    # Firewall); one at a time, above the world's shots. The warning is the loudest of them.
    'HackIncoming': {'volume': 90, 'limit': 1, 'priority': 'high', **HACK_UI},
    'HackLaunch': {'volume': 80, 'limit': 1, 'priority': 'high', **HACK_UI},
    'HackRestored': {'volume': 70, 'limit': 1, 'priority': 'high', **HACK_UI},
    'Firewall': {'volume': 80, 'limit': 1, 'priority': 'high', **HACK_UI},
    # the Blackout (2026-11-03): the launcher's discharge, the victim's warning, and the grid returning
    'BlackoutIncoming': {'volume': 90, 'limit': 1, 'priority': 'high', **HACK_UI},
    'BlackoutLaunch': {'volume': 85, 'limit': 1, 'priority': 'high', **HACK_UI},
    'BlackoutRestored': {'volume': 70, 'limit': 1, 'priority': 'high', **HACK_UI},
    'ModePickDefensive': {'volume': 70, 'limit': 1, 'priority': 'normal', **HACK_UI},
    'ModePickAggressive': {'volume': 70, 'limit': 1, 'priority': 'normal', **HACK_UI},
    # the promotion cards arriving (generals P1): the local player's own, one at a time, above the shots but under the hack warning
    'UiRankUp': {'volume': 75, 'limit': 1, 'priority': 'high', **HACK_UI},
}
# a soldier's death line is spoken where he falls
VOICE_DIE_SOUND = {'limit': 2, 'priority': 'normal', 'type': ['world', 'shrouded', 'everyone'], 'minRange': 50, 'maxRange': 700}
DIE_SOUND = {'pitchShift': [-5, 5], 'volumeShift': -5, 'limit': 2, 'type': ['world', 'shrouded', 'everyone'], 'minRange': 50, 'maxRange': 800}


def takes_of(takes_dir: str, event: str) -> list[str]:
    d = os.path.join(takes_dir, event)
    if not os.path.isdir(d):
        return []
    found = []
    for f in os.listdir(d):
        m = TAKE.match(f)
        if m and m.group('event') == event:
            found.append((int(m.group('take')), os.path.join(d, f)))
    return [p for _, p in sorted(found)]


def encode(src: str, dst: str) -> None:
    if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
        return
    tmp = dst + '.tmp.ogg'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-ac', '1', '-c:a', 'libopus', '-b:a', f'{OPUS_KBPS}k', '-f', 'ogg', tmp], check=True)
    os.replace(tmp, dst)


def measure_loudness(path: str) -> tuple[float, float]:
    """(integrated loudness in LUFS, true peak in dBTP) of an audio file, by ffmpeg's EBU R128 filter."""
    r = subprocess.run(['ffmpeg', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True, check=True)
    tail = r.stderr[r.stderr.rindex('Summary:'):]
    return float(re.search(r'I:\s+(-?[\d.]+) LUFS', tail).group(1)), float(re.search(r'Peak:\s+(-?[\d.]+) dBFS', tail).group(1))


def music_gain_db(measured_lufs: float, target_lufs: float) -> float:
    """The gain that brings a track measured at `measured_lufs` to `target_lufs`."""
    return round(target_lufs - measured_lufs, 2)


def encode_music(src: str, dst: str, enc: dict) -> dict:
    """Ogg Opus of a music track at one loudness: a straight gain to the target (a sample-peak limiter only if that gain would leave the peak above the ceiling).
    Returns what was measured and what came out. Not re-encoded when `dst` is newer than the source and the table."""
    before = measure_loudness(src)
    gain = music_gain_db(before[0], enc['targetLufs'])
    filt = f'volume={gain}dB'
    if before[1] + gain > enc['truePeakCeilingDb']:
        filt += f",alimiter=limit={10 ** (enc['truePeakCeilingDb'] / 20):.4f}:level=disabled"
    if not (os.path.exists(dst) and os.path.getmtime(dst) >= max(os.path.getmtime(src), os.path.getmtime(MUSIC_TABLE))):
        tmp = dst + '.tmp.ogg'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-af', filt, '-ac', str(enc['channels']), '-c:a', 'libopus', '-application', 'audio',
                        '-b:a', f"{enc['kbps']}k", '-f', 'ogg', tmp], check=True)
        os.replace(tmp, dst)
    return {'before': before, 'gainDb': gain, 'after': measure_loudness(dst)}


MUSIC_CONTEXTS = ('menu', 'setup', 'game', 'score')
# the stings the game raises when a match ends (MusicVictory, MusicDefeat): events only, not part of the in-match player's gen.music/1 contexts
MUSIC_STING_CONTEXTS = ('victory', 'defeat')
MUSIC_EVENT_CONTEXTS = MUSIC_CONTEXTS + MUSIC_STING_CONTEXTS


def music_file(track: dict, item: dict) -> str:
    """The pack file of a music track: the library file's name, or for a cut (`cut` in the table) the track's id, since the source may also be a track in its own right."""
    return (track['id'] if 'cut' in track else item['name']) + '.ogg'


def cut_music(src: str, spec: dict, dst: str, table_mtime: float) -> bool:
    """Renders the cut of library track `src` to the WAV `dst` (tools/audio/music_cut.py). Not redone when `dst` is newer than the source, the cutter and the table. True when it rendered."""
    import music_cut
    if os.path.exists(dst) and os.path.getmtime(dst) >= max(os.path.getmtime(src), os.path.getmtime(music_cut.__file__), table_mtime):
        return False
    music_cut.write_wav(dst, music_cut.cut(src, spec, dst + '.tmp.wav'))
    if os.path.exists(dst + '.tmp.wav'):
        os.remove(dst + '.tmp.wav')
    return True


def music_plan(table: dict, catalog: list[dict], library: str) -> tuple[list[dict], list[tuple[str, str]], list[str]]:
    """The music events of the table (one per context with default tracks: MusicMenu, MusicSetup, MusicGame, MusicScore), the (source path, pack file name) of every track, and the
    problems (a track the catalogue lacks, a duplicate, a missing credit, a default that is not a track of that context, `defaultOn` out of step with `defaults.game`)."""
    by_id = {i['id']: i for i in catalog}
    events, tracks, problems = [], [], []
    ids: dict[str, dict] = {}
    seen_catalog: set[str] = set()
    for t in table['tracks']:
        if t['id'] in ids:
            problems.append(f"track {t['id']} is listed twice")
        ids[t['id']] = t
        item = by_id.get(t['catalog'])
        if item is None:
            problems.append(f"{t['id']}: {t['catalog']} is not in the sound library catalogue")
            continue
        if 'cut' in t:  # a cut of a library track (tools/audio/music_cut.py): its own file, and the same source may also be a plain track
            if t['cut'].get('kind') not in t['contexts']:
                problems.append(f"{t['id']}: cut kind {t['cut'].get('kind')} must be one of its contexts {t['contexts']}")
        elif t['catalog'] in seen_catalog:
            problems.append(f"{t['catalog']} is used twice")
        else:
            seen_catalog.add(t['catalog'])
        if t['catalog'].split('/')[0] not in table['credits']:
            problems.append(f"{t['catalog']}: no credit entry for {t['catalog'].split('/')[0]}")
        if not t['contexts'] or any(c not in MUSIC_EVENT_CONTEXTS for c in t['contexts']):
            problems.append(f"{t['id']}: contexts {t['contexts']} are not a non-empty subset of {list(MUSIC_EVENT_CONTEXTS)}")
        tracks.append((os.path.join(library, item['path']), music_file(t, item)))
    for ctx in MUSIC_EVENT_CONTEXTS:
        files, sources = [], []
        for tid in table['defaults'].get(ctx, []):
            t = ids.get(tid)
            if t is None:
                problems.append(f'defaults.{ctx}: {tid} is not a track')
            elif ctx not in t['contexts']:
                problems.append(f'defaults.{ctx}: {tid} does not list the {ctx} context')
            elif t['catalog'] in by_id:
                files.append(f"audio/music/{music_file(t, by_id[t['catalog']])}")
                sources.append(t['catalog'].split('/')[0])
        if files:
            events.append({'event': 'Music' + ctx.capitalize(), 'files': files, 'sources': sources})
        elif ctx not in ('score',) + MUSIC_STING_CONTEXTS:
            problems.append(f'Music{ctx.capitalize()}: no tracks')
    for t in table['tracks']:
        if t.get('defaultOn', False) != (t['id'] in table['defaults'].get('game', [])):
            problems.append(f"{t['id']}: defaultOn must equal membership of defaults.game")
    return events, tracks, problems


def music_meta(table: dict, catalog: list[dict]) -> dict:
    """The pack's audio/music.json (`gen.music/1`, docs/formats/music.md): every track with its credit and length, and the per-context defaults."""
    by_id = {i['id']: i for i in catalog}
    out = []
    for t in table['tracks']:
        contexts = [c for c in t['contexts'] if c in MUSIC_CONTEXTS]
        if not contexts:
            continue  # a sting-only track is a Music<Victory|Defeat> event, not a track of the in-match player
        item = by_id[t['catalog']]
        c = table['credits'][t['catalog'].split('/')[0]]
        out.append({
            'id': t['id'], 'file': f"audio/music/{music_file(t, item)}", 'title': t['title'], 'artist': c['artist'], 'album': c['album'],
            'licence': c['licence'], 'licenceUrl': c['licenceUrl'], 'sourceUrl': c['sourceUrl'], 'credit': c.get('credit'),
            'durationS': round(t['cut']['seconds'] if 'cut' in t else item['duration']), 'contexts': contexts, 'defaultOn': t['defaultOn'],
        })
    return {'format': 'gen.music/1', 'tracks': out, 'defaults': {c: list(table['defaults'].get(c, [])) for c in MUSIC_CONTEXTS}}


# Non-positional beds, not catalogue events: never compete with unit or structure voices.
AMBIENCE = ('oga-rubberduck/loop_ambient_01', 'itch-polar34/ambient')


def pack_ambience(out: str, library: str) -> None:
    catalog = json.load(open(LIBRARY_CATALOG))
    allowed = {s['id'] for s in catalog['sources'] if s['shippable'] and s['licence'] == 'CC0'}
    items = {i['id']: i for i in catalog['items']}
    folder = os.path.join(out, 'audio', 'ambience')
    os.makedirs(folder, exist_ok=True)
    for key in AMBIENCE:
        item = items[key]
        if item['source'] not in allowed or not item['loop']:
            raise SystemExit(f'pack.py: not a cleared CC0 loop: {key}')
        src = os.path.join(library, item['path'])
        dst = os.path.join(folder, item['name'] + '.ogg')
        if os.path.exists(src) or not os.path.exists(dst):
            encode(src, dst)


def build(takes_dir: str, out: str, sfx_dir: str | None = None, library: str = DEFAULT_LIBRARY) -> dict:
    synth_table = json.load(open(SYNTH))
    problems: list[str] = []

    events: list[dict] = []
    eva: list[dict] = []
    jobs: list[tuple[str, str]] = []
    voiced: set[str] = set()

    def add(event: str, kind: str, volume: int, want: int) -> bool:
        srcs = takes_of(takes_dir, event)
        if len(srcs) != want:
            problems.append(f'{event}: {len(srcs)} takes, the script has {want}')
        if not srcs:
            return False
        files = []
        for s in srcs:
            name = os.path.basename(s)[:-4] + '.ogg'
            jobs.append((s, os.path.join(out, 'audio', 'voice', name)))
            files.append(f'audio/voice/{name}')
        events.append(sound_event(event, files, kind, volume, **(VOICE_DIE_SOUND if event.endswith('VoiceDie') else {})))
        return True

    for fac in FACTIONS:
        doc = json.load(open(os.path.join(SCRIPTS, f'{fac}.json')))
        side = script.side_of(fac)
        for u in doc['units']:
            name = u['name']
            for k, suffix in KINDS.items():
                lines = u.get(k, [])
                if lines and add(f'{stem(name)}{suffix}', 'sound', 90, len(lines)):
                    voiced.add(name)
        for u in synth_table['units']:
            if u['faction'] != fac:
                continue
            for k, n in synth_table['takes'].items():
                if n and add(f"{stem(u['name'])}{KINDS[k]}", 'sound', 90, n):
                    voiced.add(u['name'])
        for e in EVA_EVENTS:
            lines = doc['eva'].get(e, [])
            dialog = f'Eva{side}_{e}'
            if add(dialog, 'dialog', 100, len(lines)):
                eva_entry = next((x for x in eva if x['id'] == e), None)
                if eva_entry is None:
                    eva_entry = {'id': e, 'priority': 1, 'timeBetweenChecksMs': 0, 'expirationTimeMs': -1, 'sideSounds': []}
                    eva.append(eva_entry)
                eva_entry['sideSounds'].append({'side': side, 'sounds': [dialog]})

    sfx_events = 0
    if sfx_dir:
        import sfx
        sfx_doc = sfx.table(SFX_TABLE)

        def pool_files(pool: str, want: int) -> list[str]:
            srcs = takes_of(sfx_dir, pool)
            if len(srcs) != want:
                problems.append(f'{pool}: {len(srcs)} takes, sfx.json asks for {want}')
            names = []
            for src in srcs:
                name = os.path.basename(src)[:-4] + '.ogg'
                jobs.append((src, os.path.join(out, 'audio', 'sfx', name)))
                names.append(f'audio/sfx/{name}')
            return names

        pools = {k: pool_files(sfx.die_pool(k), sfx_doc['dieTakes']) for k in sfx.DIE_KINDS}
        for u in sfx_doc['units']:
            if u.get('weapon'):
                files = pool_files(f"{stem(u['name'])}Weapon", sfx_doc['weaponTakes'])
                ev = f"{stem(u['name'])}Weapon"
                params = {**WEAPON_SOUND, **WEAPON_OVERRIDES.get(ev, {})}
                events.append(sound_event(ev, files, 'sound', params.pop('volume', 80), **params))
                sfx_events += 1
            if u.get('die'):
                events.append(sound_event(f"{stem(u['name'])}Die", pools[u['die']], 'sound', 90, **DIE_SOUND))
                sfx_events += 1
        if sfx_doc.get('buildingDie'):
            events.append(sound_event('BuildingDie', pools['building'], 'sound', 95, **DIE_SOUND))
            sfx_events += 1
        # structure selects and the interface set (tools/audio/sfx.py writes them from the ruleset and Kenney's interface sounds)
        manifest = json.load(open(os.path.join(sfx_dir, 'manifest.json'))) if os.path.exists(os.path.join(sfx_dir, 'manifest.json')) else []
        for m in manifest:
            if m['recipe'].startswith('hit:'):  # the struck object's own sound: in the world, a couple at once per object type
                events.append(sound_event(m['event'], pool_files(m['event'], m['takes']), 'sound', 80, **HIT_SOUND))
                sfx_events += 1
            elif m['recipe'].startswith('special:'):  # an ability or special weapon, by its ruleset id: heard in the world like a shot
                params = {**WEAPON_SOUND, **SPECIAL_OVERRIDES.get(m['event'], {})}
                events.append(sound_event(m['event'], pool_files(m['event'], m['takes']), 'sound', params.pop('volume', 85), **params))
                sfx_events += 1
            elif m['recipe'].startswith('select:') or m['recipe'] == 'ui':
                ui = m['recipe'] == 'ui'
                events.append(sound_event(m['event'], pool_files(m['event'], m['takes']), 'sound', 75 if ui else 80, **(UI_SOUND if ui else SELECT_SOUND)))
                sfx_events += 1
        for amb in sfx_doc.get('ambience', []):  # the structures' idle loops: one take each
            events.append(ambient_event(amb['event'], pool_files(amb['event'], 1), **LOOP_OVERRIDES.get(amb['event'], {})))
            sfx_events += 1
        if any(m['recipe'].startswith('select:') for m in manifest):  # the generic select: a few structures' takes
            generic = [f for e in events if e['id'] in ('CommandHubSelect', 'CommandBunkerSelect', 'WorkshopSelect') for f in e['files']]
            if generic:
                events.append(sound_event('BuildingSelect', generic, 'sound', 80, **SELECT_SOUND))
                sfx_events += 1
        # the shared events the 2050 game's deaths and hits play by id (the generic look's gen.sound.*, and BuildingDie), mapped to the 2050 pools
        have = {e['id'] for e in events}
        for zh_event, kind in sfx_doc.get('genericEvents', {}).items():
            if kind not in pools:
                problems.append(f'sfx.json genericEvents: {zh_event} names no pool {kind!r}')
                continue
            if zh_event in have:
                problems.append(f'sfx.json genericEvents: {zh_event} is already an event of the pack')
                continue
            impact = kind.startswith('impact')
            events.append(sound_event(zh_event, pools[kind], 'sound', 70 if impact else 90, **({**DIE_SOUND, 'limit': 4} if impact else DIE_SOUND)))
            sfx_events += 1

    # music (docs/skins/2050/music.json): a single track loops, several play as a shuffled playlist (apps/game/src/audio/player.ts)
    music_table = json.load(open(MUSIC_TABLE))
    by_cat = {i['id']: i for i in json.load(open(LIBRARY_CATALOG))['items']}
    music_events, music_tracks, music_problems = music_plan(music_table, list(by_cat.values()), library)
    problems += music_problems
    for src, name in music_tracks:
        if not os.path.exists(src) and not os.path.exists(os.path.join(out, 'audio', 'music', name)):
            problems.append(f'music {name}: neither {src} nor a built file exists')
    for m in music_events:
        events.append(sound_event(m['event'], m['files'], 'sound', 100, **{**MUSIC_SOUND, 'control': ['loop'] if len(m['files']) == 1 else ['random']}))
    music_used: dict[str, list[str]] = {}
    for t in music_table['tracks']:
        music_used.setdefault(t['catalog'].split('/')[0], []).append(t['title'])
    music_doc = None if music_problems else music_meta(music_table, json.load(open(LIBRARY_CATALOG))['items'])

    if problems:
        raise SystemExit('pack.py: not built:\n  ' + '\n  '.join(problems))

    for sub in ('voice', 'sfx', 'music'):
        os.makedirs(os.path.join(out, 'audio', sub), exist_ok=True)
    pack_ambience(out, library)
    # a track with a `cut` is rendered from its library source first (the WAVs wait in a cache folder outside the repo), then encoded like any other
    cuts = {music_file(t, by_cat[t['catalog']]): t['cut'] for t in music_table['tracks'] if 'cut' in t}
    cut_dir = os.path.expanduser('~/Library/Caches/generals-engine/music-cuts')
    if cuts:
        os.makedirs(cut_dir, exist_ok=True)
    ready = []
    for src, name in music_tracks:
        if name in cuts and os.path.exists(src):
            wav = os.path.join(cut_dir, name[:-4] + '.wav')
            cut_music(src, cuts[name], wav, os.path.getmtime(MUSIC_TABLE))
            src = wav
        ready.append((src, name))
    music_tracks = ready
    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as pool:
        list(pool.map(lambda j: encode(*j), jobs))
        measured = list(pool.map(lambda t: (t[1], encode_music(t[0], os.path.join(out, 'audio', 'music', t[1]), music_table['encode'])) if os.path.exists(t[0]) else None, music_tracks))
    for m in filter(None, measured):
        print(f"music {m[0]}: {m[1]['before'][0]} LUFS (peak {m[1]['before'][1]}) -> {m[1]['after'][0]} LUFS (peak {m[1]['after'][1]}), gain {m[1]['gainDb']} dB", file=sys.stderr)
    keep = {os.path.relpath(d, os.path.join(out, 'audio')) for _, d in jobs} | {f'music/{name}' for _, name in music_tracks}
    for sub in ('voice', 'sfx', 'music'):
        for f in os.listdir(os.path.join(out, 'audio', sub)):
            if os.path.join(sub, f) not in keep:
                os.remove(os.path.join(out, 'audio', sub, f))

    events.sort(key=lambda e: e['id'].lower())
    eva.sort(key=lambda e: e['id'].lower())
    audio = {
        'schema': 'gen.audio/0', 'events': events, 'eva': eva, 'misc': [],
        'skin': {},
    }
    with open(os.path.join(out, 'audio', 'events.json'), 'w') as f:
        json.dump(audio, f, indent=1)
        f.write('\n')
    with open(os.path.join(out, 'audio', 'music.json'), 'w') as f:
        json.dump(music_doc, f, indent=1)
        f.write('\n')
    with open(os.path.join(out, 'CREDITS.md'), 'w') as f:
        f.write(credits(sfx_dir, music_used, music_table['credits']))
    pack = {'schema': 'gen.pack/0', 'id': 'u2050.audio', 'kind': 'skin', 'version': '0.1.0', 'dependencies': [],
            'generator': {'name': 'tools/audio/pack.py (Qwen3-TTS design + clone takes, synth unmanned voices, procedural + CC0 weapon and death sounds, Ogg Opus)', 'version': '0.2.0'}}
    with open(os.path.join(out, 'pack.json'), 'w') as f:
        json.dump(pack, f, indent=2)
        f.write('\n')
    return {'events': len(events), 'eva': len(eva), 'files': len(jobs), 'units': len(voiced), 'sfxEvents': sfx_events}


# the sound library packs the weapon takes may draw on (tools/audio/sfx.py POOLS, docs/licensing.md), by folder under the sound library
LIBRARY_CREDITS = {
    'oga-firearms': ('The Free Firearm Sound Library', 'Ben Jaszczak, Brian Nelson, Kevin Heras and Matthew Nanney', 'CC0 1.0',
                     'https://opengameart.org/content/the-free-firearm-sound-library'),
    'itch-lentikula-weapons': ('Sci-Fi Weapon Shots SFX', 'Lentikula', 'CC0 1.0', 'https://lentikula.itch.io/sci-fi-weapon-shots-sfx-freecc0'),
    'oga-jc-scifi-vol1': ('Sci-Fi Pack Vol 1', 'JC Sounds', 'CC BY 4.0', 'https://opengameart.org/content/jc-sounds-sci-fi-pack-vol-1'),
    'itch-heltonyan-mecha': ('Retro Mecha SFX', 'Helton Yan', 'CC BY 4.0', 'https://heltonyan.itch.io/retro-mecha-sfx'),
    'kenney': ('Sci-fi Sounds, Impact Sounds, Interface Sounds and UI Audio', 'Kenney (kenney.nl)', 'CC0 1.0', 'https://kenney.nl/assets'),
    'oga-rocket': ('Missile sound', 'mikeask', 'CC0 1.0', 'https://opengameart.org/content/missile-sound'),
}


def credits(sfx_dir: str | None, music_used: dict[str, list[str]] | None = None, music_credits: dict[str, dict] | None = None) -> str:
    """CREDITS.md of the pack: whose recordings are inside which weapon sounds, and under what licence. CC BY sources must be credited
    wherever the pack is shipped; the CC0 ones are credited because they are owed it."""
    used: dict[str, list[str]] = {}
    if sfx_dir and os.path.exists(os.path.join(sfx_dir, 'manifest.json')):
        for m in json.load(open(os.path.join(sfx_dir, 'manifest.json'))):
            for rec in m.get('recordings', []):
                used.setdefault(rec.split('/')[0], []).append(m['event'])
    lines = ['# Credits: the 2050 audio pack', '',
             'Voices: original lines (docs/skins/2050/voice), designed and cloned with Qwen3-TTS (Apache-2.0). Unmanned units\' voices, and the',
             'synthesised layers of every weapon and death sound: procedural, tools/audio/synth.py and tools/audio/sfx.py.', '',
             'Weapon and death sounds also carry recordings from these open-licence packs (a weapon event lists the units whose sound uses it):', '']
    for folder in sorted(used):
        if folder not in LIBRARY_CREDITS:  # a recording whose licence the pack cannot state does not ship
            raise SystemExit(f'pack.py: not built: {folder} has no entry in LIBRARY_CREDITS (used by {", ".join(sorted(set(used[folder])))})')
        name, author, lic, url = LIBRARY_CREDITS[folder]
        what = ', '.join(sorted(set(used[folder])))
        lines.append(f'- **{name}** by {author}, {lic}, {url}: {what}')
    if music_used:
        lines += ['', 'Music, played as recorded (encoded to Ogg Opus and brought to one loudness):', '']
        for folder in sorted(music_used):
            c = (music_credits or {})[folder]
            line = f"- **{c['album']}** by {c.get('byline', c['artist'])}, {c['licence']}, {c['sourceUrl']}: {', '.join(sorted(set(music_used[folder])))}"
            lines.append(line + (f". {c['credit']}" if c.get('credit') else ''))
    lines += ['', 'Map ambience (CC0 1.0, encoded to mono Ogg Opus):', '',
              '- loop_ambient_01 by rubberduck: https://opengameart.org/content/50-cc0-sci-fi-sfx',
              '- ambient by Polar_34: https://polar-34.itch.io/futuristic-sfx']
    lines += ['', 'Licences: CC0 1.0 https://creativecommons.org/publicdomain/zero/1.0/ · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ '
              '(changes made: trimmed, re-pitched and mixed with synthesised layers).', '']
    return '\n'.join(lines)


def main() -> None:
    ap = argparse.ArgumentParser(description="Build the 2050 skin audio pack")
    ap.add_argument('takes')
    ap.add_argument('out')
    ap.add_argument('--sfx', default='', help='weapon and death takes (tools/audio/sfx.py output); omitted, the pack keeps Zero Hour\'s')
    ap.add_argument('--library', default=DEFAULT_LIBRARY, help="the folder the sound library catalogue's item paths are relative to (the music tracks are read from it)")
    a = ap.parse_args()
    print(json.dumps(build(os.path.expanduser(a.takes), a.out, os.path.expanduser(a.sfx) if a.sfx else None, os.path.expanduser(a.library))))


if __name__ == '__main__':
    main()
