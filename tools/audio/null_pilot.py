"""Null Directive audition takes (2026-10-26 pilot): the same script in three machine voices, and a few sound recipes.

    python3 tools/audio/null_pilot.py voices <out dir> [--tries 4]     # speak docs/skins/2050/voice/null.json once, treat it three ways
    python3 tools/audio/null_pilot.py sfx <out dir>                    # render the weapon, structure, unit and shared sounds
    python3 tools/audio/null_pilot.py report <out dir>                 # centroid / >3 kHz numbers for the sounds, as the review notes

Writes <out>/voices/<A|B|C>/<Event>_<take>.wav, <out>/sfx/<Name>_<take>.wav and manifest.json files beside them. Treatment A is the Qwen3-TTS
take with light filters (machine.A_FILTER), B the same take through `machine.heavy`, C the same take as the modulator of
`machine.vocode`. A take is kept when whisper hears at least ACCEPT of the script in ALL THREE treatments; otherwise it is spoken again (up
to --tries) and the best attempt, by its worst treatment, is kept with its scores recorded. Everything here is original or open-licence.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import machine  # noqa: E402
import post  # noqa: E402
import script  # noqa: E402
import sfx  # noqa: E402
import synth  # noqa: E402

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '../..'))
SCRIPT = os.path.join(ROOT, 'docs/skins/2050/voice/null.json')
ACCEPT = 0.90  # whisper word accuracy a take must reach in every treatment
TREATMENTS = {'A': 'plain', 'B': 'machine', 'C': 'vocoder'}
HOMOPHONES = {'might': 'mite', 'tot': 'tote'}  # whisper writes the unit's name as the common word it sounds like (verify.SPELLING does the same for 'Bloc')
PROMPT = 'Null Directive, Stalker, Ripper, Mite, Tote, Packet, Core, hack, directive, initialised.'
RATE = synth.RATE
LEVEL_DB = -21.0  # RMS every treatment is brought to, so the three can be compared at one volume


# ---------- voices ----------

def level(x: np.ndarray, rms_db: float = LEVEL_DB, ceiling: float = 0.89) -> np.ndarray:
    """RMS-matched (over the sounding part), then limited so the peak stays under `ceiling`."""
    live = x[np.abs(x) > 0.05 * (np.abs(x).max() or 1.0)]
    rms = float(np.sqrt(np.mean(live ** 2))) if live.size else 1.0
    y = x * (10 ** (rms_db / 20) / (rms or 1.0))
    peak = np.abs(y).max()
    return y if peak <= ceiling else y * (ceiling / peak)


def treat(raw: str, outs: dict[str, str]) -> None:
    """The three treatments of one spoken take, written to outs['A'|'B'|'C']."""
    with tempfile.TemporaryDirectory() as d:
        trimmed = os.path.join(d, 'trim.wav')
        post.trim(raw, trimmed)
        post._run(['-i', trimmed, '-af', machine.A_FILTER, '-ar', '48000', '-ac', '1', os.path.join(d, 'a.wav')])
        a = machine.load(os.path.join(d, 'a.wav'))
        dry = machine.load(trimmed)
    synth.write_wav(outs['A'], level(a), peak_db=-1.0)
    synth.write_wav(outs['B'], level(machine.heavy(dry)), peak_db=-1.0)
    synth.write_wav(outs['C'], level(machine.vocode(dry)), peak_db=-1.0)


def vocoded(raw: str, out: str) -> None:
    """Treatment C alone, the one chosen for the faction (2026-10-31): `script.py`'s `null_vocoder` lines."""
    with tempfile.TemporaryDirectory() as d:
        trimmed = os.path.join(d, 'trim.wav')
        post.trim(raw, trimmed)
        dry = machine.load(trimmed)
    synth.write_wav(out, level(machine.vocode(dry)), peak_db=-1.0)


def heard_vocoded(raw: str, text: str) -> str:
    """What whisper hears in a spoken take once vocoded, with the unit names' homophones put back."""
    import verify
    with tempfile.TemporaryDirectory() as d:
        wet = os.path.join(d, 'wet.wav')
        vocoded(raw, wet)
        return hear_as_script(verify.transcribe(wet, PROMPT), text)


def spectral_centroid(x: np.ndarray) -> float:
    p = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    return float((f * p).sum() / (p.sum() or 1.0))


def high_share(x: np.ndarray, above: float = 3000.0) -> float:
    """Share of the take's power above `above` Hz."""
    p = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    return float(p[f >= above].sum() / (p.sum() or 1.0))


def pitch_hz(path: str, gate: float = 0.3) -> float:
    """Median pitch of a take by autocorrelation, with a looser voicing gate (0.3) than expressive.typical_pitch (0.6): ring modulation and a
    bit crush weaken the periodicity the strict gate wants, and the strict one then finds no voiced frame at all (NaN) in treatment B."""
    import expressive
    x, rate = expressive.load(path)
    n, hop = int(expressive.FRAME * rate), int(expressive.HOP * rate)
    lo, hi = int(rate / 500), int(rate / 60)
    f = []
    for start in range(0, len(x) - n, hop):
        frame = x[start:start + n] * np.hanning(n)
        if float(np.dot(frame, frame)) < 1e-5:
            continue
        ac = np.correlate(frame, frame, 'full')[n - 1:]
        ac /= ac[0]
        lag = lo + int(np.argmax(ac[lo:hi]))
        if ac[lag] > gate:
            f.append(rate / lag)
    return float(np.median(f)) if len(f) > 5 else float('nan')


def measure_takes(out: str) -> None:
    """Refresh the pitch / centroid / length numbers in voices/manifest.json from the WAVs on disk."""
    path = os.path.join(out, 'voices', 'manifest.json')
    with open(path) as f:
        manifest = json.load(f)
    for m in manifest:
        for t in TREATMENTS:
            wav = os.path.join(out, 'voices', t, f"{m['event']}_{m['take']}.wav")
            x = machine.load(wav)
            m['measure'][t] = dict(pitchHz=round(pitch_hz(wav), 1), centroidHz=round(spectral_centroid(x)), seconds=round(len(x) / RATE, 2))
    with open(path, 'w') as f:
        json.dump(manifest, f, indent=1)


def hear_as_script(heard: str, text: str) -> str:
    """What whisper heard, with a homophone put back where the script has the name it stands for."""
    import re
    for wrong, right in HOMOPHONES.items():
        if right in text.lower().split() or right + '.' in text.lower().split():
            heard = re.sub(rf'\b{wrong}\b', right, heard, flags=re.I)
    return heard


def voices(out: str, tries: int, reuse_raw: bool = False, redo: tuple[str, ...] = ()) -> list[dict]:
    import expressive
    import local
    import verify
    ls, problems = script.load(SCRIPT)
    if problems:
        raise SystemExit('\n'.join(problems))
    manifest = []
    for t in TREATMENTS:
        os.makedirs(os.path.join(out, 'voices', t), exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for ln in ls:
            key = ln.cast[0]
            name = f'{ln.event}_{ln.take}'
            finals = {t: os.path.join(out, 'voices', t, f'{name}.wav') for t in TREATMENTS}
            best = None
            kept = os.path.join(out, 'raw', f'{name}.wav')
            reuse = reuse_raw and os.path.exists(kept) and name not in redo  # re-treat the spoken take, do not speak it again
            for attempt in range(1, 2 if reuse else tries + 1):
                raw = os.path.join(tmp, 'raw.wav')
                if reuse:
                    shutil.copyfile(kept, raw)
                else:
                    local.qwen_clone_tts(key, ln.text, raw)
                tries_out = {t: os.path.join(tmp, f'{t}.wav') for t in TREATMENTS}
                treat(raw, tries_out)
                heard = {t: verify.transcribe(p, PROMPT) for t, p in tries_out.items()}
                scores = {t: round(verify.score(hear_as_script(heard[t], ln.text), ln.text), 3) for t in TREATMENTS}
                in_band = bool(local.line_in_band(raw, key))
                rank = min(scores.values()) - (0 if in_band else 1.0)
                if best is None or rank > best['rank']:
                    for t in TREATMENTS:
                        shutil.copyfile(tries_out[t], finals[t])
                    best = dict(rank=rank, scores=scores, heard=heard, takes=attempt, inBand=in_band)
                    if not reuse:
                        os.makedirs(os.path.dirname(kept), exist_ok=True)
                        shutil.copyfile(raw, kept)
                if best['rank'] >= ACCEPT:
                    break
            row = dict(event=ln.event, take=ln.take, text=ln.text, cast=key, **{k: best[k] for k in ('scores', 'heard', 'takes', 'inBand')})
            row['measure'] = {}
            for t, path in finals.items():
                x = machine.load(path)
                row['measure'][t] = dict(pitchHz=round(pitch_hz(path), 1), centroidHz=round(spectral_centroid(x)), seconds=round(len(x) / RATE, 2))
            manifest.append(row)
            print(name, row['scores'], row['takes'], flush=True)
    with open(os.path.join(out, 'voices', 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
    return manifest


# ---------- sounds ----------
def _tone(f: float | np.ndarray, seconds: float, shape: str = 'sine', harmonics: int = 1) -> np.ndarray:
    t = np.arange(sfx.n(seconds)) / RATE
    ph = 2 * np.pi * (np.cumsum(np.full(len(t), f)) / RATE if np.isscalar(f) else np.cumsum(f) / RATE)
    if shape == 'square':
        return np.sign(np.sin(ph))
    return sum(np.sin(h * ph) / h for h in range(1, harmonics + 1))


_clicks = sfx.clicks  # the recipes moved into sfx.py with the combat sounds (2026-10-26)


def stalker_rifle(seed: int, take: int) -> np.ndarray:
    """A short auto burst on the pack's rifle recipes: a different gun per take (the AK-47 and a carbine recording, CC0)."""
    return sfx.render_weapon(('rifle_auto', 'carbine')[take - 1], seed, slot=(0, 1)[take - 1])


def packet_rocket(seed: int, take: int) -> np.ndarray:
    """The Interceptor's rocket (solar.io's favourite: thruster + a pass-by that swells and recedes), one small rocket, a little higher and shorter;
    take 2 adds the reload, two latch clacks and a servo whine a half second after the motor dies."""
    rng = np.random.default_rng(seed)
    v = sfx.rocket_voice(1.06, seconds=1.4, start=1.0, jet=0.95, bed=0.8, ig=1.1, air=0.2)
    body = sfx.launch_body(v, rng)
    if body is None:
        raise SystemExit('the sound library is not here (GEN_SOUND_LIBRARY)')
    beep = np.sin(2 * np.pi * v['beep'] * np.arange(sfx.n(0.05)) / RATE) * sfx.env(sfx.n(0.05), 0.002, 0.02)
    length = 0.1 + len(body) / RATE + (1.3 if take == 2 else 0.1)
    layers = [(sfx.ignition(rng, v['ig']), 0.1, 0.8), (body, 0.1, 1.0), (beep, 0, 0.15), (beep, 0.07, 0.15)]
    if take == 2:
        at = 0.1 + len(body) / RATE + 0.35
        clack = sfx.kenney('impactMetal_light_*.ogg', 2)
        whine = sfx.band(_tone(np.linspace(380, 1100, sfx.n(0.28)), 0.28, harmonics=3), lo=300, hi=3000) * sfx.env(sfx.n(0.28), 0.04, 0.2) * 0.25
        layers += [(whine, at, 1.0)] + ([] if clack is None else [(sfx.head(clack, 0.12), at + 0.3, 0.8), (sfx.head(clack, 0.1), at + 0.45, 0.6)])
    return sfx.fit(sfx.mix(length, *layers), 3.2)


saw_whine = sfx.saw_whine


def ripper_saw(seed: int, take: int) -> np.ndarray:
    """A saw arm biting: the blade's whine bending up as it speeds, a heavy metal bite, then a grinding scrape and sparks."""
    rng = np.random.default_rng(seed)
    length = 1.0
    whine = saw_whine(rng, 0.7, 900 * (1 + 0.2 * (take - 1)), 640, grit_gain=1.6, tone_gain=0.45)
    bite = sfx.kenney('impactMetal_heavy_*.ogg', take + 1)
    t = np.arange(sfx.n(0.6)) / RATE
    scrape = sfx.band(sfx.noise(rng, 0.6), lo=1200, hi=6500) * sfx.env(len(t), 0.02, 0.3) * (0.6 + 0.4 * np.sign(np.sin(2 * np.pi * 52 * t)))
    layers = [(whine * sfx.env(len(whine), 0.03, 0.6), 0.0, 0.9), (scrape, 0.2, 1.0), (_clicks(rng, 14, 0.7, 2500, 8000, density=0.8), 0.25, 0.4),
              (sfx.sweep_low(rng, 170, 60, 0.2, 0.05), 0.2, 0.7)]
    if bite is not None:
        layers.append((sfx.head(bite, 0.5), 0.2, 0.75))
    return sfx.fit(sfx.mix(length, *layers), 1.2)


loopify = sfx.loopify


def assembler_loop(seed: int, take: int) -> np.ndarray:
    """A short build loop: a drill's buzz under two saw passes, welding sparks and two taps, with its end crossfaded into its start."""
    rng = np.random.default_rng(seed)
    loop, cf = 2.4, 0.18
    total = loop + cf
    t = np.arange(sfx.n(total)) / RATE
    f_drill = 96 * (1 + 0.07 * (take - 1))
    drill = _tone(f_drill, total, harmonics=18) * (0.72 + 0.28 * np.sin(2 * np.pi * 6.5 * t))
    drill = sfx.band(drill, lo=160, hi=2600) / 5
    layers = [(drill, 0, 0.55), (saw_whine(rng, 0.55, 780, 620), 0.25, 0.5), (saw_whine(rng, 0.5, 840, 660), 1.45, 0.5),
              (_clicks(rng, 45, total, 2200, 7500, density=0.6), 0, 0.35)]
    for at in (0.95, 2.05):
        tap = sfx.kenney('impactMining_*.ogg', take + int(at))
        if tap is not None:
            layers.append((sfx.head(tap, 0.25), at, 0.55))
    return loopify(sfx.mix(total, *layers), loop, cf)


def mite_step(seed: int, take: int) -> np.ndarray:
    """Eight thin legs on a hard floor: two interleaved ticks (a bright tap and a duller touchdown) in an uneven rhythm over a faint servo."""
    rng = np.random.default_rng(seed)
    length = 0.6
    out = np.zeros(sfx.n(length))
    at = 0.01
    for i in range(10 + 2 * (take - 1)):
        tap = sfx.band(sfx.noise(rng, 0.005), lo=3200, hi=9500) * sfx.env(sfx.n(0.005), 0.0002, 0.0012)
        down = sfx.band(sfx.noise(rng, 0.008), lo=700, hi=2200) * sfx.env(sfx.n(0.008), 0.0004, 0.002) * 0.5
        for x, dt, g in ((tap, 0, 1.0), (down, 0.012, 1.0)):
            j = sfx.n(at + dt)
            if j + len(x) < len(out):
                out[j:j + len(x)] += g * rng.uniform(0.55, 1.0) * x
        at += rng.choice([0.032, 0.05, 0.04, 0.063])
        if at > length - 0.05:
            break
    t = np.arange(len(out)) / RATE
    servo = sfx.band(sfx.noise(rng, length), lo=3500, hi=7500) * (0.5 + 0.5 * np.sin(2 * np.pi * 68 * t)) * sfx.env(len(out), 0.05, 0.3) * 0.05
    return sfx.fit(out + servo, 0.7)


def sentinel_shot(seed: int, take: int) -> np.ndarray:
    """A turret's shot: a servo clunk as it settles, then a cannon-family (take 1, light cannon) or rail (take 2) report."""
    clunk = sfx.kenney('impactMetal_heavy_*.ogg', 6 + take)
    shot = sfx.render_weapon(('cannon_light', 'rail_rifle_loud')[take - 1], seed, slot=2)
    layers = [(shot, 0.08, 1.0)]
    if clunk is not None:
        layers.append((sfx.head(clunk, 0.2) * 0.5, 0.0, 0.5))
    return sfx.fit(sfx.mix(len(shot) / RATE + 0.2, *layers), 2.2)


def reactor_select(seed: int, take: int) -> np.ndarray:
    """A reactor waking: a mains hum (50 Hz and its harmonics, slightly detuned so it beats) with a rising coolant whine, a crack of arc at
    the start and a small recorded engine (Kenney, CC0) under it."""
    rng = np.random.default_rng(seed)
    length = 1.2
    t = np.arange(sfx.n(length)) / RATE
    f = 50.0 * (1 + 0.05 * (take - 1))
    hum = (0.5 * np.sin(2 * np.pi * f * t) + 0.9 * np.sin(2 * np.pi * (2 * f + 0.7) * t) + 0.8 * np.sin(2 * np.pi * 3 * f * t) + 0.6 * np.sin(2 * np.pi * 5 * f * t)
           + 0.4 * np.sin(2 * np.pi * 8 * f * t))
    hum *= sfx.env(len(t), 0.08, 0.8) / 2
    whine = np.sin(synth._sweep(620, 1250, length, curve=-2)) * sfx.env(len(t), 0.2, 0.5) * 0.22 * (0.7 + 0.3 * np.sin(2 * np.pi * 9 * t))
    arc = sfx.band(sfx.noise(rng, 0.05), lo=1800, hi=7000) * sfx.env(sfx.n(0.05), 0.0004, 0.012)
    layers = [(hum, 0, 0.8), (whine, 0, 1.0), (arc, 0, 0.5)]
    layers.append((sfx.band(sfx.noise(rng, length), lo=900, hi=3000) * sfx.env(len(t), 0.3, 0.5) * 0.06, 0, 1.0))  # coolant hiss
    layers.append((sfx.band(sfx.noise(rng, length), lo=60, hi=420) * (0.8 + 0.2 * np.sin(2 * np.pi * 11 * t)) * sfx.env(len(t), 0.1, 0.9) * 0.9, 0, 1.0))  # a generator's rumble
    eng = sfx.kenney('spaceEngineLow_*.ogg', take)
    if eng is not None:
        layers.append((sfx.head(eng, 1.0) * sfx.env(sfx.n(1.0), 0.1, 0.5), 0.0, 0.45))
    return sfx.fit(sfx.mix(length, *layers), 1.3)


# The hack, Firewall and mode sounds were promoted into tools/audio/sfx.py (2026-10-27, shared and faction-neutral); these keep the audition's (seed, take) entry points.
def hack_launch(seed: int, take: int) -> np.ndarray:
    return sfx.hack_launch(np.random.default_rng(seed), take)


def hack_incoming(seed: int, take: int) -> np.ndarray:
    return sfx.hack_incoming(np.random.default_rng(seed), take)


def firewall(seed: int, take: int) -> np.ndarray:
    """Take 1, upgrade; take 2, the blocked clang (the pilot's own, not in the pack)."""
    return sfx.firewall(np.random.default_rng(seed), 1, blocked=take == 2)


def mode_pick(seed: int, take: int) -> np.ndarray:
    """Take 1, Defensive; take 2, Aggressive."""
    return sfx.mode_pick(np.random.default_rng(seed), 1, aggressive=take == 2)


SOUNDS = {  # name -> (recipe, takes, base seed, kind note)
    'StalkerRifle': (stalker_rifle, 2, 3100), 'PacketRocket': (packet_rocket, 2, 3200), 'RipperSaw': (ripper_saw, 2, 3300),
    'AssemblerBuildLoop': (assembler_loop, 2, 3400), 'MiteStep': (mite_step, 2, 3500), 'SentinelShot': (sentinel_shot, 2, 3600),
    'ReactorSelect': (reactor_select, 2, 3700), 'HackLaunch': (hack_launch, 2, 3800), 'HackIncoming': (hack_incoming, 2, 3900),
    'Firewall': (firewall, 2, 4000), 'ModePick': (mode_pick, 2, 4100),
}


TARGETS = {  # what each audition sound is meant to be, as a CLAP sentence (the library's own prompts are for the whole taxonomy)
    'StalkerRifle': 'an automatic rifle firing a burst', 'PacketRocket': 'a rocket launching and flying away',
    'RipperSaw': 'a spinning circular saw cutting metal', 'AssemblerBuildLoop': 'a power drill and a saw working in a factory',
    'MiteStep': 'tiny metal legs scuttling on a hard floor', 'SentinelShot': 'a turret cannon firing a single shot',
    'ReactorSelect': 'a deep electrical power plant humming', 'HackLaunch': 'a rising burst of data blips',
    'HackIncoming': 'a harsh two-tone alarm klaxon', 'Firewall': 'a metallic shield clanging into place',
    'ModePick': 'a mechanical switch clicking with two electronic tones',
}


def clap_targets(out: str) -> None:
    """Where each sound's own sentence ranks among the target sentences and the library's taxonomy prompts, by CLAP (laion/larger_clap_general);
    run with the ML venv's python. Adds `clap` to sfx/manifest.json."""
    import library
    clap = library.Clap()
    names = list(TARGETS)
    with clap.torch.no_grad():
        t = clap.proc(text=[TARGETS[n] for n in names], return_tensors='pt', padding=True)
        e = clap._t(clap.model.get_text_features(**{k: v.to(clap.dev) for k, v in t.items()}))
        tgt = clap.torch.nn.functional.normalize(e, dim=-1).cpu().numpy()
    texts = [TARGETS[n] for n in names] + [p[2] for p in library.PROMPTS]
    text_emb = np.concatenate([tgt, clap.text.cpu().numpy()])
    path = os.path.join(out, 'sfx', 'manifest.json')
    with open(path) as f:
        manifest = json.load(f)
    for m in manifest:
        y, _, _ = library.load(os.path.join(out, 'sfx', f"{m['name']}_{m['take']}.wav"))
        s = clap.embed([y if y.size >= library.SR // 10 else np.pad(y, (0, library.SR // 10 - y.size))])[0] @ text_emb.T
        order = list(np.argsort(-s))
        own = names.index(m['name'])
        m['clap'] = dict(target=TARGETS[m['name']], score=round(float(s[own]), 3), rank=order.index(own) + 1, of=len(texts), top=texts[order[0]])
    with open(path, 'w') as f:
        json.dump(manifest, f, indent=1)


def sounds(out: str) -> list[dict]:
    os.makedirs(os.path.join(out, 'sfx'), exist_ok=True)
    manifest = []
    for name, (fn, takes, seed) in SOUNDS.items():
        for take in range(1, takes + 1):
            sfx.USED.clear()
            x = fn(seed + take, take)
            path = os.path.join(out, 'sfx', f'{name}_{take}.wav')
            synth.write_wav(path, x, peak_db=-1.0)
            y = machine.load(path)
            manifest.append(dict(name=name, take=take, seconds=round(len(y) / RATE, 2), centroidHz=round(spectral_centroid(y)),
                                 above3kPct=round(100 * high_share(y), 1), recordings=sorted(sfx.USED)))
            print(path, manifest[-1]['centroidHz'], manifest[-1]['above3kPct'], flush=True)
    with open(os.path.join(out, 'sfx', 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
    return manifest


# ---------- the Audio Library: catalogue merge and review groups ----------
CATALOG = os.path.join(ROOT, 'content/audio-library/catalog.json')
REQUESTS = os.path.join(ROOT, 'content/audio-library/review-requests.json')
SOURCE_IDS = ('tc-null-voices', 'tc-null-sfx')


def merge_catalog(scratch: dict, catalog: dict, source_ids=SOURCE_IDS) -> dict:
    """The catalogue with the items of `source_ids` replaced by those of a scratch build (library.py --sources ... --out scratch). Every
    other item, source and category is left exactly as it was; the new sources are added to `sources` once."""
    new_items = [i for i in scratch['items'] if i['source'] in source_ids]
    kept = [i for i in catalog['items'] if i['source'] not in source_ids]
    known = {x['id'] for x in catalog['sources']}
    sources = list(catalog['sources']) + [x for x in scratch['sources'] if x['id'] in source_ids and x['id'] not in known]
    return {**catalog, 'sources': sources, 'items': kept + new_items}


def clap_label(item: dict) -> str:
    labels = item['ai'].get('labels') or []
    top = labels[0] if labels else None
    if isinstance(top, dict):
        return str(top.get('label') or top.get('text') or top.get('subcategory') or top)
    return str(top) if top else 'none'


def review_groups(out: str, catalog: dict, since: str) -> list[dict]:
    """The two review groups: the voices interleaved line by line (A, B, C of the same words), and the sounds with their numbers."""
    from library import slug
    ids = {i['id'] for i in catalog['items']}
    by_id = {i['id']: i for i in catalog['items']}
    vm = json.load(open(os.path.join(out, 'voices', 'manifest.json')))
    voice_items = []
    for m in vm:
        for t, how in TREATMENTS.items():
            iid = slug(f"tc-null-voices/{t}/{m['event']}_{m['take']}")
            if iid not in ids:
                continue
            me = m['measure'][t]
            voice_items.append(dict(id=iid, note=f"{t} ({how}) · {m['event']} {m['take']}: \"{m['text']}\" · whisper {round(100 * m['scores'][t])}% · "
                                                 f"pitch {me['pitchHz']:.0f} Hz · centroid {me['centroidHz']} Hz"))
    sm = json.load(open(os.path.join(out, 'sfx', 'manifest.json')))
    sound_items = []
    for m in sm:
        iid = slug(f"tc-null-sfx/{m['name']}_{m['take']}")
        if iid not in ids:
            continue
        sound_items.append(dict(id=iid, note=f"{m['name']} take {m['take']} · centroid {m['centroidHz']} Hz · {m['above3kPct']}% of energy above 3 kHz · "
                                             f"CLAP top label in the library: {clap_label(by_id[iid])}" +
                                             (f" · CLAP rank of '{m['clap']['target']}': {m['clap']['rank']}/{m['clap']['of']} (score {m['clap']['score']})" if 'clap' in m else '')))
    return [
        dict(id='null-voice-abc', since=since, title='Null Directive voice A / B / C',
             note='Which machine voice for the Null Directive: A (plain: a flat Qwen3-TTS voice, light filters), B (machine: formants down, ring modulator, bit crush) '
                  'or C (vocoder: the same words on one buzzing note of our own oscillator)? Each line comes three times, A then B then C, the same words. '
                  'Tell me A, B or C, and say if any line should read differently. Each note gives the whisper word accuracy of that take.',
             items=voice_items),
        dict(id='null-sounds', since=since, title='Null Directive sounds',
             note='Rate each 1-5: Stalker rifle, Packet rocket (the Interceptor rocket, one small rocket; take 2 reloads), Ripper saw, Assembler build loop, Mite step, '
                  'Sentinel shot, Reactor select, and the four shared sounds every faction gets: hack launch, hack incoming (the warning), firewall (take 1 upgrade, take 2 blocked) '
                  'and mode pick (take 1 Defensive, take 2 Aggressive).',
             items=sound_items)]


def write_requests(groups: list[dict], doc: dict, today: str) -> dict:
    """The review-requests document with `groups` added (or replaced, by id); every other group stays as it was."""
    mine = {g['id'] for g in groups}
    return {**doc, 'groups': [g for g in doc['groups'] if g['id'] not in mine] + groups, 'updated': today}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('what', choices=['voices', 'sfx', 'measure', 'clap', 'merge', 'requests'])
    ap.add_argument('out')
    ap.add_argument('--tries', type=int, default=4)
    ap.add_argument('--reuse', action='store_true', help='voices: re-treat the spoken takes kept in <out>/raw instead of speaking them again')
    ap.add_argument('--redo', default='', help='voices --reuse: comma-separated <Event>_<take> names to speak again')
    ap.add_argument('--scratch', help='merge: the scratch catalogue built with library.py --sources tc-null-voices,tc-null-sfx --out <file>')
    a = ap.parse_args()
    out = os.path.expanduser(a.out)
    if a.what == 'voices':
        voices(out, a.tries, a.reuse, tuple(x for x in a.redo.split(',') if x))
    elif a.what == 'sfx':
        sounds(out)
    elif a.what == 'measure':
        measure_takes(out)
    elif a.what == 'clap':
        clap_targets(out)
    elif a.what == 'merge':
        doc = merge_catalog(json.load(open(a.scratch)), json.load(open(CATALOG)))
        with open(CATALOG + '.tmp', 'w') as f:
            json.dump(doc, f, separators=(',', ':'))
        os.replace(CATALOG + '.tmp', CATALOG)
        print(f"{len(doc['items'])} items, {len(doc['sources'])} sources")
    else:
        import datetime
        now = datetime.datetime.now(datetime.timezone.utc)
        doc = write_requests(review_groups(out, json.load(open(CATALOG)), now.strftime('%Y-%m-%dT%H:%M:%SZ')), json.load(open(REQUESTS)), now.strftime('%Y-%m-%d'))
        with open(REQUESTS, 'w') as f:
            json.dump(doc, f, indent=1, ensure_ascii=False)
            f.write('\n')
        print({g['id']: len(g['items']) for g in doc['groups']})


if __name__ == '__main__':
    main()
