"""The 2050 sound pilot: a few events per route (Synth, AI, Voice, Lib, Mix) to judge the recipe before the bulk run.

    infisical run --env=dev --projectId <id> -- python3 tools/audio/pilot.py <out dir> [--only synth,ai,voice,lib] [--library <dir>]

Writes <out>/<Event>/<Event>_<n>.wav and <out>/manifest.json (event, take, route, and the prompt, voice or source file it came from).
Library and Mix items take their recordings from --library (an unpacked Sonniss GDC bundle); a missing file is reported and skipped.
Generated takes that already exist are kept, so a re-run only pays for what is missing.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import eleven  # noqa: E402
import fish  # noqa: E402
import lines  # noqa: E402
import local  # noqa: E402
import post  # noqa: E402
import synth  # noqa: E402
import verify  # noqa: E402

# Voices on the account (GET /v2/voices), chosen per faction from the voice direction.
V = {
    'argent_soldier': 'pNInz6obpgDQGcFmaJgB',  # Adam, firm
    'argent_eva': 'Xb7hH8MSUJpSbSDYk0k2',      # Alice, clear
    'kiln_a': 'SOYHLrjzK2X1ezoPC6cr',          # Harry, fierce
    'kiln_b': 'N2lVS1w4EtoT3dr4eOWO',          # Callum, husky
    'kiln_eva': 'onwK4e9ZLuTAKqWW03F9',        # Daniel, formal broadcaster
    'fray_soldier': 'iP95p4xoKVk53GoZ742B',    # Chris, casual
    'fray_eva': 'IKne3meq5aSn9XLyUdCD',        # Charlie, energetic
}

SYNTH = [
    ('LumenWeapon', 'twin_laser', [11, 12]),
    ('GlareWeapon', 'heavy_laser', [21, 22]),
    ('SwarmDroneWeapon', 'swarm_zap', [31, 32, 33]),
    ('KiteVoiceSelect', 'drone_chirp', [41, 42]),
]

AI = [
    ('SweeperNaniteSpray', 'Fine pressurised mist spray with a glittering metallic shimmer, sci-fi nanite cloud, no music', 3.0),
    ('MireCorrosiveFog', 'Wet corrosive acid fog spraying from a nozzle, bubbling sizzle, hissing, no music', 3.0),
    ('TickDetonation', 'Small robot bomb detonating, sharp explosion with metal shrapnel scattering, short tail', 2.0),
    ('ThresherWeapon', 'Rotary railgun spinning up and firing a fast electric burst, futuristic heavy weapon, short', 3.0),
    ('SabreWeaponAI', 'Futuristic tank coilgun shot: capacitor whine then a huge electric crack and cannon boom, outdoors', 2.0),
    ('PartisanWeaponAI', 'Worn assault rifle firing a short rattling automatic burst outdoors, gritty', 1.5),
]

# Every line is original: none may copy or closely paraphrase Zero Hour's dialog (solar.io, 2026-10-20). `lines.py` checks them against the
# transcribed Zero Hour reference before anything is generated.
VOICE = [
    # (event, take, faction treatment, [voice ids played together], text)
    ('WardenVoiceSelect', 1, 'argent_radio', ['argent_soldier'], "Frame's warm. Go ahead."),
    ('WardenVoiceMove', 1, 'argent_radio', ['argent_soldier'], 'Rerouting. Eyes up.'),
    ('WardenVoiceAttack', 1, 'argent_radio', ['argent_soldier'], 'Painting target. Sending rounds.'),
    ('LevyVoiceSelect', 1, 'kiln_radio', ['kiln_a', 'kiln_b'], '[shouting] Second line, present!'),
    ('LevyVoiceMove', 1, 'kiln_radio', ['kiln_a', 'kiln_b'], '[shouting] Shoulder to shoulder, march!'),
    ('LevyVoiceAttack', 1, 'kiln_radio', ['kiln_a', 'kiln_b'], '[shouting] Hold the line and pour it on!'),
    ('PartisanVoiceSelect', 1, 'fray_radio', ['fray_soldier'], "Talk to me, I'm listening."),
    ('PartisanVoiceMove', 1, 'fray_radio', ['fray_soldier'], 'Taking the back alleys.'),
    ('PartisanVoiceAttack', 1, 'fray_radio', ['fray_soldier'], '[excited] Make some noise!'),
    ('EvaArgent_BaseUnderAttack', 1, 'argent_eva', ['argent_eva'], 'Alert. Hostile fire on the home grid.'),
    ('EvaKiln_BaseUnderAttack', 1, 'kiln_eva', ['kiln_eva'], '[stern] Enemy forces are striking our compound. Repel them!'),
    ('EvaFray_BaseUnderAttack', 1, 'fray_eva', ['fray_eva'], '[urgent] Heads up, they found the hideout!'),
]

# Library picks: paths relative to --library (the unpacked Sonniss GDC 2019 bundle, one folder per vendor pack).
HOW = 'Airborne Sound - Battlefield Howitzers/Howitzer,M101,'
BZ = 'BlueZone - District 10 Mothership Sound Effects/Bluezone_BC0244_'
LIB: list[tuple[str, int, str]] = [
    ('EmberWeapon', 1, HOW + 'C1,105 mm,Distant,Right Side,Shot,Pound,Thick.wav'),
    ('EmberWeapon', 2, HOW + 'C3,105 mm,Medium Distant,Right Side,Shot,Firm,Heavy,EQ Version,Soft Attack.wav'),
]
# Mix: layers of (library path or 'synth:<recipe>@<seed>', delay ms, gain). A coilgun's body and crack land when its charge (374 / 281 ms) ends.
MIX: list[tuple[str, int, list[tuple[str, int, float]]]] = [
    ('SabreWeapon', 1, [('synth:coil_charge@51', 0, 0.6), ('synth:coil_crack@52', 374, 1.0), (HOW + 'C3,105 mm,Distant,Right Side,Shot,Explode,Crack,Sweetener.wav', 374, 1.0)]),
    ('SabreWeapon', 2, [('synth:coil_charge@53', 0, 0.6), ('synth:coil_crack@54', 281, 1.0), (HOW + 'C1,105 mm,Distant,Right Side,Shot,Pound,Thick.wav', 281, 0.9)]),
    ('BuildingDie', 1, [(BZ + 'explosion_009_01.wav', 0, 1.0), (BZ + 'debris_011.wav', 180, 0.8), ('344 Audio - Low Frequency Elements/Explosive Hit 10 Filtered, Low End.wav', 0, 0.8)]),
    ('DiePoolVehicleHeavy', 1, [(BZ + 'explosion_009_01.wav', 0, 0.9), ('BlueZone - Heavy Metal Impact Sound Effects/Bluezone_BC0251_heavy_metal_impact_large_tank_01_03.wav', 60, 0.8)]),
]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--only', default='synth,ai,voice,lib')
    ap.add_argument('--library', default='')
    ap.add_argument('--engine', default='eleven', choices=['eleven', 'fish', 'local', 'kokoro', 'qwen', 'qwen-design', 'chatterbox-x', 'qwen-clone'], help='voice engine; fish uses fish_voices.json, local uses Chatterbox and local_voices.json')
    ap.add_argument('--tries', type=int, default=4, help='local engine: most takes per line before keeping the best')
    ap.add_argument('--reference', default='', help="Zero Hour's transcribed lines (TSV); required for the voice route")
    a = ap.parse_args()
    only = set(a.only.split(','))
    os.makedirs(a.out, exist_ok=True)
    mpath = os.path.join(a.out, 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else []
    have = {(m['event'], m['take']) for m in manifest}

    def path(event: str, take: int, ext: str = 'wav') -> str:
        os.makedirs(os.path.join(a.out, event), exist_ok=True)
        return os.path.join(a.out, event, f'{event}_{take}.{ext}')

    def add(entry: dict) -> None:
        manifest.append(entry)
        have.add((entry['event'], entry['take']))
        json.dump(manifest, open(mpath, 'w'), indent=1)
        print(entry['route'], entry['event'], entry['take'], flush=True)

    if 'synth' in only:
        for event, recipe, seeds in SYNTH:
            for take, seed in enumerate(seeds, 1):
                if (event, take) in have:
                    continue
                synth.write_wav(path(event, take), synth.render(recipe, seed))
                add({'event': event, 'take': take, 'route': 'Synth', 'recipe': recipe, 'seed': seed})

    if 'ai' in only:
        for event, prompt, seconds in AI:
            if (event, 1) in have:
                continue
            raw = path(event, 1, 'raw.wav')
            if not os.path.exists(raw):
                eleven.sfx(prompt, seconds, raw)
            post.peak(raw, path(event, 1))
            add({'event': event, 'take': 1, 'route': 'AI', 'prompt': prompt, 'seconds': seconds})

    if 'voice' in only:
        if not a.reference:
            sys.exit('the voice route needs --reference: every line is checked against Zero Hour before it is spoken')
        checker = lines.Checker(lines.load_reference(a.reference))
        engine_ids = {}
        if a.engine == 'local':
            engine_ids = {k: v['slug'] for k, v in local.cast().items()}
        if a.engine == 'kokoro':
            engine_ids = local.kokoro_cast()
        if a.engine in ('qwen', 'qwen-design', 'chatterbox-x', 'qwen-clone'):
            engine_ids = {k: k for k in local.cast()}
        if a.engine == 'fish':
            with open(os.path.join(os.path.dirname(__file__), 'fish_voices.json')) as f:
                engine_ids = {k: v['id'] for k, v in json.load(f).items()}
        clashes = [(e, text, c) for e, _, _, _, text in VOICE if (c := checker.clash(text))]
        for e, text, (why, zh) in clashes:
            print(f'too close to Zero Hour: {e} "{text}" ~ "{zh}" ({why})', file=sys.stderr)
        if clashes:
            sys.exit(1)
        checks: list[tuple] = []
        for event, take, treatment, voices, text in VOICE:
            if (event, take) in have:
                continue
            raws = []
            for i, v in enumerate(voices):
                voice_id = engine_ids[v] if a.engine != 'eleven' else V[v]
                key = hashlib.sha1(f'{a.engine}|{voice_id}|{text}'.encode()).hexdigest()[:10]
                raw = path(event, take, f'raw{i}.{key}.wav')
                speak = {'fish': fish.tts, 'local': local.tts, 'kokoro': local.kokoro_tts, 'qwen': local.qwen_tts,
                         'qwen-design': local.qwen_design_tts, 'chatterbox-x': local.chatterbox_x_tts,
                         'qwen-clone': local.qwen_clone_tts}.get(a.engine, eleven.tts)
                if not os.path.exists(raw):  # a re-run re-treats a line without paying for it again; a rewritten line is a new file
                    if a.engine in ('local', 'kokoro', 'qwen', 'qwen-design', 'chatterbox-x', 'qwen-clone'):  # free, and local models slur the odd line: retake until the words match
                        checks.append((event, *verify.speak_checked(speak, voice_id, text, raw, tries=a.tries,
                                                                     accept=(lambda p, k=voice_id: local.in_band(p, k)) if a.engine == 'qwen-clone' else None)))
                    else:
                        speak(voice_id, text, raw)
                raws.append(raw)
            dry = raws[0]
            if len(raws) > 1:
                dry = path(event, take, 'duo.wav')
                aligned = [r[:-4] + '.aligned.wav' for r in raws]
                post.align(raws, aligned)
                post.mix(aligned, dry, delays_ms=[0, 35], gains=[1.0, 0.85])
            out = path(event, take)
            if treatment == 'argent_radio':
                wet = path(event, take, 'wet.wav')
                post.treat(dry, wet, treatment)
                chirp = path(event, take, 'chirp.wav')
                synth.write_wav(chirp, synth.render('swarm_zap', take + 900), peak_db=-14)
                post.append(wet, chirp, out)
            else:
                post.treat(dry, out, treatment)
            add({'event': event, 'take': take, 'route': 'Voice', 'engine': a.engine, 'voices': voices, 'text': text, 'treatment': treatment})
        for event, sc, heard, used in checks:
            print(f'  {event}: heard "{heard}" (match {sc:.2f}, {used} takes)' + ('' if sc >= verify.MATCH else '  <- below match, listen to it'))

    if 'lib' in only and a.library:
        for event, take, rel in LIB:
            if (event, take) in have:
                continue
            src = os.path.join(a.library, rel)
            if not os.path.exists(src):
                print('missing', rel, file=sys.stderr)
                continue
            raw = path(event, take, 'raw.wav')
            eleven.to_wav(src, raw)
            post.trim_start(raw, path(event, take))
            add({'event': event, 'take': take, 'route': 'Lib', 'source': rel})
        for event, take, layers in MIX:
            if (event, take) in have:
                continue
            srcs, delays, gains = [], [], []
            for i, (src, delay, gain) in enumerate(layers):
                if src.startswith('synth:'):
                    recipe, seed = src[6:].split('@')
                    p = path(event, take, f'layer{i}.wav')
                    synth.write_wav(p, synth.render(recipe, int(seed)))
                    src = p
                else:
                    raw = path(event, take, f'layer{i}.raw.wav')
                    p = path(event, take, f'layer{i}.wav')
                    eleven.to_wav(os.path.join(a.library, src), raw)
                    post.trim_start(raw, p)
                    src = p
                srcs.append(src)
                delays.append(delay)
                gains.append(gain)
            mixed = path(event, take, 'mix.wav')
            post.mix(srcs, mixed, delays_ms=delays, gains=gains)
            post.peak(mixed, path(event, take))
            add({'event': event, 'take': take, 'route': 'Mix', 'layers': layers})


if __name__ == '__main__':
    main()
