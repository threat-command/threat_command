"""Weapon and death sounds for the 2050 skin, built from our own procedural recipes plus CC0 layers (Kenney), so every file is free to
publish with the open-source release (docs/licensing.md).

    python3 tools/audio/sfx.py <out dir> [--kenney <dir with Kenney's unpacked packs>]

Reads docs/skins/2050/sfx.json (each unit's weapon recipe and death pool) and writes <out>/<Event>/<Event>_<n>.wav and <out>/manifest.json:
`<Unit>Weapon` with `takes` variations per armed unit, and the shared death pools `DiePool<Kind>` that each unit's `<Unit>Die` points at
(tools/audio/pack.py builds the events). A recipe is a pure function of its seed, so a rerun gives the same files.

Recipes are layered the way a sound designer would: a sharp transient (crack), a body (filtered noise), a low thump (sine sweep) and a
tail (decaying filtered noise with a slapback echo). Energy weapons reuse synth.py's lasers and coilgun layers.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys
import wave

import numpy as np
from scipy import signal

sys.path.insert(0, os.path.dirname(__file__))
import synth  # noqa: E402

RATE = synth.RATE
ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '../..'))
TABLE = os.path.join(ROOT, 'docs/skins/2050/sfx.json')
KENNEY = os.path.expanduser((os.environ.get('GEN_ASSETS_ROOT', '~/threat-command-assets') + '/sound-library/kenney/files'))


# ---------- building blocks ----------

def n(seconds: float) -> int:
    return int(seconds * RATE)


def noise(rng, seconds):
    return rng.uniform(-1, 1, n(seconds))


def env(length: int, attack: float, decay: float) -> np.ndarray:
    t = np.arange(length) / RATE
    return np.clip(t / max(attack, 1e-4), 0, 1) * np.exp(-np.maximum(t - attack, 0) / decay)


def band(x, lo=None, hi=None, order=2):
    if lo and hi:
        b, a = signal.butter(order, [lo, hi], btype='band', fs=RATE)
    elif lo:
        b, a = signal.butter(order, lo, btype='high', fs=RATE)
    else:
        b, a = signal.butter(order, hi, btype='low', fs=RATE)
    return signal.lfilter(b, a, x)


def sweep_low(rng, f0, f1, seconds, decay):
    """A pitched thump falling from f0 to f1: the chest punch of a gun or blast."""
    return np.sin(synth._sweep(f0, f1, seconds, curve=5)) * env(n(seconds), 0.001, decay)


def echo(x, delay_s=0.11, gain=0.32, repeats=3, lowpass=2500):
    """A slapback from nearby buildings: each repeat later, quieter and duller."""
    out = np.concatenate([x, np.zeros(n(delay_s * repeats + 0.05))])
    tap = x.copy()
    for k in range(1, repeats + 1):
        tap = band(tap, hi=lowpass) * gain
        i = n(delay_s * k)
        out[i:i + len(tap)] += tap
    return out


def mix(length_s, *layers):
    """layers: (array, start seconds, gain)."""
    out = np.zeros(n(length_s))
    for x, at, g in layers:
        i = n(at)
        m = min(len(x), len(out) - i)
        if m > 0:
            out[i:i + m] += g * x[:m]
    return out


def kenney(name_glob: str, seed: int):
    """A CC0 Kenney sample (mono, at RATE) chosen by seed, or None when the pack is not unpacked here."""
    files = sorted(glob.glob(os.path.join(KENNEY, '**', name_glob), recursive=True))
    if not files:
        return None
    import subprocess
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, 'k.wav')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', files[seed % len(files)], '-ac', '1', '-ar', str(RATE), out], check=True)
        USED.add(os.path.relpath(files[seed % len(files)], LIB))
        with wave.open(out) as w:
            return np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(np.float64) / 32768


# ---------- shots ----------

def shot(rng, caliber: float = 1.0, crack_hi: float = 2500, body_hi: float = 1800, tail_s: float = 0.45):
    """One firearm report. caliber scales body, thump and tail: 0.6 a carbine, 1 a rifle, 1.6 a heavy machine gun."""
    crack = band(noise(rng, 0.03), lo=crack_hi) * env(n(0.03), 0.0003, 0.004)
    body = band(noise(rng, 0.25), hi=body_hi * rng.uniform(0.85, 1.15)) * env(n(0.25), 0.001, 0.03 * caliber)
    thump = sweep_low(rng, 160 * rng.uniform(0.9, 1.1), 55, 0.18, 0.04 * caliber)
    tail = band(noise(rng, tail_s), hi=900) * env(n(tail_s), 0.01, tail_s / 3.5)
    x = mix(tail_s + 0.05, (crack, 0, 0.9), (body, 0, 1.0), (thump, 0, 0.8 * caliber), (tail, 0.01, 0.25 * caliber))
    return echo(x, delay_s=rng.uniform(0.08, 0.14), gain=0.22)


def burst(rng, count, interval, caliber=1.0, jitter=0.12, **kw):
    shots = [(shot(rng, caliber * rng.uniform(0.92, 1.05), **kw), i * interval * rng.uniform(1 - jitter, 1 + jitter), 1.0)
             for i in range(count)]
    length = count * interval * 1.2 + 0.9
    return mix(length, *shots)


def lmg_light(rng):
    """A light, clean machine gun (the Argent scout's): eight quick small rounds with a servo whine rising through them and hardly any tail."""
    shots = burst(rng, 8, 0.055, caliber=0.55, jitter=0.06, crack_hi=3500, body_hi=2800, tail_s=0.25)
    whine = np.sin(synth._sweep(1100, 2300, 0.55, curve=-1)) * env(n(0.55), 0.05, 0.35) * 0.12
    return mix(1.1, (shots, 0, 1.0), (whine, 0, 1.0))


def lmg_heavy(rng):
    """A heavy industrial machine gun (the Kiln scout's): five slow, loud rounds, each with a ring of metal and a long dull tail."""
    shots = burst(rng, 5, 0.105, caliber=1.35, body_hi=1000, tail_s=0.7)
    clanks = [(np.sin(2 * np.pi * 1700 * np.arange(n(0.09)) / RATE) * env(n(0.09), 0.0005, 0.025) * 0.18, i * 0.105 + 0.01, 1.0) for i in range(5)]
    return mix(1.6, (shots, 0, 1.0), *clanks)


def suppressed(rng, bright: bool = False):
    """A suppressed pistol: a soft thup and a mechanical clack, no crack and almost no tail. `bright` is the lighter, snappier one (a small
    round, the action louder than the report)."""
    thup = band(noise(rng, 0.08), lo=600 if bright else 300, hi=4500 if bright else 2500) * env(n(0.08), 0.001, 0.012 if bright else 0.015)
    clack = band(noise(rng, 0.02), lo=3000) * env(n(0.02), 0.0002, 0.003)
    return mix(0.25, (thup, 0, 1.0), (clack, 0.012, 0.6 if bright else 0.35), (sweep_low(rng, 260 if bright else 220, 90, 0.06, 0.015), 0, 0.25 if bright else 0.4))


def room(x: np.ndarray, tail: float, lowpass: float, gain: float, seed: int = 5) -> np.ndarray:
    """A short dull room around a quiet shot, so it ends like a gunshot and not like a click: x convolved with a decaying noise burst. The burst
    is thinned eight-fold (a rougher, shorter set of reflections: about `tail` / 8 seconds of them) and the buffer grows by `tail`."""
    rv = band(noise(np.random.default_rng(seed), tail), hi=lowpass) * env(n(tail), 0.004, tail / 4)
    out = np.concatenate([x, np.zeros(n(tail))])
    conv = np.convolve(x, rv[::8], mode='full')[: len(out)]
    out[: len(conv)] += gain * conv / (np.abs(conv).max() or 1) * np.abs(x).max()
    return out


def cannon(rng, size: float = 1.0):
    """A tank gun: a huge low thump, a blast of dark noise, a crack and a long rolling tail."""
    blast = band(noise(rng, 0.6), hi=900 / size) * env(n(0.6), 0.002, 0.09 * size)
    crack = band(noise(rng, 0.04), lo=1500) * env(n(0.04), 0.0003, 0.008)
    thump = sweep_low(rng, 110 * rng.uniform(0.9, 1.1) / size, 32, 0.6, 0.14 * size)
    tail = band(noise(rng, 1.6), hi=500) * env(n(1.6), 0.02, 0.45 * size)
    x = mix(1.8, (thump, 0, 1.0), (blast, 0, 0.9), (crack, 0, 0.5), (tail, 0.02, 0.35))
    return echo(x, delay_s=rng.uniform(0.15, 0.25), gain=0.3, lowpass=1200)


def rocket(rng, length: float = 0.9):
    """Launch pop, then a hissing whoosh that rises and falls away."""
    t = np.arange(n(length)) / RATE
    hiss = noise(rng, length)
    centre = 900 + 2600 * np.sin(np.pi * t / length) ** 0.7
    out = np.zeros_like(hiss)
    step = n(0.02)
    for i in range(0, len(hiss), step):  # a moving band-pass, in short blocks
        c = centre[i]
        out[i:i + step] = band(hiss[max(0, i - step):i + step], lo=c * 0.6, hi=min(c * 1.6, RATE / 2 - 100))[-len(hiss[i:i + step]):]
    out *= np.exp(-t / (length * 0.55)) * np.clip(t / 0.02, 0, 1)
    pop = sweep_low(rng, 200, 70, 0.12, 0.03)
    return mix(length + 0.1, (pop, 0, 0.8), (out, 0.01, 1.2))


def missile(rng):
    """A guided missile: launch, a seeker beep, then the rocket."""
    beep = np.sin(2 * np.pi * 2400 * np.arange(n(0.05)) / RATE) * env(n(0.05), 0.002, 0.02)
    return mix(1.1, (beep, 0, 0.25), (beep, 0.07, 0.25), (rocket(rng, 0.95), 0.1, 1.0))


def salvo(rng, count=4, gap=0.11):
    return mix(count * gap + 1.0, *[(rocket(rng, rng.uniform(0.6, 0.85)), i * gap * rng.uniform(0.85, 1.15), 0.8) for i in range(count)])


def autocannon(rng, count=4, gap=0.12):
    return mix(count * gap + 1.2, *[(cannon(rng, 0.45), i * gap * rng.uniform(0.9, 1.1), 0.7) for i in range(count)])


def rotary(rng, seconds=1.2, rate=22):
    """A spinning gun: a rising motor whine under a stream of shots."""
    whine = np.sin(synth._sweep(300, 1400, seconds, curve=-2)) * np.linspace(0.1, 1, n(seconds)) * 0.15
    shots = burst(rng, int(seconds * rate), 1 / rate, caliber=0.75, jitter=0.05)
    return mix(seconds + 0.9, (whine, 0, 1.0), (shots, 0.15, 0.9))


def flame(rng, seconds=1.3):
    """A plasma/flame jet: a roaring, fluttering wash of noise with crackle."""
    roar = band(noise(rng, seconds), lo=120, hi=2800)
    flutter = 0.7 + 0.3 * band(rng.uniform(-1, 1, n(seconds)), hi=12)
    crackle = band(noise(rng, seconds), lo=3000) * (rng.uniform(0, 1, n(seconds)) > 0.985)
    shape = env(n(seconds), 0.06, seconds / 2)
    return (roar * flutter * 3 + crackle * 0.6) * shape


def droplets(rng, length: int, per_second: float, lo: float = 1800, hi: float = 6500) -> np.ndarray:
    """Scattered tiny wet ticks: the spray landing, a few thousand times a minute."""
    out = np.zeros(length)
    tick = n(0.004)
    for p in rng.integers(0, max(1, length - tick), int(per_second * length / RATE)):
        out[p:p + tick] += band(noise(rng, 0.004), lo=lo * rng.uniform(0.8, 1.4), hi=hi) * env(tick, 0.0003, 0.0012) * rng.uniform(0.3, 1.0)
    return out


def spray(rng, seconds=1.2, drops=220):
    """A pressurised spray: a steady broadband hiss (0.9 to 9.5 kHz, not just the top octave, which a classifier hears as a UI click) with
    a low body under it and a scatter of droplets ticking through it."""
    N = n(seconds)
    t = np.arange(N) / RATE
    hiss = band(noise(rng, seconds), lo=900, hi=9500) * np.clip(t / 0.02, 0, 1) * np.exp(-np.maximum(t - seconds * 0.6, 0) / (seconds * 0.3))
    body = band(noise(rng, seconds), lo=200, hi=600) * env(N, 0.05, 0.6)
    wet = droplets(rng, N, drops) * np.clip(t / 0.1, 0, 1)
    return hiss * 0.7 + wet * 1.2 + body * 0.2


def spray_wet(rng):
    """A farm sprayer's boom: the same hiss, longer and coarser, with four times the droplets."""
    return spray(rng, 1.5, 900)


def throw(rng):
    """A thrown rock or bottle: a short whoosh and a smash."""
    whoosh = band(noise(rng, 0.25), lo=500, hi=2500) * np.sin(np.pi * np.arange(n(0.25)) / n(0.25)) ** 2
    smash = band(noise(rng, 0.3), lo=1500) * env(n(0.3), 0.001, 0.05)
    return mix(0.8, (whoosh, 0, 0.6), (smash, 0.3, 0.8), (sweep_low(rng, 180, 80, 0.1, 0.03), 0.3, 0.4))


def bomb(rng, size=1.0):
    """A bomb release: a clunk, then a falling whistle."""
    clunk = band(noise(rng, 0.05), lo=400, hi=3000) * env(n(0.05), 0.001, 0.01)
    whistle = np.sin(synth._sweep(2200, 700, 1.1, curve=-1)) * np.linspace(0.2, 1, n(1.1)) * 0.35
    return mix(1.4, (clunk, 0, 0.7), (whistle, 0.15, 1.0))


def howitzer(rng, size=1.0):
    return mix(2.2, (cannon(rng, 1.3 * size), 0, 1.0), (band(noise(rng, 0.8), lo=3000, hi=8000) * env(n(0.8), 0.05, 0.25), 0.15, 0.08))


def microwave(rng, seconds=1.3):
    t = np.arange(n(seconds)) / RATE
    hum = np.sin(2 * np.pi * 120 * t) + 0.5 * np.sin(2 * np.pi * 240 * t + 0.3) + 0.3 * np.sign(np.sin(2 * np.pi * 60 * t))
    fizz = band(noise(rng, seconds), lo=2000, hi=6000) * np.linspace(0, 1, n(seconds)) ** 2
    return (hum * 0.4 + fizz * 0.5) * env(n(seconds), 0.15, seconds)


def jammer(rng, seconds=1.2):
    t = np.arange(n(seconds)) / RATE
    warble = np.sin(2 * np.pi * (700 + 300 * np.sin(2 * np.pi * 7 * t)) * t)
    return (warble * 0.4 + band(noise(rng, seconds), lo=800, hi=5000) * 0.5) * env(n(seconds), 0.03, seconds / 1.5)


def coilgun(rng, heavy=False):
    seed = int(rng.integers(1, 10_000))
    charge = synth.coil_charge(seed)
    crack = synth.coil_crack(seed + 1)
    body = cannon(rng, 1.25 if heavy else 0.9)
    c = len(charge) / RATE
    return mix(c + 2.0, (charge, 0, 0.5), (crack, c, 1.0), (body, c, 0.9))


def rail_rifle(rng, loud=False):
    seed = int(rng.integers(1, 10_000))
    charge = synth.coil_charge(seed)[: n(0.15)]
    crack = synth.coil_crack(seed + 1)
    report = shot(rng, 1.3 if loud else 1.0, tail_s=0.6)
    return mix(0.15 + 0.9, (charge, 0, 0.35), (crack, 0.15, 1.0), (report, 0.15, 0.8))


# ---------- deaths ----------

def explosion(rng, size=1.0, layer=None):
    """A blast: sub thump, dark noise whose brightness falls away, debris crackle and a long tail, plus a CC0 Kenney layer."""
    seconds = 1.2 + 1.2 * size
    t = np.arange(n(seconds)) / RATE
    raw = noise(rng, seconds)
    dark = band(raw, hi=2200 * size ** 0.3) * np.exp(-t / (0.25 * size))
    darker = band(raw, hi=350) * np.exp(-t / (0.7 * size))
    debris = band(noise(rng, seconds), lo=2500) * (rng.uniform(0, 1, n(seconds)) > 0.992) * np.exp(-t / (0.5 * size))
    x = mix(seconds + 0.3, (sweep_low(rng, 90, 28, 0.9, 0.3 * size), 0, 1.2), (dark, 0, 1.0), (darker, 0.02, 1.4), (debris, 0.05, 0.5))
    if layer is not None:
        x = mix(len(x) / RATE, (x, 0, 1.0), (layer, 0.0, 0.6))
    return echo(x, delay_s=0.2, gain=0.25, lowpass=900)


def die(rng, kind: str, seed: int):
    if kind == 'drone':
        sparks = band(noise(rng, 0.4), lo=2500) * (rng.uniform(0, 1, n(0.4)) > 0.97)
        pop = explosion(rng, 0.25)
        return mix(1.4, (sparks, 0, 0.5), (synth.drone_chirp(seed)[: n(0.25)], 0, 0.3), (pop, 0.15, 0.7))
    if kind in ('machine', 'machineHeavy'):
        return die_machine(rng, kind == 'machineHeavy', seed)
    k = kenney('explosionCrunch_*.ogg', seed)
    metal = kenney('impactMetal_heavy_*.ogg', seed + 1)
    if kind == 'light':
        x = explosion(rng, 0.6, k)
        return x if metal is None else mix(len(x) / RATE, (x, 0, 1), (metal, 0.25, 0.4))
    if kind == 'heavy':
        x = explosion(rng, 1.1, k)
        cookoff = burst(rng, 5, 0.09, caliber=0.5, jitter=0.4)
        x = mix(len(x) / RATE + 0.2, (x, 0, 1), (cookoff, 0.5, 0.25))
        return x if metal is None else mix(len(x) / RATE, (x, 0, 1), (metal, 0.35, 0.5))
    if kind == 'air':
        fall = np.sin(synth._sweep(900, 180, 1.0, curve=-1)) * np.linspace(0.6, 0.2, n(1.0)) * 0.3
        return mix(3.3, (explosion(rng, 0.7, k), 0, 0.8), (fall, 0.2, 1.0), (explosion(rng, 1.0), 1.2, 1.0))
    if kind == 'impactLight':  # a round striking the ground near its target: a dull thud and a spray of dirt (no metal: the struck object sounds itself)
        thud = kenney('impactSoft_heavy_*.ogg', seed) if seed % 2 else kenney('impactGeneric_light_*.ogg', seed)
        dirt = band(noise(rng, 0.18), lo=300, hi=2500) * env(n(0.18), 0.001, 0.04)
        x = mix(0.5, (dirt, 0, 0.5), (sweep_low(rng, 160, 70, 0.1, 0.03), 0, 0.6))
        x = x if thud is None else mix(0.6, (x, 0, 1.0), (repitch(thud, 0.8), 0.0, 0.8))
        return band(x, hi=5000)
    if kind == 'impactEnergy':  # a laser or plasma bolt striking: a short sizzle falling away, a crackle, no ring
        sizzle = np.sin(synth._sweep(2400, 380, 0.14, curve=2)) * env(n(0.14), 0.001, 0.05) * 0.5
        crackle = band(noise(rng, 0.2), lo=1500, hi=6000) * (rng.uniform(0, 1, n(0.2)) > 0.9) * env(n(0.2), 0.001, 0.06)
        return mix(0.4, (sizzle, 0, 1.0), (crackle, 0.005, 0.6), (sweep_low(rng, 140, 60, 0.08, 0.025), 0, 0.4))
    if kind == 'impactHeavy':  # a shell striking a tank: a deep clang inside a small blast
        clang = kenney('impactMetal_heavy_*.ogg', seed)
        x = mix(1.2, (explosion(rng, 0.35), 0, 0.8), (sweep_low(rng, 140, 50, 0.3, 0.08), 0, 0.7))
        return x if clang is None else mix(1.2, (x, 0, 1.0), (clang, 0.0, 0.9))
    if kind == 'blast':
        return explosion(rng, 0.5, kenney('explosionCrunch_*.ogg', seed))
    if kind == 'building':
        rumble = band(noise(rng, 3.0), hi=180) * env(n(3.0), 0.3, 1.0)
        return mix(4.5, (explosion(rng, 1.6, k), 0, 1.0), (rumble, 0.3, 1.5), (explosion(rng, 1.0), 0.6, 0.6))
    raise ValueError(kind)


def suicide(rng):
    """A suicide bomber or crawler: two quick arming beeps, then a big blast."""
    beep = np.sin(2 * np.pi * 1800 * np.arange(n(0.06)) / RATE) * env(n(0.06), 0.002, 0.025)
    blast = explosion(rng, 1.0, kenney('explosionCrunch_*.ogg', int(rng.integers(0, 50))))
    return mix(0.25 + len(blast) / RATE, (beep, 0, 0.35), (beep, 0.11, 0.35), (blast, 0.22, 1.0))


def drone_gun(rng, count=4, gap=0.065):
    """A small drone's gun: a quick stutter of thin energy zaps."""
    seed = int(rng.integers(1, 10_000))
    zaps = [(synth.laser_zap(seed + i, f0=5200 * rng.uniform(0.9, 1.1), f1=900, seconds=0.07), i * gap * rng.uniform(0.9, 1.1), 0.8) for i in range(count)]
    return mix(count * gap + 0.25, *zaps)


def _soft_zap(rng, f0: float, f1: float, seconds: float, hi: float) -> np.ndarray:
    """One drone round without the echo tail or the noise spit: a falling FM sine, low-passed, over a short body thump."""
    ph = synth._sweep(f0 * rng.uniform(0.94, 1.06), f1, seconds, curve=rng.uniform(3, 5))
    body = np.sin(ph + np.sin(ph * 2.0) * rng.uniform(1.0, 1.8)) * env(len(ph), 0.003, seconds / 3.5)
    thump = sweep_low(rng, 190, 80, 0.08, 0.03)
    return band(mix(seconds + 0.04, (body, 0, 1.0), (thump, 0, 0.5)), hi=hi)


def swarm_zap(rng):
    """A swarm drone's round (Conductor drones fire together, four to a Conductor): ONE soft, short zap. The old take was a four-zap stutter
    of 0.42 s, centroid 4 to 6 kHz, on a 0.4 s refire: four of them were a continuous bright wall."""
    return _soft_zap(rng, 2500, 520, 0.1, 3800)


def conductor_gun(rng):
    """The Conductor's own gun: two soft zaps, a little lower and fuller than its drones' so the master reads apart from the swarm."""
    return mix(0.3, (_soft_zap(rng, 2100, 420, 0.1, 3600), 0, 1.0), (_soft_zap(rng, 2300, 460, 0.1, 3600), rng.uniform(0.08, 0.1), 0.85))


def pulse(rng, seconds=0.9):
    """An EMP pulse: a deep falling thump, an electric crackle that spreads out, a rising whine before it."""
    whine = np.sin(synth._sweep(400, 2400, 0.18, curve=-2)) * np.linspace(0, 1, n(0.18)) * 0.25
    thump = sweep_low(rng, 140, 30, 0.6, 0.18)
    crackle = band(noise(rng, seconds), lo=2500) * (rng.uniform(0, 1, n(seconds)) > 0.96) * env(n(seconds), 0.01, seconds / 2.5)
    hum = np.sin(2 * np.pi * 60 * np.arange(n(seconds)) / RATE) * env(n(seconds), 0.005, 0.25)
    return mix(0.18 + seconds + 0.2, (whine, 0, 1.0), (thump, 0.18, 1.0), (crackle, 0.18, 0.7), (hum, 0.18, 0.5))


WEAPONS = {
    'carbine': lambda r: burst(r, 3, 0.07, caliber=0.7),
    'rifle': lambda r: shot(r, 1.0),
    'rifle_auto': lambda r: burst(r, 5, 0.085, caliber=0.9, jitter=0.2),
    'lmg': lambda r: burst(r, 6, 0.075, caliber=0.9),
    'lmg_light': lmg_light,
    'lmg_heavy': lmg_heavy,
    'hmg': lambda r: burst(r, 5, 0.1, caliber=1.5, body_hi=1200),
    'suppressed': suppressed,
    'suppressed_bright': lambda r: suppressed(r, bright=True),
    'rail_rifle': lambda r: rail_rifle(r),
    'rail_rifle_loud': lambda r: rail_rifle(r, loud=True),
    'coilgun': lambda r: coilgun(r),
    'coilgun_heavy': lambda r: coilgun(r, heavy=True),
    'cannon_light': lambda r: cannon(r, 0.75),
    'cannon': lambda r: cannon(r, 1.0),
    'cannon_twin': lambda r: mix(2.2, (cannon(r, 1.2), 0, 1.0), (cannon(r, 1.2), r.uniform(0.07, 0.12), 0.9)),
    'autocannon': lambda r: autocannon(r),
    'rotary': lambda r: rotary(r),
    'rocket': lambda r: rocket(r),
    'missile': missile,
    'salvo': lambda r: salvo(r),
    'rocket_pods': lambda r: salvo(r, 6, 0.07),
    'flame': lambda r: flame(r),
    'spray': lambda r: spray(r),
    'spray_wet': spray_wet,
    'throw': throw,
    'bomb': lambda r: bomb(r),
    'howitzer': lambda r: howitzer(r),
    'howitzer_big': lambda r: howitzer(r, 1.5),
    'microwave': lambda r: microwave(r),
    'jammer': lambda r: jammer(r),
    'laser': lambda r: synth.laser_zap(int(r.integers(1, 10_000))),
    'twin_laser': lambda r: synth.twin_laser(int(r.integers(1, 10_000))),
    'heavy_laser': lambda r: synth.heavy_laser(int(r.integers(1, 10_000))),
    'suicide': suicide,
    'drone_gun': lambda r: drone_gun(r),
    'swarm_zap': swarm_zap,
    'conductor_gun': conductor_gun,
    'pulse': lambda r: pulse(r),
}
DIE_KINDS = ('light', 'heavy', 'air', 'drone', 'building', 'impactLight', 'impactHeavy', 'blast', 'impactEnergy', 'machine', 'machineHeavy')  # new kinds go last: a pool's seed is its index


# ---------- recorded layers ----------
# Real recordings from the open-licence packs in the sound library (docs/licensing.md, credits in content/packs/u2050-audio/CREDITS.md)
# laid over the procedural recipe. Every unit that shares a recipe gets a different recording (its slot), so a Warden and a Partisan no
# longer fire the same synthesised gun: solar.io, 2026-10-22, "the people/tanks shooting all sound the same". Without the library the recipe
# plays alone, as before.

LIB = os.path.expanduser(os.environ.get('GEN_SOUND_LIBRARY', (os.environ.get('GEN_ASSETS_ROOT', '~/threat-command-assets') + '/sound-library')))
_FA = 'oga-firearms/files/Prepared SFX Library'
POOLS = {
    # the Free Firearm Sound Library (CC0), near-distance takes: one gun per unit
    'semi_rifle': [f'{_FA}/AR-15/D_32P.wav', f'{_FA}/SKS/U_14P.wav', f'{_FA}/Marlin 336/I_22P.wav', f'{_FA}/Model 1894/L_23P.wav'],
    'bolt_rifle': [f'{_FA}/Mosin Nagant/M_21P.wav', f'{_FA}/Tikka/W_29P.wav', f'{_FA}/1917/B_24P.wav', f'{_FA}/Arisaka/E_25P.wav',
                   f'{_FA}/Savage 10 .300 Blackout/T_27P.wav'],
    'auto': [f'{_FA}/AK-47/C_28P.wav', f'{_FA}/PPSh/P_30P.wav', f'{_FA}/Carl Gustav M45/G_31P.wav', f'{_FA}/AK-47/C_31P.wav',
             f'{_FA}/PPSh/P_16P.wav', f'{_FA}/Carl Gustav M45/G_20P.wav'],
    'shotgun': [f'{_FA}/CD/H_21P.wav', f'{_FA}/Model 12/K_22P.wav', f'{_FA}/Mossberg/N_30P.wav', f'{_FA}/Nova/O_21P.wav'],
    'pistol': [f'{_FA}/1911/A_42P.wav', f'{_FA}/Walther PPQ/X_39P.wav', f'{_FA}/Bersa/F_47P.wav', f'{_FA}/Ruger Mark III/R_35P.wav'],
    # lasers: Lentikula (CC0), Kenney (CC0), JC Sounds (CC-BY 4.0), Helton Yan (CC-BY 4.0)
    'laser': ['itch-lentikula-weapons/files/Laser Rifle 1.wav', 'kenney/files/sci-fi/Audio/laserLarge_001.ogg',
              'oga-jc-scifi-vol1/files/SciFi Pack Vol 1/Single_SciFi Pack Vol 1_Energy Shot_v1_01.wav',
              'itch-lentikula-weapons/files/Laser Pistol 2.wav', 'itch-heltonyan-mecha/files/Laser Beam Short/Mecha LASER BEAM SHORT 3.wav',
              'itch-lentikula-weapons/files/Laser Rifle 4.wav', 'kenney/files/sci-fi/Audio/laserSmall_002.ogg',
              'oga-jc-scifi-vol1/files/SciFi Pack Vol 1/Single_SciFi Pack Vol 1_Energy Shot_v2_03.wav',
              'itch-lentikula-weapons/files/Laser Pistol 5.wav', 'kenney/files/sci-fi/Audio/laserLarge_004.ogg'],
    'beam': ['itch-lentikula-weapons/files/Laser Beam 2.wav', 'itch-heltonyan-mecha/files/Laser Beam/Mecha LASER BEAM 4.wav',
             'itch-lentikula-weapons/files/Laser Beam 4.wav', 'itch-heltonyan-mecha/files/Laser Beam/Mecha LASER BEAM 9.wav'],
    'plasma': ['oga-jc-scifi-vol1/files/SciFi Pack Vol 1/Single_SciFi Pack Vol 1_Heavy Plasma Shot_01.wav',
               'oga-jc-scifi-vol1/files/SciFi Pack Vol 1/Single_SciFi Pack Vol 1_Energy Shot Charged_v1_01.wav',
               'oga-jc-scifi-vol1/files/SciFi Pack Vol 1/Single_SciFi Pack Vol 1_Heavy Plasma Shot_03.wav',
               'oga-jc-scifi-vol1/files/SciFi Pack Vol 1/Single_SciFi Pack Vol 1_Energy Shot Charged_v2_02.wav'],
    # blasts and launches: Kenney (CC0), OpenGameArt rocket and missile (CC0)
    'blast': ['kenney/files/sci-fi/Audio/lowFrequency_explosion_000.ogg', 'kenney/files/sci-fi/Audio/explosionCrunch_002.ogg',
              'kenney/files/sci-fi/Audio/lowFrequency_explosion_001.ogg', 'kenney/files/sci-fi/Audio/explosionCrunch_004.ogg'],
    # (qubodup's launch.wav is left out: it is clipped at the source)
    'launch': ['oga-rocket/files/missile.wav', 'kenney/files/sci-fi/Audio/thrusterFire_001.ogg', 'kenney/files/sci-fi/Audio/thrusterFire_003.ogg'],
    'small_laser': ['kenney/files/sci-fi/Audio/laserSmall_000.ogg', 'kenney/files/sci-fi/Audio/laserRetro_001.ogg',
                    'kenney/files/sci-fi/Audio/laserSmall_003.ogg', 'kenney/files/sci-fi/Audio/laserRetro_003.ogg'],
    'field': ['kenney/files/sci-fi/Audio/forceField_000.ogg', 'kenney/files/sci-fi/Audio/forceField_002.ogg', 'kenney/files/sci-fi/Audio/forceField_004.ogg'],
    'jet': ['kenney/files/sci-fi/Audio/thrusterFire_000.ogg', 'kenney/files/sci-fi/Audio/thrusterFire_002.ogg', 'kenney/files/sci-fi/Audio/thrusterFire_004.ogg'],
}
_CACHE: dict[str, np.ndarray | None] = {}
USED: set[str] = set()  # every library file a render drew on, for the manifest (and so the pack's credits)


def recording(rel: str) -> np.ndarray | None:
    """A library file as mono float at RATE, scaled to peak 1; None when the library is not here."""
    if rel not in _CACHE:
        path = os.path.join(LIB, rel)
        if not os.path.exists(path):
            _CACHE[rel] = None
        else:
            import subprocess
            raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
            x = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
            lead = int(np.argmax(np.abs(x) > 0.02 * np.abs(x).max())) if x.size else 0  # start at the sound, not the silence before it
            x = band(x[lead:], lo=30) if x.size > lead + 64 else x[lead:]  # no DC, no sub-sonic rumble
            _CACHE[rel] = x / (np.abs(x).max() or 1.0)
    return _CACHE[rel]


def pick(pool: str, slot: int, rng) -> np.ndarray | None:
    """The recording of a unit's slot in a pool, pitched a little per take; units past the pool's end reuse it a few semitones down."""
    files = POOLS[pool]
    x = recording(files[slot % len(files)])
    if x is None:
        return None
    USED.add(files[slot % len(files)])
    return repitch(x, (0.89 ** (slot // len(files))) * rng.uniform(0.97, 1.03))


def repitch(x: np.ndarray, factor: float) -> np.ndarray:
    """Tape-style: faster and higher above 1, slower and lower below."""
    if abs(factor - 1) < 1e-3:
        return x
    idx = np.arange(0, len(x) - 1, factor)
    return np.interp(idx, np.arange(len(x)), x)


def head(x: np.ndarray, seconds: float) -> np.ndarray:
    """The first `seconds` of a recording with a short fade, for the shots inside a burst."""
    m = min(len(x), n(seconds))
    out = x[:m].copy()
    f = min(m, n(0.015))
    out[m - f:] *= np.linspace(1, 0, f)
    return out


def rec_burst(rng, x: np.ndarray, count: int, interval: float, jitter: float = 0.1) -> np.ndarray:
    """A burst from one recorded shot: the attack of each round, the full tail after the last."""
    layers = [(head(x, interval * 1.3) if i < count - 1 else x, i * interval * rng.uniform(1 - jitter, 1 + jitter), rng.uniform(0.85, 1.0))
              for i in range(count)]
    return mix(count * interval * 1.15 + len(x) / RATE, *layers)


def peak_at(x: np.ndarray) -> float:
    return float(np.argmax(np.abs(x)) / RATE) if len(x) else 0.0


def over(base: np.ndarray, rec: np.ndarray | None, g_base: float, g_rec: float, at: float | None = None) -> np.ndarray:
    """The recipe with a recording laid over it, the recording's attack lined up with the recipe's loudest moment (or `at`)."""
    if rec is None:
        return base
    base = base / (np.abs(base).max() or 1.0)
    start = peak_at(base) - min(peak_at(rec), 0.02) if at is None else at
    start = max(0.0, start)
    return mix(max(len(base) / RATE, start + len(rec) / RATE), (base, 0, g_base), (rec, start, g_rec))


def whoosh(x: np.ndarray | None, length: float = 1.1) -> np.ndarray | None:
    """A launch from a steady thruster or rocket recording: a fast attack and a burn that fades as the rocket flies off."""
    if x is None:
        return None
    x = x[: n(length)]
    return x * env(len(x), 0.015, length / 3.2)


def ignition(rng, pitch: float = 1.0) -> np.ndarray:
    """The motor lighting: a pop and a low whump (lower for a `pitch` under 1)."""
    pop = band(noise(rng, 0.08), lo=250, hi=5000) * env(n(0.08), 0.0005, 0.015)
    return mix(0.4, (pop, 0, 0.9), (sweep_low(rng, 130 * pitch, 42 * pitch, 0.35, 0.09), 0, 1.0))


# A rocket's burn, after the Interceptor's take 1 (solar.io, 2026-10-25: "the only rocket sound that I thought was good. The others were just ok").
# Two recorded layers: Kenney's steady thruster (CC0) for the roar and a pass-by of the Retro Mecha pack (Helton Yan, CC BY, credited) for the
# movement. The pass-by is what the Interceptor has and the ones rated 2 lacked: it swells and then recedes, so the sound changes over its
# length and ends in a thinning wind, where a steady roar (the earlier burn and surge layers) holds one level and stops. Windows cut from
# long recordings (file, start second).
_H = 'itch-heltonyan-mecha/files'
LAUNCH_LAYERS = {
    'jet': ('kenney/files/sci-fi/Audio/thrusterFire_001.ogg', 0.0),
    'pass': (f'{_H}/Flyby/Mecha FLYBY 13.wav', 1.0),
}


def rocket_voice(pitch: float, seconds: float = 1.7, start: float = 1.0, jet: float = 1.0, bed: float = 0.7, ig: float = 1.0, air: float = 0.2,
                 beep: float = 2400, tail: float = 0.4, count: int = 4, gap: float = 0.11, jet_start: float = 0.0) -> dict:
    """One unit's rocket. The defaults are the Interceptor's (pitch 0.94): `pitch` of both layers, `seconds` of the pass-by window and the
    `start` of it in the recording (where in the swell the sound begins), the gains of the thruster (`jet`) and the pass-by (`bed`), `ig` the
    ignition's pitch, `air` the level of the wind on top, `beep` the seeker's tone, `tail` the closing fade; `count` and `gap` the rockets of
    a volley and the spacing between them; `jet_start` where in the thruster recording it begins."""
    return dict(pitch=pitch, seconds=seconds, start=start, jet=jet, bed=bed, ig=ig, air=air, beep=beep, tail=tail, count=count, gap=gap,
                jet_start=jet_start)


# By slot: the unit's place among the units sharing the launch pool, in the order of docs/skins/2050/sfx.json (ROCKET_UNITS). Slot 11 is the
# Interceptor, the reference: its entry stays the defaults, and its takes do not change.
ROCKET_UNITS = ('Lancer', 'Longbow', 'Shrike', 'Shade', 'Kestrel', 'Breaker', 'Flint', 'Barb', 'Skitter', 'Sling', 'Flak Nest', 'Interceptor',
                'Overwatch Gunship', 'Strike Drone')
ROCKET_VOICES = (
    rocket_voice(1.21, seconds=1.88, start=1.08, jet=0.97, bed=0.65, ig=1.22, air=0.14, beep=2751, jet_start=0.04),           # Lancer, missile
    rocket_voice(0.99, seconds=1.81, start=1.07, jet=1.05, bed=1.23, ig=0.91, air=0.27, count=5, gap=0.22, jet_start=0.23),    # Longbow, salvo
    rocket_voice(0.98, seconds=1.41, start=1.25, jet=1.01, bed=0.82, ig=1.10, air=0.15, count=5, gap=0.29, jet_start=0.69),    # Shrike, salvo
    rocket_voice(0.83, seconds=1.47, start=1.22, jet=1.12, bed=1.13, ig=1.15, air=0.17, beep=1882, jet_start=0.58),           # Shade, missile
    rocket_voice(0.87, seconds=1.42, start=1.23, jet=1.14, bed=0.76, ig=0.80, air=0.23, count=3, gap=0.19, jet_start=0.64),    # Kestrel, salvo
    rocket_voice(0.88, seconds=1.73, start=0.87, jet=0.83, bed=0.76, ig=0.96, air=0.11, jet_start=0.03),                       # Breaker, rocket
    rocket_voice(0.87, seconds=1.48, start=1.10, jet=1.19, bed=1.12, ig=1.34, air=0.11, count=9, gap=0.082, jet_start=0.10),   # Flint, pods
    rocket_voice(0.91, seconds=1.80, start=1.18, jet=1.24, bed=0.97, ig=0.70, air=0.13, jet_start=0.77),                       # Barb, rocket
    rocket_voice(1.04, seconds=1.89, start=0.87, jet=1.03, bed=0.63, ig=0.93, air=0.18, count=3, gap=0.10, jet_start=0.33),    # Skitter, salvo
    rocket_voice(1.03, seconds=1.85, start=1.43, jet=1.12, bed=0.71, ig=0.72, air=0.12, count=5, gap=0.10, jet_start=0.55),    # Sling, salvo
    rocket_voice(0.84, seconds=1.50, start=1.49, jet=1.24, bed=1.44, ig=0.71, air=0.21, beep=2947, jet_start=0.77),           # Flak Nest, missile
    rocket_voice(0.94),                                                                                                         # Interceptor, missile: the reference
    rocket_voice(0.88, seconds=1.86, start=0.71, jet=0.98, bed=0.62, ig=1.10, air=0.22, count=9, gap=0.068, jet_start=0.62),   # Overwatch Gunship, pods
    rocket_voice(1.27, seconds=1.88, start=0.73, jet=0.95, bed=1.11, ig=0.84, air=0.11, jet_start=0.13),                       # Strike Drone, rocket
)


def _layer(key: str, start: float, seconds: float, pitch: float, tail: float) -> np.ndarray | None:
    """A window of a launch layer, pitched, fading in over 20 ms and out over `tail`. None without the library."""
    rel, _ = LAUNCH_LAYERS[key]
    x = recording(rel)
    if x is None:
        return None
    USED.add(rel)
    x = repitch(x[n(start):n(start + seconds)], pitch)
    return x * np.minimum(1, np.minimum(np.arange(len(x)) / n(0.02), (len(x) - np.arange(len(x))) / n(tail)))


def launch_body(v: dict, rng) -> np.ndarray | None:
    """The roar of one rocket with the voice `v`: its thruster and its pass-by, pitched a little, ending in a fade. None without the library."""
    seconds = v['seconds']
    f = v['pitch'] * rng.uniform(0.98, 1.02)
    layers = []
    for key, gain, at, start in (('jet', v['jet'], 0.0, v['jet_start']), ('pass', v['bed'], 0.02, v['start'])):
        x = _layer(key, start, seconds, f, v['tail'])
        if x is None:
            return None
        layers.append((x, at, gain))
    body = mix(seconds + 0.1, *layers)
    t = np.arange(n(seconds)) / RATE  # the air of the whoosh on top: the recordings are nearly all below 1 kHz
    air = band(noise(rng, seconds), lo=1200, hi=6500) * np.minimum(t / 0.25, 1) ** 1.5 * np.exp(-np.maximum(t - 0.25, 0) / (seconds * 0.35))
    return body / (np.abs(body).max() or 1.0) + v['air'] * np.pad(air, (0, len(body) - len(air)))


def volley_body(v: dict, rng) -> np.ndarray | None:
    """A salvo or a pod volley: the rockets leave one after another, each a short burst of thruster, under one long pass-by that swells and
    recedes over the lot, the Interceptor's change and wind. None without the library."""
    bed = launch_body(dict(v, jet=v['jet'] * 0.45), rng)
    if bed is None:
        return None
    f = v['pitch']
    shots = []
    for i in range(v['count']):
        x = _layer('jet', v['jet_start'] + 0.15 * i, 0.7, f * rng.uniform(0.95, 1.05), 0.3)
        shots.append((x, i * v['gap'] * rng.uniform(0.85, 1.15), 0.8))
    return mix(len(bed) / RATE + 0.1, (bed, 0, 1.0), *shots)


# ---------- Null Directive: the machine faction's weapons, deaths and loops ----------
# Moved here from the pilot (tools/audio/null_pilot.py, 2026-10-26). A machine has no breath and no cry: relay and servo clicks, coil whine,
# sparks and plates. Each recipe is a function of the rng alone like every other entry of WEAPONS, so a unit's three takes differ by seed.

def tone(f, seconds: float, harmonics: int = 1) -> np.ndarray:
    """A sine with `harmonics` partials (each 1/h), at a fixed `f` Hz or along an array of Hz (one per sample)."""
    freq = np.full(n(seconds), float(f)) if np.isscalar(f) else np.asarray(f, dtype=float)
    ph = 2 * np.pi * np.cumsum(freq) / RATE
    return sum(np.sin(h * ph) / h for h in range(1, harmonics + 1))


def clicks(rng, count: int, seconds: float, lo: float, hi: float, tick: float = 0.004, density: float = 1.0) -> np.ndarray:
    """Scattered clicks (band-passed noise ticks) over `seconds`: sparks, welding, a leg's tap."""
    out = np.zeros(n(seconds))
    for _ in range(count):
        at = n(rng.uniform(0, seconds - tick - 0.001))
        c = band(noise(rng, tick), lo=lo, hi=hi) * env(n(tick), 0.0003, tick / 3) * rng.uniform(0.3, 1.0) * density
        out[at:at + len(c)] += c
    return out


def ring(x: np.ndarray, period_s: float = 0.0011, feedback: float = 0.55, wet: float = 0.45) -> np.ndarray:
    """A steel tube's ring on a sound: a feedback comb (a resonance at 1 / `period_s` Hz and its multiples), mixed in at `wet`."""
    d = max(2, n(period_s))
    return x + wet * signal.lfilter([1.0], [1.0] + [0.0] * (d - 1) + [-feedback], x)


def saw_whine(rng, seconds: float, f_start: float, f_end: float, teeth: float = 46.0, grit_gain: float = 0.35, tone_gain: float = 1.0) -> np.ndarray:
    """A spinning blade: a harmonic saw tone gliding f_start to f_end, chopped by its teeth."""
    f = np.interp(np.arange(n(seconds)) / RATE, [0, seconds * 0.3, seconds], [f_start, f_start * 1.5, f_end])
    t = np.arange(n(seconds)) / RATE
    chop = 0.65 + 0.35 * np.sign(np.sin(2 * np.pi * teeth * t))
    grit = band(noise(rng, seconds), lo=2000, hi=8000) * grit_gain
    return band(tone(f, seconds, harmonics=7) * tone_gain * chop + grit * chop, lo=250, hi=9000) / 2.5


def mains_hum(seconds: float, f: float = 50.0) -> np.ndarray:
    """A transformer's hum: the mains and its harmonics, the second slightly detuned so they beat."""
    t = np.arange(n(seconds)) / RATE
    return (0.5 * np.sin(2 * np.pi * f * t) + 0.9 * np.sin(2 * np.pi * (2 * f + 0.7) * t) + 0.8 * np.sin(2 * np.pi * 3 * f * t)
            + 0.6 * np.sin(2 * np.pi * 5 * f * t) + 0.4 * np.sin(2 * np.pi * 8 * f * t))


def null_rifle(rng):
    """The Stalker's rifle: a coil charging (a rising whine), four rounds of a recorded auto rifle (one higher and drier than the humans' guns)
    with a steel ring on the report, and the spent cells ticking after."""
    charge = tone(np.linspace(700, 2600, n(0.12)), 0.12) * env(n(0.12), 0.05, 0.1) * 0.2
    rounds = burst(rng, 4, 0.075, caliber=0.8, jitter=0.15, body_hi=1500)
    rec = pick('auto', 5, rng)
    x = over(rounds, None if rec is None else rec_burst(rng, head(repitch(rec, 1.12), 0.9), 4, 0.075), 0.4, 1.0, at=0.0)
    y = ring(x, 0.0011)
    x = y * (np.abs(x).max() / (np.abs(y).max() or 1.0))  # the ring colours the report, it does not make it louder
    return mix(len(x) / RATE + 0.2, (charge, 0, 1.0), (x, 0.1, 1.0), (clicks(rng, 5, 0.3, 3000, 9000, density=0.5), 0.5, 0.5))


def null_rocket(rng):
    """The Packet's rocket on the Interceptor's recipe (the thruster and the pass-by that swells and recedes), one small rocket a little higher
    and shorter, then the launcher resetting: a servo whine and latch clacks after the motor dies."""
    v = rocket_voice(1.06, seconds=1.4, start=1.0, jet=0.95, bed=0.8, ig=1.1, air=0.2)
    body = launch_body(v, rng)
    if body is None:
        return rocket(rng)
    beep = np.sin(2 * np.pi * v['beep'] * np.arange(n(0.05)) / RATE) * env(n(0.05), 0.002, 0.02)
    at = 0.1 + len(body) / RATE - 0.15  # under the thruster's thinning wind: a shot is not 2.5 s long
    clack = kenney('impactMetal_light_*.ogg', int(rng.integers(0, 5)))
    whine = band(tone(np.linspace(380, 1100, n(0.28)), 0.28, harmonics=3), lo=300, hi=3000) * env(n(0.28), 0.04, 0.2) * 0.25
    layers = [(ignition(rng, v['ig']), 0.1, 0.8), (body, 0.1, 1.0), (beep, 0, 0.15), (beep, 0.07, 0.15), (whine, at, 1.0)]
    if clack is not None:
        layers += [(head(clack, 0.12), at + 0.25, 0.8), (head(clack, 0.1), at + 0.4, 0.6)]
    return mix(at + 0.65, *layers)


def null_saw(rng):
    """The Ripper's saw arm biting: the blade's whine bending up as it speeds, a heavy metal bite, a grinding scrape and sparks."""
    whine = saw_whine(rng, 0.7, float(rng.uniform(900, 1100)), 640, grit_gain=1.6, tone_gain=0.45)
    bite = kenney('impactMetal_heavy_*.ogg', int(rng.integers(0, 5)))
    t = np.arange(n(0.6)) / RATE
    scrape = band(noise(rng, 0.6), lo=1200, hi=6500) * env(len(t), 0.02, 0.3) * (0.6 + 0.4 * np.sign(np.sin(2 * np.pi * 52 * t)))
    layers = [(whine * env(len(whine), 0.03, 0.6), 0.0, 0.9), (scrape, 0.2, 1.0), (clicks(rng, 14, 0.7, 2500, 8000, density=0.8), 0.25, 0.4),
              (sweep_low(rng, 170, 60, 0.2, 0.05), 0.2, 0.7)]
    if bite is not None:
        layers.append((head(bite, 0.5), 0.2, 0.75))
    return mix(1.0, *layers)


def null_turret(rng):
    """The Sentinel's gun: a servo clunk as the barrel settles, a rail crack and a light cannon's thump on top of it, a capacitor's discharge
    ticking away after."""
    clunk = kenney('impactMetal_heavy_*.ogg', int(rng.integers(5, 10)))
    rail = fit(recorded('rail_rifle_loud', rail_rifle(rng, loud=True), rng, 2), 1.6)
    thump = fit(recorded('cannon_light', cannon(rng, 0.75), rng, 2), 1.6)
    shot = mix(max(len(rail), len(thump)) / RATE, (rail, 0, 1.0), (thump, 0, 0.5))
    layers = [(shot, 0.08, 1.0), (clicks(rng, 7, 0.4, 3000, 9000, density=0.45), 0.35, 0.5)]
    if clunk is not None:
        layers.append((head(clunk, 0.2) * 0.5, 0.0, 0.5))
    return mix(len(shot) / RATE + 0.5, *layers)


WEAPONS.update({'null_rifle': null_rifle, 'null_rocket': null_rocket, 'null_saw': null_saw, 'null_turret': null_turret})


# Null Directive, second round (2026-11-03): the Spindle, Phalanx, Auger and Mandate. Each is a recipe of its own, so no two machines share a gun.
def null_sniper(rng):
    """The Spindle's long rifle: a coil charging slowly (a thin whine climbing to 3.2 kHz), one heavy bolt-rifle report pitched down with a steel ring on it
    and a long thinning room, then the spent cell venting in a hiss and a few ticks."""
    charge = tone(np.linspace(500, 3200, n(0.3)), 0.3) * env(n(0.3), 0.15, 0.2) * 0.22
    crack = pick('bolt_rifle', 7, rng)
    rail = rail_rifle(rng, loud=True)
    x = over(rail, None if crack is None else head(repitch(crack, 0.9), 0.9), 0.8, 1.0, at=0.0)
    y = ring(x, 0.0014, feedback=0.6)
    x = y * (np.abs(x).max() / (np.abs(y).max() or 1.0))
    x = room(x, 0.7, 3200, 0.35)
    vent = band(noise(rng, 0.35), lo=3000, hi=9000) * env(n(0.35), 0.02, 0.12) * 0.18
    return mix(0.3 + len(x) / RATE + 0.1, (charge, 0, 1.0), (x, 0.3, 1.0), (vent, 0.45, 1.0), (clicks(rng, 4, 0.5, 3000, 8000, density=0.45), 0.8, 0.5))


def null_hammer(rng):
    """The Phalanx's hammer: a servo winding up, then a heavy plate slamming onto the target with a sub thump and a low, short shudder of the shield plate."""
    wind = band(tone(np.linspace(180, 620, n(0.28)), 0.28, harmonics=3), lo=150, hi=2500) * env(n(0.28), 0.12, 0.2) * 0.3
    slam = kenney('impactPlate_heavy_*.ogg', int(rng.integers(0, 5)))
    thump = sweep_low(rng, float(rng.uniform(95, 135)), 36, 0.35, 0.12)
    shudder = band(noise(rng, 0.5), lo=60, hi=420) * env(n(0.5), 0.01, 0.18)
    layers = [(wind, 0.0, 1.0), (thump, 0.3, 1.0), (shudder, 0.3, 0.6), (clicks(rng, 8, 0.5, 2500, 7000, density=0.5), 0.32, 0.4)]
    plate = kenney('impactPlate_medium_*.ogg', int(rng.integers(0, 5)))  # the shield plate rattling in its mount, a beat after the blow
    if plate is not None:
        layers.append((head(plate, 0.4), 0.42, 0.5))
    if slam is not None:
        layers.append((head(slam, 0.7), 0.3, 1.0))
    return mix(1.0, *layers)


def null_drill(rng):
    """The Auger's drill biting a structure: a low chopped grind that speeds up, rock-and-steel strikes under it at the bit's rate, a spray of grit."""
    grind = saw_whine(rng, 1.0, float(rng.uniform(150, 190)), 330, teeth=31, grit_gain=1.2, tone_gain=0.7)
    t = np.arange(n(1.0)) / RATE
    strike = kenney('impactMining_*.ogg', int(rng.integers(0, 5)))
    layers = [(grind * env(len(grind), 0.05, 0.9), 0.0, 0.9), (band(noise(rng, 1.0), lo=900, hi=5500) * (0.55 + 0.45 * np.sign(np.sin(2 * np.pi * 19 * t))) * env(n(1.0), 0.05, 0.6), 0.0, 0.35),
              (sweep_low(rng, 90, 45, 0.25, 0.08), 0.0, 0.6), (clicks(rng, 16, 0.9, 2000, 7000, density=0.6), 0.1, 0.4)]
    if strike is not None:
        for k in range(4):
            layers.append((head(strike, 0.22), 0.1 + 0.24 * k, 0.55))
    return mix(1.15, *layers)


def null_mandate(rng):
    """The Mandate's two weapons in one: a heavy chain gun's burst (six rounds, deep, from a recorded auto weapon pitched down) and, a beat behind it, a
    rocket leaving its rack on the same thruster recipe as the Packet's, lower and longer."""
    rounds = burst(rng, 6, 0.09, caliber=1.4, jitter=0.12, body_hi=1300)
    rec = pick('auto', 9, rng)
    gun = over(rounds, None if rec is None else rec_burst(rng, head(repitch(rec, 0.8), 0.9), 6, 0.09), 0.5, 1.0, at=0.0)
    v = rocket_voice(0.85, seconds=1.5, start=1.0, jet=1.0, bed=0.8, ig=0.9, air=0.2)
    body = launch_body(v, rng)
    layers = [(gun, 0.0, 1.0), (clicks(rng, 6, 0.4, 3000, 9000, density=0.5), 0.5, 0.5)]
    if body is not None:
        layers += [(ignition(rng, v['ig']), 0.55, 0.8), (body, 0.55, 0.9)]
        length = 0.55 + len(body) / RATE + 0.1
    else:
        length = len(gun) / RATE + 0.3
    return mix(length, *layers)


WEAPONS.update({'null_sniper': null_sniper, 'null_hammer': null_hammer, 'null_drill': null_drill, 'null_mandate': null_mandate})


# Null Directive, Veto (2026-12): the anti-air structure. A recipe of its own: a rack latch and a lock tone, then a missile on the Mandate's thruster, higher and shorter.
def null_veto(rng):
    """The Veto's missile: a rack latching open (servo whine and clicks), a rising lock tone, then one missile leaving on a bright, short thruster."""
    latch = band(tone(np.linspace(260, 900, n(0.22)), 0.22, harmonics=3), lo=200, hi=2500) * env(n(0.22), 0.1, 0.2) * 0.28
    lock = tone(np.full(n(0.18), float(rng.uniform(2300, 2700))), 0.18) * env(n(0.18), 0.02, 0.12) * 0.16
    v = rocket_voice(1.1, seconds=1.2, start=1.0, jet=1.05, bed=0.9, ig=1.0, air=0.2)
    body = launch_body(v, rng)
    layers = [(latch, 0.0, 1.0), (lock, 0.2, 1.0), (clicks(rng, 5, 0.3, 3000, 9000, density=0.5), 0.05, 0.5)]
    if body is not None:
        layers += [(ignition(rng, v['ig']), 0.4, 0.8), (body, 0.4, 0.9)]
        length = 0.4 + len(body) / RATE + 0.1
    else:
        length = 0.8
    return mix(length, *layers)


WEAPONS['null_veto'] = null_veto


def die_machine(rng, heavy: bool, seed: int) -> np.ndarray:
    """A machine dying: a short electrical pop, sparks, a servo winding down (a falling whine that stutters as the drive fails) and the casing
    collapsing, plates and then loose metal. A `heavy` one (a tracked or walking machine) is lower, longer and ends in a bigger collapse."""
    seconds = 0.95 if heavy else 0.8
    f0 = 520 if heavy else 1100
    stutter = 0.65 + 0.35 * np.sign(np.sin(2 * np.pi * np.linspace(9, 3, n(seconds)).cumsum() / RATE))
    wind = band(tone(np.geomspace(f0, 55, n(seconds)), seconds, harmonics=3), lo=60, hi=6000) * np.linspace(1, 0, n(seconds)) ** 1.4 * stutter * 0.2
    pop = explosion(rng, 0.5 if heavy else 0.25, kenney('explosionCrunch_*.ogg', seed) if heavy else None)[: n(0.5)]
    sparks = clicks(rng, 22 if heavy else 14, seconds, 2500, 9000, density=0.9)
    plate = kenney('impactPlate_heavy_*.ogg' if heavy else 'impactPlate_medium_*.ogg', seed)
    loose = kenney('impactMetal_light_*.ogg', seed + 2)
    layers = [(pop, 0.0, 0.5), (sparks, 0.02, 0.5), (wind, 0.05, 1.0), (sweep_low(rng, 120 if heavy else 180, 45, 0.4, 0.1), 0.3, 0.8)]
    if plate is not None:
        layers.append((head(plate, 0.7), 0.35, 1.3))
    if loose is not None:
        layers += [(head(loose, 0.15), 0.8, 0.8), (head(loose, 0.12), 1.0, 0.6)]
    return mix(1.9 if heavy else 1.5, *layers)



def recorded(recipe: str, base: np.ndarray, rng, slot: int) -> np.ndarray:
    """A recipe's synthesised take with its recorded layer."""
    p = lambda pool, f=1.0: (lambda x: None if x is None else repitch(x, f))(pick(pool, slot, rng))  # noqa: E731
    if recipe == 'carbine':
        r = p('semi_rifle')
        return over(base, None if r is None else rec_burst(rng, r, 3, 0.07), 0.45, 1.0, at=0.0)
    if recipe == 'rifle':
        return over(base, p('bolt_rifle'), 0.4, 1.0, at=0.0)
    if recipe in ('rifle_auto', 'lmg', 'hmg'):
        count, gap, f = {'rifle_auto': (5, 0.085, 1.0), 'lmg': (6, 0.075, 0.95), 'hmg': (5, 0.1, 0.78)}[recipe]
        r = p('auto', f)
        return over(base, None if r is None else rec_burst(rng, r, count, gap), 0.5 if recipe == 'hmg' else 0.4, 1.0, at=0.0)
    if recipe in ('rail_rifle', 'rail_rifle_loud'):
        crack = p('bolt_rifle', 1.25)
        x = over(base, None if crack is None else head(crack, 0.5), 1.0, 0.55, at=0.15)
        return over(x, p('beam', 1.4), 1.0, 0.3, at=0.15)
    if recipe in ('coilgun', 'coilgun_heavy'):
        return over(base, p('plasma', 0.8 if recipe == 'coilgun_heavy' else 1.0), 1.0, 0.7)
    if recipe in ('cannon', 'cannon_light', 'cannon_twin', 'howitzer', 'howitzer_big'):
        f = {'cannon_light': 0.75, 'cannon': 0.65, 'cannon_twin': 0.62, 'howitzer': 0.55, 'howitzer_big': 0.48}[recipe]
        x = over(base, p('blast', f + 0.1), 1.0, 0.7)
        crack = p('bolt_rifle', f)
        return over(x, None if crack is None else head(crack, 0.8), 1.0, 0.45)
    if recipe == 'autocannon':
        r = p('shotgun', 0.7)
        return over(base, None if r is None else rec_burst(rng, r, 4, 0.12), 0.6, 1.0, at=0.0)
    if recipe == 'rotary':
        r = p('pistol', 0.95)
        return over(base, None if r is None else rec_burst(rng, head(r, 0.6), 24, 1 / 22, jitter=0.04), 0.6, 0.8, at=0.15)
    if recipe in ('rocket', 'missile'):
        missile = recipe == 'missile'
        v = ROCKET_VOICES[slot % len(ROCKET_VOICES)]
        body = launch_body(v, rng)
        if body is None:
            return base
        beep = np.sin(2 * np.pi * v['beep'] * np.arange(n(0.05)) / RATE) * env(n(0.05), 0.002, 0.02)  # the seeker locking, ahead of the motor
        lead = 0.1 if missile else 0.0
        parts = [(ignition(rng, v['ig']), lead, 0.8), (body, lead, 1.0)] + ([(beep, 0, 0.15), (beep, 0.07, 0.15)] if missile else [])
        return mix(lead + len(body) / RATE + 0.1, *parts)
    if recipe in ('salvo', 'rocket_pods'):
        v = ROCKET_VOICES[slot % len(ROCKET_VOICES)]
        body = volley_body(v, rng)
        if body is None:
            return base
        return mix(len(body) / RATE + 0.1, (ignition(rng, v['ig']), 0, 0.8), (body, 0, 1.0))
    if recipe == 'flame':
        return over(base, p('jet', 0.8), 1.0, 0.5, at=0.0)
    if recipe == 'throw':
        r = p('shotgun', 0.55)
        return over(base, None if r is None else head(r, 0.5), 1.0, 0.5)
    if recipe in ('laser', 'twin_laser'):
        r = p('laser')
        if r is None:
            return base
        if recipe == 'twin_laser':
            r = mix(len(r) / RATE + 0.1, (r, 0, 1.0), (repitch(r, 1.06), 0.09, 0.85))
        return over(base, r, 0.35, 1.0, at=0.0)
    if recipe == 'heavy_laser':
        return over(base, p('beam'), 0.4, 1.0, at=0.0)
    if recipe in ('suppressed', 'suppressed_bright'):
        # a different pistol's report under the thup, with a short room round it. Left at a quarter second and dry the shot is a click to a
        # classifier. The first is the heavy one (a deep .45, dull, a long room); the other a small bright round with a gas hiss on the end.
        bright = recipe == 'suppressed_bright'
        r = pick('pistol', 3 if bright else slot, rng)  # the bright one always draws the .22
        if r is None:
            return base
        r = repitch(r, 1.05 if bright else 0.85)
        x = over(base, band(head(r, 0.5 if bright else 0.6), hi=4500 if bright else 2200), 1.0, 0.8, at=0.0)
        hiss = band(noise(rng, len(x) / RATE), lo=1500, hi=6000) * env(len(x), 0.01, 0.15) * np.abs(x).max()
        x = x + (0.25 if bright else 0.1) * hiss
        return room(x, 0.35 if bright else 0.45, 4500 if bright else 2200, 0.35 if bright else 0.4)
    if recipe == 'bomb':  # the bomber passing over as it lets go
        r = p('jet', 0.7 + 0.12 * slot)
        return over(repitch(base, SLOT_PITCH[slot % len(SLOT_PITCH)]), r, 1.0, 0.45, at=0.0)
    if recipe in ('spray', 'spray_wet'):  # a little lower per sprayer; the droplets are what make it wet, so it stays close to 1
        return repitch(base, SPRAY_PITCH[slot % len(SPRAY_PITCH)])
    if recipe in ('lmg_light', 'lmg_heavy'):
        light = recipe == 'lmg_light'
        r = p('auto', 1.3 if light else 0.7)
        count, gap = (8, 0.055) if light else (5, 0.105)
        return over(base, None if r is None else rec_burst(rng, r, count, gap), 0.35 if light else 0.5, 1.0, at=0.0)
    if recipe == 'drone_gun':
        r = p('small_laser', 1.4)
        return over(base, None if r is None else rec_burst(rng, head(r, 0.2), 3, 0.08), 0.6, 0.7, at=0.0)
    if recipe == 'conductor_gun':  # the same small-laser recording as before under the two soft zaps, quieter
        r = p('small_laser', 1.1)
        return over(base, None if r is None else rec_burst(rng, head(r, 0.14), 2, 0.09), 0.9, 0.35, at=0.0)
    if recipe == 'pulse':
        r = p('field', 0.8)
        return over(base, None if r is None else head(r, 1.0), 1.0, 0.6, at=0.18)
    if recipe == 'suicide':
        return repitch(base, SLOT_PITCH[slot % len(SLOT_PITCH)])
    return base  # microwave, jammer: one unit each, the recipe alone


# a voice for each unit sharing a recipe with no recording of its own
SLOT_PITCH = (1.0, 0.84, 1.18, 0.72)
SPRAY_PITCH = (1.0, 0.92, 1.08, 0.96)


def render_weapon(recipe: str, seed: int, slot: int | None = None) -> np.ndarray:
    """A take of a recipe; with a slot (the unit's place among the units sharing the recipe), with that unit's recorded layer."""
    rng = np.random.default_rng(seed)
    base = WEAPONS[recipe](rng)
    return base if slot is None else fit(recorded(recipe, base, rng, slot), MAX_LEN.get(recipe, 1.6))


# the longest a shot may ring: a game plays several at once, and a recording's full outdoor tail runs for seconds
MAX_LEN = {'suicide': 3.0, 'pulse': 1.6, 'cannon': 2.2, 'cannon_twin': 2.4, 'howitzer': 2.8, 'howitzer_big': 3.2, 'coilgun': 2.4, 'coilgun_heavy': 2.6, 'salvo': 2.2,
           'rocket_pods': 2.2, 'rocket': 2.0, 'null_rifle': 1.4, 'null_rocket': 2.1, 'null_saw': 1.2, 'null_turret': 2.2, 'null_sniper': 2.4, 'null_hammer': 1.2, 'null_drill': 1.3, 'null_mandate': 2.6, 'null_veto': 2.2, 'missile': 2.1, 'rotary': 2.2, 'flame': 1.8, 'heavy_laser': 2.0, 'autocannon': 1.9}


def fit(x: np.ndarray, max_s: float, floor_db: float = -48.0) -> np.ndarray:
    """Ends a take where it has died away (`floor_db` under its peak) or at `max_s`, with a fade so the cut is not heard."""
    peak = np.abs(x).max() or 1.0
    loud = np.where(np.abs(x) > peak * 10 ** (floor_db / 20))[0]
    end = min(len(x), n(max_s), (loud[-1] + n(0.05)) if loud.size else len(x))
    out = x[:end].copy()
    f = min(end, max(n(0.06), int(end * 0.25)))
    out[end - f:] *= np.linspace(1, 0, f) ** 1.5
    return out


LAYER_POOL = {'carbine': 'semi_rifle', 'rifle': 'bolt_rifle', 'rifle_auto': 'auto', 'lmg': 'auto', 'hmg': 'auto', 'rail_rifle': 'bolt_rifle',
              'rail_rifle_loud': 'bolt_rifle', 'coilgun': 'plasma', 'coilgun_heavy': 'plasma', 'cannon': 'blast', 'cannon_light': 'blast',
              'cannon_twin': 'blast', 'howitzer': 'blast', 'howitzer_big': 'blast', 'autocannon': 'shotgun', 'rotary': 'pistol', 'rocket': 'launch',
              'missile': 'launch', 'salvo': 'launch', 'rocket_pods': 'launch', 'flame': 'jet', 'throw': 'shotgun', 'laser': 'laser',
              'twin_laser': 'laser', 'heavy_laser': 'beam', 'suppressed': 'pistol', 'suppressed_bright': 'pistol', 'spray_wet': 'spray', 'lmg_light': 'auto', 'lmg_heavy': 'auto', 'bomb': 'jet', 'drone_gun': 'small_laser', 'swarm_zap': 'small_laser', 'conductor_gun': 'small_laser',
              'pulse': 'field'}


# ---------- structure selects and the interface ----------
# A structure answers selection with its faction's signature and a layer for what it does; the UI set is Kenney's interface sounds (CC0).
RULES = os.path.join(ROOT, 'content/packs/u2050-rules/rules/objects.json')
_K = 'kenney/files'
SIGNATURE = {  # faction -> the files its structures' selects start from
    'Argent': [f'{_K}/interface/Audio/confirmation_00{i}.ogg' for i in (1, 2, 3, 4)] + [f'{_K}/interface/Audio/select_00{i}.ogg' for i in (1, 3, 5, 7)],
    'Kiln': [f'{_K}/impact/Audio/impactMetal_heavy_00{i}.ogg' for i in range(5)] + [f'{_K}/impact/Audio/impactPlate_heavy_00{i}.ogg' for i in range(3)],
    'Fray': [f'{_K}/interface/Audio/glitch_00{i}.ogg' for i in (1, 2, 3, 4)] + [f'{_K}/interface/Audio/scratch_00{i}.ogg' for i in (1, 2, 3, 4)],
    # Null Directive: cold and electrical. Kenney's force fields are the body (a low discharge hum, 160 to 270 Hz); `select_sound` lays one of the
    # retro lasers over it as the electrical top (0.8 to 3 kHz), because every other faction's select is brighter than a force field alone.
    'NullDirective': [f'{_K}/sci-fi/Audio/forceField_00{i}.ogg' for i in range(5)],
}
MACHINE_ZAP = [f'{_K}/sci-fi/Audio/laserRetro_00{i}.ogg' for i in range(5)]
MACHINE_ROLES = {  # the roles of the machine faction's structures by name (the other factions' words in ROLE_WORDS do not fit: a Core is not a Command Hub)
    'Core': 'comms', 'Reactor': 'power', 'Fabricator': 'factory', 'Intake': 'factory', 'Sentinel': 'defense', 'Veto': 'defense',
    'Blackout': 'power',  # a capacitor mast: it hums like the Reactor
}
MACHINE_FACTION = 'u2050.FactionNullDirective'
ROLE_WORDS = [  # (pattern in the structure's name, role)
    ('Fusion|Furnace|Silo|Power', 'power'), ('Foundry|Assembly|DrillYard|ChopShop|Warren|Compound|Workshop|Supply|Depot|Dock|Cache|Bazaar|Scrapyard', 'factory'),
    ('Turret|Battery|Nest|Interceptor|Lightwall|Blockhouse|Hailstorm|Lance|Tripwire|SnarePost', 'defense'), ('Wall|Barricade|TankTrap', 'wall'),
    ('Command|Ops|Hub|Bunker|Center|Broadcast|Mast|Data|Muster|Hideout|Camp', 'comms'), ('Airstrip|FlightDeck|DropPad', 'air'),
]
ROLE_LAYER = {
    'power': [f'{_K}/sci-fi/Audio/spaceEngineLow_00{i}.ogg' for i in range(5)],
    'factory': [f'{_K}/sci-fi/Audio/engineCircular_00{i}.ogg' for i in range(5)] + [f'{_K}/impact/Audio/impactMining_00{i}.ogg' for i in range(3)],
    'defense': [f'{_K}/interface/Audio/switch_00{i}.ogg' for i in (1, 2, 3, 4, 5)],
    'wall': [f'{_K}/impact/Audio/impactPlate_medium_00{i}.ogg' for i in range(5)],
    'comms': [f'{_K}/sci-fi/Audio/computerNoise_00{i}.ogg' for i in range(4)],
    'air': [f'{_K}/sci-fi/Audio/spaceEngineSmall_00{i}.ogg' for i in range(5)],
}
UI = {  # event -> its takes (Kenney Interface Sounds and UI Audio, CC0)
    'UiClick': [f'{_K}/interface/Audio/click_00{i}.ogg' for i in (1, 2, 3)],
    'UiQueueAdd': [f'{_K}/interface/Audio/select_00{i}.ogg' for i in (2, 4, 6)],
    'UiQueueCancel': [f'{_K}/interface/Audio/back_00{i}.ogg' for i in (1, 2, 3)],
    'UiPlaceOk': [f'{_K}/interface/Audio/drop_00{i}.ogg' for i in (1, 2, 3)],
    'UiPlaceInvalid': [f'{_K}/interface/Audio/error_00{i}.ogg' for i in (1, 3, 5)],
    'UiInsufficientFunds': [f'{_K}/interface/Audio/error_00{i}.ogg' for i in (6, 7, 8)],
}


def structures(path: str = RULES) -> list[tuple[str, str, str]]:
    """(event stem, faction, role) of every 2050 structure in the ruleset."""
    import re
    out = []
    for e in json.load(open(path))['entries']:
        if e.get('category') != 'structure' or 'prop' in e.get('kinds', []):
            continue  # scenery props (trees, rocks, civilian blocks) are not a faction's buildings: no select sound of theirs
        name = e['id'].split('.', 1)[1]
        faction = (e.get('faction') or '').split('Faction')[-1] or 'Argent'
        role = next((r for pat, r in ROLE_WORDS if re.search(pat, name)), 'comms')
        if faction == 'NullDirective':
            role = MACHINE_ROLES.get(name, role)
        out.append((name, faction if faction in SIGNATURE else 'Argent', role))
    return out


def select_sound(faction: str, role: str, slot: int, take: int) -> np.ndarray | None:
    """A structure's select: its faction's signature, a short layer for its role, varied by structure (slot) and take."""
    rng = np.random.default_rng(slot * 31 + take)
    sig_files, role_files = SIGNATURE[faction], ROLE_LAYER[role]
    sig = recording(sig_files[(slot + take) % len(sig_files)])
    lay = recording(role_files[(slot * 2 + take) % len(role_files)])
    if sig is None:
        return None
    USED.add(sig_files[(slot + take) % len(sig_files)])
    sig = repitch(sig, rng.uniform(0.92, 1.08))
    x = sig
    if lay is not None:
        USED.add(role_files[(slot * 2 + take) % len(role_files)])
        lay = head(repitch(lay, rng.uniform(0.9, 1.1)), 0.7)
        lay = lay * env(len(lay), 0.03, 0.25)
        x = mix(max(len(sig), len(lay)) / RATE + 0.05, (sig, 0, 0.9), (lay, 0.02, 0.45))
    if faction == 'NullDirective':
        zap = recording(MACHINE_ZAP[(slot + take) % len(MACHINE_ZAP)])  # the electrical top
        if zap is not None:
            USED.add(MACHINE_ZAP[(slot + take) % len(MACHINE_ZAP)])
            x = mix(max(len(x), len(zap)) / RATE, (x, 0, 0.5), (head(zap, 0.3), 0.0, 1.0))
        if role == 'power':  # the Reactor is a hum: a transformer under the force field
            hum = band(mains_hum(0.9, 50.0 * (1 + 0.05 * (take - 1))), lo=40, hi=600) * env(n(0.9), 0.08, 0.5) * 0.5
            x = mix(max(len(x), len(hum)) / RATE, (x, 0, 0.7), (hum, 0, 0.7))
    return fit(x, 1.0)


def ui_sound(event: str, take: int) -> np.ndarray | None:
    rel = UI[event][(take - 1) % len(UI[event])]
    x = recording(rel)
    if x is not None:
        USED.add(rel)
    return x


# ---------- specials: abilities and special weapons, named by their ruleset id (docs/plans/2050-abilities.md 2.6) ----------
_JC = 'oga-jc-scifi-vol1/files/SciFi Pack Vol 1/Single_SciFi Pack Vol 1_'


def _rec(rel: str, f: float = 1.0) -> np.ndarray | None:
    x = recording(rel)
    if x is None:
        return None
    USED.add(rel)
    return repitch(x, f)


def _beep(freq: float, seconds: float = 0.07) -> np.ndarray:
    return np.sin(2 * np.pi * freq * np.arange(n(seconds)) / RATE) * env(n(seconds), 0.002, seconds / 3)


def stun_grenade(rng, take):
    """Warden's stun grenade: a launcher thump, a bright flash-bang pop, and a ringing tone that fades."""
    thump = _rec(POOLS['shotgun'][take % 4], 0.55)
    pop = band(noise(rng, 0.2), lo=1800) * env(n(0.2), 0.0005, 0.03)
    ring = np.sin(2 * np.pi * rng.uniform(3300, 3700) * np.arange(n(1.2)) / RATE) * env(n(1.2), 0.01, 0.4) * 0.25
    layers = [(sweep_low(rng, 180, 70, 0.15, 0.04), 0, 0.7), (pop, 0.55, 1.0), (ring, 0.56, 1.0), (explosion(rng, 0.3), 0.55, 0.5)]
    if thump is not None:
        layers.append((head(thump, 0.4), 0, 0.6))
    return mix(1.9, *layers)


def paint(rng, take):
    """Lancer paints a target: three rising lock-on beeps over a thin designator beam."""
    beam = _rec(POOLS['beam'][take % len(POOLS['beam'])], 1.5)
    layers = [(_beep(1500 + 400 * i), 0.12 * i, 0.5) for i in range(3)] + [(_beep(2900, 0.18), 0.4, 0.55)]
    if beam is not None:
        b = head(beam, 0.9)
        layers.append((b * env(len(b), 0.05, 0.4), 0.0, 0.35))
    return mix(1.1, *layers)


def charge_plant(rng, take, remote: bool):
    """Wraith plants a breach charge: a magnetic clank, then a timer's ticks or a remote detonator's armed chirp."""
    clank = kenney('impactMetal_light_*.ogg', take + (3 if remote else 0))
    layers = [] if clank is None else [(clank, 0, 0.9)]
    if remote:
        layers += [(_beep(2200, 0.05), 0.25, 0.45), (_beep(3000, 0.05), 0.32, 0.45),
                   (band(noise(rng, 0.12), lo=1500, hi=4000) * env(n(0.12), 0.002, 0.03), 0.42, 0.25)]
    else:
        layers += [(_beep(1800, 0.04), 0.25 + 0.22 * i, 0.4) for i in range(4)]
    return mix(1.3, *layers)


def breach(rng, take):
    """A breach charge going off: a sharp, cracking blast with metal debris."""
    crack = band(noise(rng, 0.05), lo=2000) * env(n(0.05), 0.0002, 0.01)
    metal = kenney('impactMetal_heavy_*.ogg', take + 7)
    x = mix(3.0, (explosion(rng, 1.0, kenney('explosionCrunch_*.ogg', take + 2)), 0, 1.0), (crack, 0, 0.8))
    return x if metal is None else mix(3.0, (x, 0, 1.0), (metal, 0.2, 0.5))


def designator(rng, take):
    """Lumen's designator: a ping and a steady, humming marker beam."""
    beam = _rec(POOLS['beam'][(take + 1) % len(POOLS['beam'])], 1.25)
    hum = np.sin(2 * np.pi * 220 * np.arange(n(0.9)) / RATE) * env(n(0.9), 0.05, 0.6) * 0.3
    layers = [(_beep(2600, 0.1), 0, 0.5), (hum, 0.05, 1.0)]
    if beam is not None:
        layers.append((head(beam, 0.9), 0.05, 0.6))
    return mix(1.1, *layers)


def ground_beam(rng, take):
    """Lumen's ground beam (u2050.Weapon_LumenBeam, 400 ms between shots): a short burning pulse, a falling buzz under a hot crackle, with a recorded
    beam's front on top. Shorter and lower than the designator's marker hum, and without the anti-air zap's bright snap."""
    d = 0.4
    t = np.arange(n(d)) / RATE
    freq = 820 - 340 * (t / d)  # sags as it burns
    buzz = np.tanh(2.2 * np.sin(2 * np.pi * np.cumsum(freq) / RATE)) * (0.6 + 0.4 * np.sin(2 * np.pi * 58 * t)) * env(n(d), 0.01, 0.22) * 0.5
    crackle = band(noise(rng, d), lo=3000) * (rng.uniform(0, 1, n(d)) > 0.93) * env(n(d), 0.005, 0.2)
    beam = _rec(POOLS['beam'][(take + 2) % len(POOLS['beam'])], 1.6 + 0.05 * take)
    layers = [(buzz, 0, 1.0), (crackle, 0.02, 0.6), (sweep_low(rng, 170, 90, 0.12, 0.04), 0, 0.5)]
    if beam is not None:
        layers.append((head(beam, 0.3) * env(n(0.3), 0.004, 0.18), 0, 0.55))
    return fit(mix(0.45, *layers), 0.45)


def shutdown(rng, take):
    """Splicer shuts a building down: a falling power-down whine, data glitches and a dying electrical crackle."""
    down = _rec(_JC + 'Energy Power Down_Short_var 1.wav', 0.85 + 0.1 * take)
    glitch = _rec(f'kenney/files/interface/Audio/glitch_00{1 + take % 4}.ogg')
    whine = np.sin(synth._sweep(1800, 120, 0.9, curve=2)) * env(n(0.9), 0.01, 0.5) * 0.3
    crackle = band(noise(rng, 0.8), lo=2500) * (rng.uniform(0, 1, n(0.8)) > 0.97) * env(n(0.8), 0.01, 0.3)
    layers = [(whine, 0, 1.0), (crackle, 0.1, 0.5)]
    if down is not None:
        layers.append((down, 0, 0.8))
    if glitch is not None:
        layers.append((glitch, 0.05, 0.6))
    return mix(1.6, *layers)


def cash(rng, take):
    """Income paid (a Drop Pad's crate, a Bazaar's period): two soft bell notes a fifth apart, the second just behind the first, sines with a
    faint octave and a short airy tick on the front. Quiet by design: a Drop Pad pays every 24 s and a Bazaar every 12 s, for the whole game."""
    f = (1318.5, 1480.0, 1174.7)[take % 3]  # E6, F#6, D6: a different pleasant start per take

    def bell(freq: float, seconds: float) -> np.ndarray:
        t = np.arange(n(seconds)) / RATE
        x = np.sin(2 * np.pi * freq * t) + 0.3 * np.sin(2 * np.pi * 2 * freq * t) * np.exp(-t / 0.05)
        return x * env(len(t), 0.004, seconds / 3.2)

    tick = band(noise(rng, 0.012), lo=2500, hi=5500) * env(n(0.012), 0.0008, 0.003)
    x = mix(0.36, (bell(f, 0.22), 0, 1.0), (bell(f * 1.5, 0.26), 0.06, 0.8), (tick, 0, 0.25))
    return band(x, hi=5200)


def cargo_flyby(rng, take):
    """The Drop Pad's cargo drone passing over as it lets go of its crate: a rotor hum that falls in pitch (Doppler) and fades, wind behind it, and
    a soft latch at the release. Starts at the pad, where the drone is when the engine reports the delivery, and goes away."""
    seconds = 1.8
    t = np.arange(n(seconds)) / RATE
    f0 = (300.0, 270.0, 335.0)[take % 3] * rng.uniform(0.97, 1.03)
    freq = f0 * (1.0 - 0.17 * (1 - np.exp(-t / 0.55)))  # falling as it leaves
    ph = 2 * np.pi * np.cumsum(freq) / RATE
    hum = sum(np.sin(h * ph) / h ** 0.7 for h in range(1, 10)) * (1 + 0.3 * np.sin(2 * np.pi * 17 * t))  # nine partials, a 17 Hz blade flutter
    wind = band(noise(rng, seconds), lo=600, hi=3000)
    body = band(hum * 0.3 + wind * 0.18, hi=4500) * env(len(t), 0.07, 0.55)
    latch = kenney('impactSoft_medium_*.ogg', take)
    layers = [(body, 0, 0.25)]
    engine_rel = f'kenney/files/sci-fi/Audio/spaceEngineSmall_00{take % 3}.ogg'  # a small recorded engine under the synthesised hum, falling in pitch as it goes
    engine = recording(engine_rel)
    if engine is not None:
        USED.add(engine_rel)
        engine = band(repitch(engine, 1.0)[: n(seconds)], hi=4500)
        engine = engine * env(len(engine), 0.12, 1.0)
        layers.append((engine, 0, 1.0))
    if latch is not None:
        layers.append((head(band(band(latch, lo=700), hi=3000), 0.18), 0.02, 0.22))
    out = mix(seconds, *layers)
    return out * env(len(out), 0.05, 0.65)  # the whole pass fades with distance, whatever the recording under it does


# ---------- hacking and modes (2026-10-27) ----------
# Promoted from the Null Directive pilot (tools/audio/null_pilot.py keeps its audition entry points) as faction-neutral events: any faction's hacker bay, target and
# Firewall upgrade sound the same. solar.io had not rated the pilot auditions when these were promoted; the recipes are as auditioned. Each is (rng, take) -> a take.

def _square(f, seconds: float) -> np.ndarray:
    return np.sign(tone(f, seconds))


def hack_launch(rng, take: int = 1) -> np.ndarray:
    """A hack leaving the Core: a rising run of square-wave data blips with glitch bursts, then a fast upward sweep that is the packet leaving."""
    steps, step = 18, 0.028
    scale = (1.1225, 1.0595, 1.0905)[(take - 1) % 3]
    layers = []
    for i in range(steps):
        blip = _square(380 * scale ** (i + rng.integers(0, 2) * 3), step) * env(n(step), 0.001, step / 2)
        layers.append((band(blip, lo=300, hi=6000) * 0.4, i * step, 1.0))
    glitch = clicks(rng, 22, steps * step, 1500, 8000, tick=0.006)
    sweep = band(np.sin(synth._sweep(300, 4200, 0.45, curve=-3)) + 0.5 * noise(rng, 0.45), lo=250, hi=8000) * env(n(0.45), 0.05, 0.25) * 0.5
    thud = sweep_low(rng, 120, 45, 0.2, 0.06)
    layers += [(glitch, 0, 0.6), (sweep, steps * step, 0.8), (thud, steps * step + 0.3, 0.5)]
    return fit(mix(steps * step + 0.85, *layers), 1.5)


def hack_incoming(rng, take: int = 1) -> np.ndarray:
    """A warning to the target: a harsh two-tone klaxon (740 and 555 Hz squares through a clipper), the second half chopped into a 22 Hz stutter."""
    tone_s = 0.19
    layers = []
    for i in range(6):
        f = (740, 555)[i % 2] * (1.0, 1.12, 1.06)[(take - 1) % 3]
        x = np.tanh(3 * _square(f, tone_s)) * env(n(tone_s), 0.004, 0.5)
        if i >= 3:
            x = x * (np.sin(2 * np.pi * 22 * np.arange(len(x)) / RATE) > -0.2).astype(float)
        layers.append((band(x, lo=300, hi=5500) * 0.35, i * tone_s, 1.0))
    layers.append((clicks(rng, 18, 6 * tone_s, 2000, 9000, tick=0.005), 0, 0.5))
    return fit(mix(6 * tone_s + 0.3, *layers), 1.6)


def firewall(rng, take: int = 1, blocked: bool = False) -> np.ndarray:
    """An upgrade: a shield rising, three bell partials (880, 1320, 1760 Hz, shifted a little per take) staggered over a noise sweep and a solid low thunk.
    `blocked` (the pilot's second take, kept for the audition only): a heavy plate clang with inharmonic partials and a short 120 Hz buzzer."""
    if not blocked:
        shift = (1.0, 1.0595, 0.9439)[(take - 1) % 3]
        layers = [(sweep_low(rng, 150, 55, 0.25, 0.08), 0.0, 0.9)]
        for i, f in enumerate((880, 1320, 1760)):
            bell = np.sin(2 * np.pi * f * shift * np.arange(n(0.7)) / RATE) * env(n(0.7), 0.003, 0.25)
            layers.append((bell, 0.12 + 0.09 * i, 0.3))
        layers.append((band(noise(rng, 0.6), lo=1200, hi=6500) * env(n(0.6), 0.25, 0.2) * 0.35, 0.0, 0.6))
        field = kenney('forceField_*.ogg', take)
        if field is not None:
            layers.append((head(field, 0.9) * 0.6, 0.05, 0.5))
        return fit(mix(1.1, *layers), 1.2)
    clang = kenney('impactPlate_heavy_*.ogg', 2)
    t = np.arange(n(0.6)) / RATE
    ringing = sum(np.sin(2 * np.pi * f * t) * a for f, a in ((523, 1.0), (1190, 0.6), (2030, 0.4))) * env(len(t), 0.001, 0.14)
    buzz = np.tanh(2 * _square(120, 0.12)) * env(n(0.12), 0.002, 0.06)
    layers = [(ringing, 0, 0.3), (buzz, 0.02, 0.5), (sweep_low(rng, 190, 60, 0.15, 0.04), 0, 0.8)]
    if clang is not None:
        layers.append((head(clang, 0.5), 0, 0.9))
    return fit(mix(0.7, *layers), 0.8)


def hack_restored(rng, take: int = 1) -> np.ndarray:
    """Systems back, the opposite of the klaxon: three soft bell pings climbing a major triad (E5, G#5, B5; a little different per take) over a low settling
    thunk and a quick burst of clean data ticks. Short and not alarming."""
    root = (659.3, 698.5, 622.3)[(take - 1) % 3]
    layers = [(sweep_low(rng, 110, 70, 0.18, 0.05), 0.0, 0.5), (clicks(rng, 10, 0.2, 2500, 7000, tick=0.004), 0.0, 0.35)]
    for i, ratio in enumerate((1.0, 1.26, 1.5)):
        t = np.arange(n(0.5)) / RATE
        ping = (np.sin(2 * np.pi * root * ratio * t) + 0.25 * np.sin(2 * np.pi * 2 * root * ratio * t) * np.exp(-t / 0.06)) * env(len(t), 0.004, 0.16)
        layers.append((ping, 0.06 + 0.08 * i, 0.4))
    return fit(mix(0.8, *layers), 0.9)


# ---------- the Blackout (2026-11-03) ----------
# Three faction-neutral stings for the Null Directive's superweapon (docs/components/blackout.md): the launcher hears the capacitor discharge, the victim a
# power-down warning and, 5 s later, the grid coming back. They are built from the grid's own sounds (the mains hum, relay clacks), so they are not the
# klaxon, the bell pings or the data blips of the hacks.

def _clack(rng):
    """One relay clack: a recorded light metal knock, or a short click when the pack is not unpacked."""
    k = kenney('impactMetal_light_*.ogg', int(rng.integers(0, 5)))
    return clicks(rng, 1, 0.02, 1500, 7000, tick=0.012, density=1.4) if k is None else head(k, 0.08)


def blackout_launch(rng, take: int = 1) -> np.ndarray:
    """The launch: the mains hum swelling under a capacitor bank charging (a whine from 180 Hz to 2.6 kHz over 1.1 s), then the discharge: a wall of arc noise
    that dies fast, a deep thump, a crack of sparks and the hum falling away to nothing."""
    f_end = 2600 * (1.0, 1.06, 0.94)[(take - 1) % 3]
    ramp = np.linspace(0.1, 1.0, n(1.1))
    charge = band(tone(np.linspace(180, f_end, n(1.1)), 1.1, harmonics=3), lo=150, hi=6000) * ramp ** 2 * 0.4
    hum = mains_hum(1.1) * ramp * 0.12
    arc = band(noise(rng, 0.7), lo=200, hi=9000) * env(n(0.7), 0.002, 0.14)
    thump = sweep_low(rng, 120, 28, 0.6, 0.2)
    tail_hum = mains_hum(0.9) * np.linspace(1.0, 0.0, n(0.9)) ** 2 * 0.1
    layers = [(charge, 0.0, 1.0), (hum, 0.0, 1.0), (arc, 1.1, 0.8), (thump, 1.1, 1.0), (clicks(rng, 28, 0.7, 2500, 9000, density=0.9), 1.12, 0.5), (tail_hum, 1.2, 1.0)]
    return fit(mix(2.2, *layers), 2.2)


def blackout_incoming(rng, take: int = 1) -> np.ndarray:
    """The warning to a victim: three low square pulses falling a step each (a brownout alarm, not the hacks' klaxon), then the power going: the hum sagging
    in pitch and level while the relays drop out one by one, each later than the last, into silence."""
    layers = []
    for i, f in enumerate((330, 262, 208)):
        f = f * (1.0, 1.06, 0.94)[(take - 1) % 3]
        x = np.tanh(2.5 * _square(f, 0.2)) * env(n(0.2), 0.005, 0.4)
        layers.append((band(x, lo=150, hi=3500) * 0.4, 0.22 * i, 1.0))
    t0 = 0.75
    layers.append((band(tone(np.linspace(110, 28, n(1.3)), 1.3, harmonics=4), lo=20, hi=900) * env(n(1.3), 0.01, 0.55) * 0.5, t0, 1.0))
    at = t0
    for i in range(7):
        at += 0.07 * (1.35 ** i)
        layers.append((_clack(rng), at, 0.6 * (0.9 ** i)))
    return fit(mix(2.4, *layers), 2.4)


def blackout_restored(rng, take: int = 1) -> np.ndarray:
    """The grid coming back: relays closing faster and faster, the hum rising from a low sag toward 100 Hz, and two soft rising tones (not the hacks' triad)
    as the lights settle."""
    layers = []
    at = 0.0
    for i in range(7):
        at += 0.34 * (0.72 ** i)
        layers.append((_clack(rng), at, 0.45 + 0.07 * i))
    layers.append((band(tone(np.linspace(30, 100, n(1.0)), 1.0, harmonics=4), lo=20, hi=900) * env(n(1.0), 0.45, 0.6) * 0.45, 0.2, 1.0))
    root = (440.0, 466.2, 415.3)[(take - 1) % 3]
    t = np.arange(n(0.5)) / RATE
    for i, ratio in enumerate((1.0, 1.5)):
        layers.append((np.sin(2 * np.pi * root * ratio * t) * env(len(t), 0.01, 0.18) * 0.3, 0.95 + 0.12 * i, 1.0))
    layers.append((mains_hum(0.7) * np.linspace(0.0, 1.0, n(0.7)) * 0.08, 0.9, 1.0))
    return fit(mix(1.9, *layers), 1.9)


def mode_pick(rng, take: int = 1, aggressive: bool = False) -> np.ndarray:
    """A mode switch: a latch click and two short tones. Defensive: a low pair falling (200 then 130 Hz). Aggressive: rising (220 then 330 Hz)."""
    f1, f2 = (220, 330) if aggressive else (200, 130)
    click = kenney('switch_*.ogg', 3 + int(aggressive) + 2 * (take - 1))
    a = np.tanh(2 * _square(f1, 0.11)) * env(n(0.11), 0.002, 0.05)
    b = np.tanh(2 * _square(f2, 0.16)) * env(n(0.16), 0.002, 0.07)
    layers = [(band(a, lo=100, hi=3000), 0.05, 0.4), (band(b, lo=100, hi=3000), 0.17, 0.45), (sweep_low(rng, 140, 70, 0.1, 0.03), 0.04, 0.5)]
    if click is not None:
        layers.append((head(click, 0.12), 0, 0.7))
    return fit(mix(0.5, *layers), 0.55)


# ---------- the Nomad's jet pack (2026-11-08) ----------
# `Ability_NomadJetPackLaunch` and `Ability_NomadJetPackLand` (docs/plans/NOMAD_JETPACK_2026-11-08.md). A rickety rocket pack, not a weapon: the launch is an ignition
# with a sputter and a lift-off burst that climbs in pitch; the landing is the thrust braking (the roar falling and kicking once) and a boot-and-dust thump.
# Layers: a buzzing, flutter-driven synthesised roar, Kenney's large space engine (CC0, not the thruster the rocket and jet weapons use), a Kenney impact for the ground.

def _pack_roar(rng, seconds: float, f0: float, f1: float, flutter: float) -> np.ndarray:
    """The pack's roar: a ragged buzz (eight partials) gliding from f0 to f1 Hz, a wash of noise on top, and a flutter of `flutter` Hz that makes it rickety."""
    t = np.arange(n(seconds)) / RATE
    freq = np.linspace(f0, f1, len(t))
    buzz = tone(freq, seconds, harmonics=8) * (1 + 0.35 * np.sin(2 * np.pi * flutter * t + rng.uniform(0, 6.28)))
    wash = band(noise(rng, seconds), lo=250, hi=3800) * (1 + 0.5 * np.sin(2 * np.pi * flutter * 0.7 * t))
    return band(buzz * 0.22 + wash * 0.55, hi=5000)


def jetpack_launch(rng, take: int = 1) -> np.ndarray:
    """Ignition and lift-off: three coughs of the igniter, a whump as it catches, then a roar that climbs in pitch and level as he rises, and thins away."""
    k = (1.0, 1.08, 0.93)[(take - 1) % 3]
    seconds = 2.1
    cough = [(band(noise(rng, 0.06), lo=300, hi=2200) * env(n(0.06), 0.003, 0.02) * 0.5, 0.05 + 0.11 * i + rng.uniform(0, 0.015), 1.0) for i in range(3)]
    whump = sweep_low(rng, 110 * k, 38, 0.5, 0.16) * 0.9
    catch = band(noise(rng, 0.35), lo=120, hi=2500) * env(n(0.35), 0.01, 0.1) * 0.7
    swell = np.concatenate([np.linspace(0.25, 1.0, n(0.9)) ** 1.5, np.linspace(1.0, 0.0, n(1.0)) ** 1.3])  # he gains speed, then leaves
    roar = _pack_roar(rng, 1.9, 70 * k, 185 * k, 21 * k) * swell
    layers = [(c, a, g) for c, a, g in cough] + [(whump, 0.4, 1.0), (catch, 0.4, 0.8), (roar, 0.4, 0.9)]
    rel = f'kenney/files/sci-fi/Audio/spaceEngineLarge_00{(take - 1) % 3}.ogg'
    engine = recording(rel)
    if engine is not None:
        USED.add(rel)
        engine = band(repitch(engine, 1.15 * k)[: n(1.6)], lo=90, hi=4500)
        layers.append((engine * env(len(engine), 0.3, 0.8), 0.45, 0.75))
    out = mix(seconds, *layers)
    return fit(out * env(len(out), 0.01, 1.4), seconds)


def jetpack_land(rng, take: int = 1) -> np.ndarray:
    """A drop-in: the roar falling in pitch as the thrust brakes, one hard kick of the retro burn just before touchdown, then the boots and a ground thump with a puff of dust."""
    k = (1.0, 0.92, 1.07)[(take - 1) % 3]
    seconds = 2.1
    fall = _pack_roar(rng, 1.2, 190 * k, 80 * k, 19 * k) * np.concatenate([np.linspace(0.45, 1.0, n(0.5)), np.linspace(1.0, 0.8, n(0.7))])
    kick = band(noise(rng, 0.28), lo=150, hi=3200) * env(n(0.28), 0.02, 0.08) * 0.9 + _pack_roar(rng, 0.28, 150 * k, 105 * k, 24) * env(n(0.28), 0.02, 0.1) * 0.5
    cut = np.concatenate([np.ones(n(1.2) - n(0.06)), np.linspace(1, 0, n(0.06))])
    thump = sweep_low(rng, 95 * k, 30, 0.5, 0.14)
    dust = band(noise(rng, 0.7), lo=500, hi=2600) * env(n(0.7), 0.02, 0.2) * 0.22
    layers = [(fall * cut[: len(fall)], 0.0, 0.8), (kick, 0.7, 1.4), (thump, 1.2, 1.2), (dust, 1.2, 1.0)]
    boots = kenney('impactPunch_heavy_*.ogg', take - 1)
    if boots is not None:
        layers.append((band(boots[: n(0.5)], hi=2500), 1.2, 1.0))
    slap = kenney('impactPlate_medium_*.ogg', take + 1)
    if slap is not None:
        layers.append((band(slap[: n(0.3)], lo=300, hi=3500), 1.22, 0.45))
    rel = f'kenney/files/sci-fi/Audio/spaceEngineLarge_00{3 + (take - 1) % 2}.ogg'
    engine = recording(rel)
    if engine is not None:
        USED.add(rel)
        engine = band(repitch(engine, 1.05 * k)[: n(1.15)], lo=80, hi=4000)
        layers.append((engine * np.linspace(0.8, 0.3, len(engine)) * cut[: len(engine)], 0.05, 0.6))
    out = mix(seconds, *layers)
    return fit(out * env(len(out), 0.01, 1.6), seconds)


# ---------- step 3 (2026-11-11): projectiles in flight, their impacts, the ground they leave, point defence and jamming ----------
# docs/plans/2050-projectiles.md. The flights and the fields are LOOPS on the munition's or field's own object (the engine starts a `<Stem>Ambient` for any object
# that has one and moves it with the object): `STEP3_LOOPS` below. The impacts, the point-defence shots and the shot-down and jam stings are one-shots (`SPECIALS`).
# All synthesised here (no library file), so nothing new needs a credit.

def _flutter(t: np.ndarray, rate: float, depth: float) -> np.ndarray:
    """A slow amplitude wobble between 1 - depth and 1 (a flame or a thruster breathing)."""
    return 1.0 - depth + depth * (0.5 + 0.5 * np.sin(2 * np.pi * rate * t))


def _whistle(t: np.ndarray, f0: float, f1: float, period: float) -> np.ndarray:
    """A tone that falls from f0 to f1 over each `period` and starts again: a shell's whistle heard as a rush. `period` divides the loop."""
    phase = (t % period) / period
    return np.sin(2 * np.pi * np.cumsum(f0 + (f1 - f0) * phase) / RATE) * (1 - phase) ** 0.5


def _bubbles(rng, total: float, count: int, lo: float, hi: float) -> np.ndarray:
    """Small rising pops scattered over the loop: a corrosive pool breathing."""
    out = np.zeros(n(total))
    pop = np.sin(synth._sweep(lo, hi, 0.05, curve=2)) * env(n(0.05), 0.002, 0.02)
    for _ in range(count):
        at = n(rng.uniform(0, total - 0.1))
        out[at:at + len(pop)] += pop[:len(out) - at] * rng.uniform(0.3, 0.8)
    return out


def _loop_guided(rng, total: float) -> np.ndarray:
    """A guided missile in flight: a thruster's hiss flickering, a thin whine over it, and a low body of rushing air."""
    t = np.arange(n(total)) / RATE
    return (band(noise(rng, total), lo=2000, hi=7000) * 0.18 * _flutter(t, 9.0, 0.5)
            + np.sin(2 * np.pi * 760 * t + 6 * np.sin(2 * np.pi * 1.3 * t)) * 0.08 * _flutter(t, 3.0, 0.4)
            + band(noise(rng, total), lo=200, hi=900) * 0.25)


def _loop_rocket(rng, total: float) -> np.ndarray:
    """An unguided rocket: a rough roar over a thrum, with the grit of the motor cracking through (rougher and lighter than the missile)."""
    t = np.arange(n(total)) / RATE
    roar = band(noise(rng, total), lo=250, hi=3200) * 0.35 * _flutter(t, 4.0, 0.3)
    return (np.tanh(1.6 * roar) * 0.7 + tone(118, total, harmonics=2) * 0.12
            + clicks(rng, int(total * 40), total, 1500, 6000, tick=0.003, density=0.4))


def _loop_ballistic(rng, total: float) -> np.ndarray:
    """A ballistic missile on its boost: a heavy, low roar with a long rumble under it, slower and bigger than the rocket."""
    t = np.arange(n(total)) / RATE
    return (band(noise(rng, total), lo=45, hi=700) * 0.9 + tone(55, total, harmonics=3) * 0.25
            + band(noise(rng, total), lo=700, hi=2500) * 0.12 * _flutter(t, 1.5, 0.3))


def _loop_shell(rng, total: float) -> np.ndarray:
    """An artillery shell coming in: the whistle falls over each 1.2 s and starts again, with the air tearing past it. Two whistles in the loop."""
    t = np.arange(n(total)) / RATE
    return (_whistle(t, 2400, 800, 1.2) * 0.12 + band(noise(rng, total), lo=1200, hi=6000) * 0.20 * _flutter(t, 0.8, 0.8)
            + band(noise(rng, total), lo=150, hi=500) * 0.05)


def _loop_flat_shell(rng, total: float) -> np.ndarray:
    """A flat shell, fired low and fast: a zip that does not fall (the whistle is short and the air hiss flutters)."""
    t = np.arange(n(total)) / RATE
    return _whistle(t, 3400, 1900, 0.5) * 0.10 + band(noise(rng, total), lo=2000, hi=8000) * 0.16 * _flutter(t, 6.0, 0.6)


def _loop_fire_field(rng, total: float) -> np.ndarray:
    """Burning ground: a roar of fire, a flicker of crackle over it, and the cracks of things catching."""
    t = np.arange(n(total)) / RATE
    return (band(noise(rng, total), lo=250, hi=2600) * 0.35 * _flutter(t, 4.2, 0.45) + band(noise(rng, total), lo=60, hi=260) * 0.5
            + clicks(rng, int(total * 16), total, 1800, 7000, tick=0.004, density=0.6))


def _loop_heat_zone(rng, total: float) -> np.ndarray:
    """A heat zone (the Pyre's shell): a shimmering hiss, a slow sizzle high up and a low hum of air heated past the ground."""
    t = np.arange(n(total)) / RATE
    return (band(noise(rng, total), lo=150, hi=1400) * 0.22 * _flutter(t, 0.6, 0.5) + band(noise(rng, total), lo=4000, hi=8000) * 0.06
            + tone(96, total, harmonics=2) * 0.18)


def _loop_fire_field_small(rng, total: float) -> np.ndarray:
    """A small fire (a Flint pod's): a thinner, higher flicker with more crackle than roar."""
    t = np.arange(n(total)) / RATE
    return (band(noise(rng, total), lo=400, hi=3500) * 0.28 * _flutter(t, 6.0, 0.5)
            + clicks(rng, int(total * 24), total, 2000, 8000, tick=0.003, density=0.5))


def _loop_corrosive_pool(rng, total: float) -> np.ndarray:
    """A corrosive pool: a wet hiss, a low bubbling body and small rising pops across it."""
    return (band(noise(rng, total), lo=2000, hi=6000) * 0.05 + band(noise(rng, total), lo=80, hi=400) * 0.10
            + _bubbles(rng, total, int(total * 6), 260, 520) * 0.6)


def _loop_corrosive_pool_small(rng, total: float) -> np.ndarray:
    """A small corrosive pool (a Magpie shell's): fewer and higher bubbles over a thinner hiss."""
    return band(noise(rng, total), lo=2500, hi=7000) * 0.05 + _bubbles(rng, total, int(total * 4), 380, 760) * 0.6


def _loop_fire_wall(rng, total: float) -> np.ndarray:
    """One segment of a fire wall: a fierce roar of flame across a line, cracked and flickering."""
    t = np.arange(n(total)) / RATE
    return (band(noise(rng, total), lo=300, hi=2500) * 0.4 * _flutter(t, 2.5, 0.4) + band(noise(rng, total), lo=80, hi=300) * 0.4
            + clicks(rng, int(total * 14), total, 1500, 6000, tick=0.004, density=0.7))


def _loop_static_field(rng, total: float) -> np.ndarray:
    """The Static's jamming field, always on: a mains-like drone that pulses with each jam (a burst every 0.5 s, as the field's pulses)."""
    t = np.arange(n(total)) / RATE
    burst = np.exp(-(t % 0.5) / 0.06)
    return tone(110, total, harmonics=3) * (0.25 + 0.75 * burst) * 0.4 + band(noise(rng, total), lo=3000, hi=6000) * 0.05 * burst


# loop name -> (rng, total seconds) -> the loop before `loopify`. Each one's length is in AMBIENT; a periodic one (the shell's whistle, the pulses) divides it.
STEP3_LOOPS = {
    'GuidedMissile': _loop_guided, 'UnguidedRocket': _loop_rocket, 'BallisticMissile': _loop_ballistic, 'ArtilleryShell': _loop_shell, 'FlatShell': _loop_flat_shell,
    'FireField': _loop_fire_field, 'HeatZone': _loop_heat_zone, 'FireFieldSmall': _loop_fire_field_small, 'CorrosivePool': _loop_corrosive_pool,
    'CorrosivePoolSmall': _loop_corrosive_pool_small, 'FireWallSegment': _loop_fire_wall, 'StaticField': _loop_static_field,
}


def detonation_missile(rng, take: int = 1) -> np.ndarray:
    """A missile's warhead going off: a sharp blast with a bright crack on top, shorter than the ground-shaking shell."""
    x = explosion(rng, size=0.5 + 0.05 * (take - 1))
    crack = band(noise(rng, 0.06), lo=1500) * env(n(0.06), 0.0005, 0.02) * 0.8
    return fit(mix(len(x) / RATE, (x, 0, 1.0), (crack, 0, 1.0)), 1.4)


def detonation_shell(rng, take: int = 1) -> np.ndarray:
    """An artillery shell landing: a heavy thump of the ground, a hard crack and a spatter of debris falling after."""
    shift = (1.0, 0.94, 1.06)[(take - 1) % 3]
    body = band(noise(rng, 0.6), hi=600) * env(n(0.6), 0.003, 0.2) * 0.5
    crack = band(noise(rng, 0.25), lo=800, hi=5000) * env(n(0.25), 0.001, 0.04)
    layers = [(sweep_low(rng, 110 * shift, 40 * shift, 0.35, 0.10), 0, 1.0), (body, 0, 1.0), (crack, 0, 0.8), (clicks(rng, 14, 0.5, 1500, 7000), 0.1, 0.7)]
    return fit(mix(0.7, *layers), 1.0)


def detonation_ballistic(rng, take: int = 1) -> np.ndarray:
    """A heavy ballistic missile landing: the deepest blast of the set, a long sub-thump under it and debris pattering for a while."""
    x = explosion(rng, size=1.5 + 0.1 * (take - 1))
    sub = sweep_low(rng, 75, 24, 1.2, 0.5) * 1.2
    debris = clicks(rng, 30, 1.2, 1200, 6000, tick=0.005)
    return fit(mix(len(x) / RATE, (x, 0, 1.0), (sub, 0, 1.0), (debris, 0.15, 0.5)), 2.6)


def point_defense_vigil(rng, take: int = 1) -> np.ndarray:
    """The Vigil's point-defence laser: a hard, short pop and zap that falls from 3.1 kHz to 0.6 kHz in a tenth of a second, over a snap of noise."""
    shift = (1.0, 1.12, 0.91)[(take - 1) % 3]
    zap = np.sin(synth._sweep(3100 * shift, 600 * shift, 0.10, curve=2)) * env(n(0.10), 0.0008, 0.05) * 0.5
    snap = band(noise(rng, 0.03), lo=2500) * env(n(0.03), 0.0005, 0.01) * 0.6
    ring = np.sin(2 * np.pi * 1200 * shift * np.arange(n(0.16)) / RATE) * env(n(0.16), 0.001, 0.06) * 0.15
    return fit(mix(0.2, (zap, 0, 1.0), (snap, 0, 1.0), (ring, 0, 1.0)), 0.25)


def point_defense_lumen(rng, take: int = 1) -> np.ndarray:
    """The Lumen's point-defence laser: a thinner, higher shot than the Vigil's, from 4.6 kHz down to 1.4 kHz in 70 ms."""
    shift = (1.0, 1.06, 0.95)[(take - 1) % 3]
    zap = band(np.sin(synth._sweep(4600 * shift, 1400 * shift, 0.07, curve=2)), lo=900) * env(n(0.07), 0.0006, 0.03) * 0.5
    snap = band(noise(rng, 0.02), lo=3500) * env(n(0.02), 0.0004, 0.006) * 0.4
    return fit(mix(0.15, (zap, 0, 1.0), (snap, 0, 1.0)), 0.2)


def shot_down(rng, take: int = 1) -> np.ndarray:
    """A missile or shell knocked out of the air: a falling pop, a fizzle of sparks dying away and a few ticks of breaking shell."""
    shift = (1.0, 0.92, 1.08)[(take - 1) % 3]
    pop = np.sin(synth._sweep(420 * shift, 140 * shift, 0.10, curve=3)) * env(n(0.10), 0.001, 0.05) * 0.8
    fizzle = band(noise(rng, 0.35), lo=3000, hi=9000) * env(n(0.35), 0.002, 0.12) * 0.4
    return fit(mix(0.5, (pop, 0, 1.0), (fizzle, 0.02, 1.0), (clicks(rng, 8, 0.35, 2500, 9000), 0.02, 0.6)), 0.6)


def jammed(rng, take: int = 1) -> np.ndarray:
    """A missile lost to jamming: a stuttering electronic sputter, gated at about 28 Hz, over a descending blip that goes dead."""
    shift = (1.0, 1.09, 0.94)[(take - 1) % 3]
    t = np.arange(n(0.6)) / RATE
    gate = (np.sin(2 * np.pi * 28 * t) > -0.1).astype(float)
    sputter = np.tanh(2 * _square(720 * shift, 0.6)) * gate * env(n(0.6), 0.004, 0.4) * 0.4
    blip = np.sin(synth._sweep(900 * shift, 260 * shift, 0.4, curve=2)) * env(n(0.4), 0.002, 0.15) * 0.4
    return fit(mix(0.6, (band(sputter, lo=300, hi=5000), 0, 1.0), (blip, 0.05, 1.0), (clicks(rng, 10, 0.5, 2000, 8000), 0.0, 0.5)), 0.6)


SPECIALS = {  # recipe name -> (rng, take) -> a take
    'stun_grenade': stun_grenade, 'paint': paint, 'breach': breach, 'designator': designator, 'ground_beam': ground_beam, 'shutdown': shutdown,
    'charge_timed': lambda r, t: charge_plant(r, t, False), 'charge_remote': lambda r, t: charge_plant(r, t, True),
    'guided_missile': lambda r, t: recorded('missile', WEAPONS['missile'](r), r, 3 + t),
    'cash': cash, 'cargo_flyby': cargo_flyby,
    'hack_launch': hack_launch, 'hack_incoming': hack_incoming, 'firewall': firewall, 'hack_restored': hack_restored,
    'blackout_launch': blackout_launch, 'blackout_incoming': blackout_incoming, 'blackout_restored': blackout_restored,
    'mode_defensive': lambda r, t: mode_pick(r, t, False), 'mode_aggressive': lambda r, t: mode_pick(r, t, True),
    # the promotion cards arriving (generals P1, 2026-12-12): pure synthesis (synth.rank_up), no recording, so it needs no credit
    'rank_up': lambda r, t: synth.rank_up(int(r.integers(0, 2**31)), t),
    'jetpack_launch': jetpack_launch, 'jetpack_land': jetpack_land,
    'detonation_missile': detonation_missile, 'detonation_shell': detonation_shell, 'detonation_ballistic': detonation_ballistic,
    'point_defense_vigil': point_defense_vigil, 'point_defense_lumen': point_defense_lumen, 'shot_down': shot_down, 'jammed': jammed,
}


# ---------- hits: the struck object's own sound, by its class and its size ----------
# solar.io, 2026-10-25: a tank, a building and a soldier must not sound alike when hit, and a bigger one deeper. Each object of the ruleset gets `<Stem>Hit`:
# its class's materials (Kenney Impact Sounds, CC0) over a synthesised thump, pitched by its footprint, low-passed so nothing rings thin.
_IM = 'kenney/files/impact/Audio'
HIT_MATERIAL = {
    'infantry': [f'{_IM}/impactPunch_medium_00{i}.ogg' for i in range(5)] + [f'{_IM}/impactSoft_heavy_00{i}.ogg' for i in range(5)],
    'vehicle': [f'{_IM}/impactPlate_medium_00{i}.ogg' for i in range(5)] + [f'{_IM}/impactPlate_heavy_00{i}.ogg' for i in range(5)],
    # no anvil (solar.io, 2026-10-25: "remove anything that has the anvil sound. The sound itself gets my attention"): plates only. The pitched bell ring is
    # gone, and so are all five metal clangs: each leaves a narrow partial 42 to 57 dB over its spectral floor that takes 0.07 to 0.16 s to fall 20 dB
    # (the plates' strongest peak is 6 to 10 dB over it).
    'armour': [f'{_IM}/impactPlate_heavy_00{i}.ogg' for i in range(5)],
    'aircraft': [f'{_IM}/impactPlate_light_00{i}.ogg' for i in range(5)] + [f'{_IM}/impactPlate_medium_00{i}.ogg' for i in range(5)],
    'structure': [f'{_IM}/impactMining_00{i}.ogg' for i in range(5)] + [f'{_IM}/impactWood_heavy_00{i}.ogg' for i in range(5)],
    # Null Directive (machines, 2026-10-26): a soldier-sized robot is a metal body, not flesh: plates (no clang, no bell: solar.io's no-ring rule) and sparks.
    # Its buildings are plant, not wood and masonry: heavy plates and the mining pick's rock-and-steel.
    'robot': [f'{_IM}/impactPlate_light_00{i}.ogg' for i in range(5)] + [f'{_IM}/impactPlate_medium_00{i}.ogg' for i in range(5)],
    'machinery': [f'{_IM}/impactPlate_heavy_00{i}.ogg' for i in range(5)] + [f'{_IM}/impactMining_00{i}.ogg' for i in range(5)],
}


NO_OWN_HIT = {'DropPadDrone'}  # the Drop Pad's delivery drone: it falls back to HitAircraft (its own hit event would shift every later aircraft's recording slot)


def hit_targets(path: str = RULES) -> list[tuple[str, str, float]]:
    """(event stem, class, size) of every object of the ruleset that can be struck: class from its kinds and armour, size its footprint radius."""
    out = []
    for e in json.load(open(path))['entries']:
        kinds = set(e.get('kinds', []))
        if (kinds & {'projectile', 'inert', 'unattackable', 'mine'} and 'structure' not in kinds) or 'rebuildHole' in kinds:
            continue  # nothing there to strike (a rebuild hole is the marker a destroyed building leaves)
        if 'prop' in kinds or e['id'].split('.', 1)[1] in NO_OWN_HIT:
            continue  # scenery props have no hit sound of their own here; a listed object keeps its class's `Hit<Class>` so the slots of the others stay put
        name = e['id'].split('.', 1)[1]
        armor = (e.get('armorSets') or [{}])[0].get('armor') or ''
        radius = float((e.get('geometry') or {}).get('majorRadius') or 10)
        machine = e.get('faction') == MACHINE_FACTION
        if 'structure' in kinds:
            cls = 'machinery' if machine else 'structure'
        elif 'aircraft' in kinds:
            cls = 'aircraft'
        elif 'infantry' in kinds:
            cls = 'robot' if machine else 'infantry'
        elif 'vehicle' in kinds or 'drone' in kinds:
            tracked = any('Treads' in r for s in e.get('locomotorSets', []) for r in s.get('refs', []))
            cls = 'armour' if tracked or armor.endswith('Heavy') or radius >= 24 else 'vehicle'  # a tank clangs; wheels and hover thunk
        else:
            continue
        # a floor under the footprint: some models are mis-scaled (Bandit's radius is 2), and a soldier is never smaller than a soldier
        out.append((name, cls, max(radius, {'infantry': 6, 'robot': 5, 'structure': 8, 'machinery': 8}.get(cls, 10))))
    return out


def hit_pitch(cls: str, radius: float) -> float:
    """Bigger is deeper: the material's pitch by footprint against its class's typical size (a soldier 10, a vehicle 16, a building 40)."""
    typical = {'infantry': 10, 'robot': 8, 'vehicle': 16, 'armour': 18, 'aircraft': 16, 'structure': 40, 'machinery': 40}[cls]
    return float(np.clip((typical / max(radius, 2)) ** 0.45, 0.6, 1.35))


def hit_sound(cls: str, radius: float, slot: int, take: int) -> np.ndarray | None:
    rng = np.random.default_rng(slot * 97 + take * 7 + len(cls))
    files = HIT_MATERIAL[cls]
    pick = files[(slot * 3 + take) % len(files)]
    mat = recording(pick)
    if mat is None:
        return None
    USED.add(pick)
    f = hit_pitch(cls, radius) * {'infantry': 0.95, 'robot': 1.0, 'vehicle': 0.8, 'armour': 0.6, 'aircraft': 0.9, 'structure': 0.75, 'machinery': 0.7}[cls] * rng.uniform(0.95, 1.05)
    mat = head(repitch(mat, f), 0.8)
    low = {'infantry': (140, 70, 0.05), 'robot': (160, 80, 0.04), 'vehicle': (120, 50, 0.07), 'armour': (90, 34, 0.12), 'aircraft': (130, 60, 0.05), 'structure': (80, 30, 0.15),
           'machinery': (85, 32, 0.14)}[cls]
    thump = sweep_low(rng, low[0] * f, low[1] * f, 0.4, low[2])
    layers = [(mat, 0.0, 0.9), (thump, 0.0, {'infantry': 0.35, 'robot': 0.55, 'vehicle': 0.5, 'armour': 0.8, 'aircraft': 0.4, 'structure': 0.7, 'machinery': 0.65}[cls])]
    if cls == 'structure':  # dust and grit falling after the strike
        dust = band(noise(rng, 0.45), lo=200, hi=3000) * env(n(0.45), 0.02, 0.15)
        layers.append((dust, 0.03, 0.3))
    if cls in ('robot', 'machinery'):  # sparks from the break (a joint's servo yelp was tried: CLAP then hears a laser shot, not a blow)
        layers.append((clicks(rng, 9 if cls == 'robot' else 6, 0.35, 2500, 9000, density=0.7), 0.02, 0.3))
    if cls == 'aircraft':  # loose panels rattling
        rattle = band(noise(rng, 0.2), lo=800, hi=4000) * (rng.uniform(0, 1, n(0.2)) > 0.93) * env(n(0.2), 0.002, 0.06)
        layers.append((rattle, 0.01, 0.4))
    x = mix(0.9, *layers)
    if cls == 'robot':  # a plate's ping is mostly peak: a soft limiter brings its body up to a soldier's hit (it was 7 dB under HitInfantry by RMS)
        x = np.tanh(2.2 * x / (np.abs(x).max() or 1.0))
    return fit(band(x, hi={'infantry': 4500, 'robot': 8000, 'vehicle': 6000, 'armour': 5000, 'aircraft': 7000, 'structure': 5500, 'machinery': 7000}[cls]), 0.8)


HIT_FALLBACK = {'HitInfantry': ('infantry', 10), 'HitVehicle': ('vehicle', 16), 'HitAircraft': ('aircraft', 16), 'HitStructure': ('structure', 40)}


def machine_stems(path: str = RULES) -> set[str]:
    """The event stems of the machine faction's objects (Null Directive)."""
    return {e['id'].split('.', 1)[1] for e in json.load(open(path))['entries'] if e.get('faction') == MACHINE_FACTION}


def ordered_hits(path: str = RULES) -> list[tuple[str, str, float]]:
    """(event, class, size) of every hit event in recording-slot order. A hit's slot is its place within its class, so an object added to the
    ruleset must come AFTER every older one (the class fallbacks included) or every later hit of its class moves to another recording. The
    machine faction was added to the ruleset between older objects: it is placed last here, whatever its place in the file."""
    machines = machine_stems(path)
    targets = hit_targets(path)
    first = [(f'{name}Hit', cls, radius) for name, cls, radius in targets if name not in machines]
    last = [(f'{name}Hit', cls, radius) for name, cls, radius in targets if name in machines]
    return first + [(ev, c, r) for ev, (c, r) in HIT_FALLBACK.items()] + last


# Recording slots. A hit's recording (and the variation inside it) is chosen by its SLOT: its number within its class (`<Stem>Hit`, `Hit<Class>`) or, for a
# structure's `<Stem>Select`, within its faction. Slots used to be the object's position in the ruleset, so an object added anywhere moved every later one
# to another recording (69 hits last time). They now live in a committed table, `docs/skins/2050/sfx-slots.json`: an object keeps its slot for ever, a new
# object takes the next free number of its group, and an object that leaves the ruleset has its slot RETIRED (kept, never handed out again; if the object
# comes back it gets the same one). `sfx.py` rewrites the table when the ruleset changed: commit it with the pack.
SLOTS = os.path.join(ROOT, 'docs/skins/2050/sfx-slots.json')
SLOT_ABOUT = ('Recording slots of the 2050 hits and structure selects (tools/audio/sfx.py, allocate_slots): hit = class -> event -> slot, select = faction -> structure -> slot. '
              'A slot never changes and is never reused; a removed object moves to `retired` with its slot, a new object takes the next free number. Written by sfx.py; commit it.')


def load_slots(path: str | None = SLOTS) -> dict:
    """The slot table; an empty one when `path` is None or missing."""
    t = json.load(open(path)) if path and os.path.exists(path) else {}
    t.setdefault('hit', {})
    t.setdefault('select', {})
    ret = t.setdefault('retired', {})
    ret.setdefault('hit', {})
    ret.setdefault('select', {})
    return t


def allocate_slots(slots: dict, kind: str, wanted: list[tuple[str, str]]) -> dict[tuple[str, str], int]:
    """The slot of each (group, key) in `wanted`, in `slots[kind]`. Known keys keep theirs, a key retired earlier gets its old slot back, a new key takes the next
    number after every slot the group ever held (retired included), in the order given. Keys no longer wanted are retired. Mutates `slots`."""
    active, retired = slots[kind], slots['retired'][kind]
    want = set(wanted)
    for g in list(active):
        for k in list(active[g]):
            if (g, k) not in want:
                retired.setdefault(g, {})[k] = active[g].pop(k)
    for g, k in wanted:
        if k in active.get(g, {}):
            continue
        if k in retired.get(g, {}):
            active.setdefault(g, {})[k] = retired[g].pop(k)
            continue
        ever = [*active.get(g, {}).values(), *retired.get(g, {}).values()]
        active.setdefault(g, {})[k] = max(ever, default=-1) + 1
    for section in (active, retired):
        for g in list(section):
            if not section[g]:
                del section[g]
            else:
                section[g] = dict(sorted(section[g].items(), key=lambda kv: (kv[1], kv[0])))
    return {(g, k): active[g][k] for g, k in wanted}


def save_slots(slots: dict, path: str = SLOTS) -> bool:
    """Write the table (indent=1, groups and keys sorted so a diff shows only what changed); True when the file changed."""
    out = {'about': SLOT_ABOUT, 'hit': dict(sorted(slots['hit'].items())), 'select': dict(sorted(slots['select'].items())),
           'retired': {k: dict(sorted(v.items())) for k, v in sorted(slots['retired'].items())}}
    text = json.dumps(out, indent=1) + '\n'
    if os.path.exists(path) and open(path).read() == text:
        return False
    with open(path, 'w') as f:
        f.write(text)
    return True


def render_die(kind: str, seed: int) -> np.ndarray:
    return die(np.random.default_rng(seed), kind, seed)


def die_pool(kind: str) -> str:
    """The pool event a kind's takes are recorded under: DiePoolHeavy, DiePoolImpactLight ..."""
    return f'DiePool{kind[0].upper()}{kind[1:]}'


# ---------- structure ambience (audition loops for the engine hook that does not exist yet; not part of the pack) ----------

def loopify(x: np.ndarray, loop: float, cf: float) -> np.ndarray:
    """`loop` seconds of `x` that wrap: the `cf` seconds past the loop point are faded into the start, so the last sample runs on into the first."""
    c = n(cf)
    out = x[:n(loop)].copy()
    out[:c] = x[:c] * np.linspace(0, 1, c) + x[n(loop):n(loop) + c] * np.linspace(1, 0, c)
    return out


AMBIENT = {'NullCore': 8.0, 'NullReactor': 6.0, 'NullFabricator': 8.0,  # loop name -> its length in seconds
           # step 3 (2026-11-11): the flights, the fields and the Static's field (STEP3_LOOPS); a periodic loop's length is a whole number of its periods
           'GuidedMissile': 1.6, 'UnguidedRocket': 1.4, 'BallisticMissile': 2.0, 'ArtilleryShell': 2.4, 'FlatShell': 1.0,
           'FireField': 2.0, 'HeatZone': 3.0, 'FireFieldSmall': 2.0, 'CorrosivePool': 2.4, 'CorrosivePoolSmall': 1.6, 'FireWallSegment': 2.0,
           'StaticField': 1.0}


def strain(x: np.ndarray, seconds: float, seed: int) -> np.ndarray:
    """The same hum failing (the `<Stem>AmbientDamaged` variants): the pitch sags and wobbles, the hum is driven into saturation so it buzzes, it drops out for a tenth of a
    second here and there (sputtering) and shorts out in crackle. The wobble is whole cycles of the loop and the rest is seeded noise, so `loopify` still closes it."""
    rng = np.random.default_rng(seed + 1000)
    total = len(x) / RATE
    t = np.arange(len(x)) / RATE
    # pitch sag and wobble: read the base at a drifting position (4 percent flat under, plus a wobble)
    warp = 0.018 * np.sin(2 * np.pi * 2.0 / seconds * t) + 0.004 * np.sin(2 * np.pi * 9.0 / seconds * t + 1.0)
    pos = np.clip(t * 0.96 + warp, 0, t[-1])
    y = np.interp(pos, t, x)
    y = np.tanh(2.6 * y / (np.abs(y).max() or 1.0)) * 0.8  # driven: odd harmonics, the hum buzzes
    y = y + band(noise(rng, total), lo=150, hi=900) * 0.05 * (0.5 + 0.5 * np.sin(2 * np.pi * 3.0 / seconds * t))  # a rough, uneven bed
    gate = np.ones(len(y))  # sputter: dropouts of 60 to 160 ms, ramped so they do not click
    r = n(0.012)
    for _ in range(int(seconds * 0.9)):
        a, d = rng.uniform(0.5, total - 1.0), rng.uniform(0.06, 0.16)
        i, j = n(a), n(a + d)
        gate[i:j] = np.minimum(gate[i:j], 0.12)
        gate[i - r:i] = np.minimum(gate[i - r:i], np.linspace(1, 0.12, r))
        gate[j:j + r] = np.minimum(gate[j:j + r], np.linspace(0.12, 1, r))
    y = y * gate
    y = y + clicks(rng, int(total * 26), total, 1500, 9000, tick=0.002, density=0.8)[:len(y)] * 0.9  # crackle: a short in the wiring
    return y


def ambient_loop(name: str, seed: int = 1, damaged: bool = False) -> np.ndarray:
    """One seamless loop of a Null Directive structure idling. The Core: a low mains bed with data ticking over it. The Reactor: the transformer's
    hum with a coolant whine that breathes. The Fabricator: motors turning and a press stamping once a second. `damaged`: the same hum, strained (`strain`)."""
    rng = np.random.default_rng(seed)
    seconds = AMBIENT[name]
    total = seconds + 0.5  # the 0.25 s crossfade reads past the end
    t = np.arange(n(total)) / RATE
    if name == 'NullCore':
        bed = band(mains_hum(total, 60.0), lo=40, hi=500) * 0.5 + band(noise(rng, total), lo=200, hi=1400) * 0.05 * (0.7 + 0.3 * np.sin(2 * np.pi * 0.25 * t))
        data = clicks(rng, int(total * 14), total, 3000, 9000, tick=0.003, density=0.35)
        x = bed + data
    elif name == 'NullReactor':
        whine = np.sin(2 * np.pi * 880 * t + 3 * np.sin(2 * np.pi * 0.33 * t)) * 0.07 * (0.6 + 0.4 * np.sin(2 * np.pi * 0.5 * t))
        x = band(mains_hum(total, 50.0), lo=40, hi=700) * 0.7 + whine + band(noise(rng, total), lo=900, hi=3000) * 0.025
    elif name == 'NullFabricator':
        motor = recording(f'{_K}/sci-fi/Audio/engineCircular_001.ogg')
        bed = np.zeros(n(total))
        if motor is not None:
            USED.add(f'{_K}/sci-fi/Audio/engineCircular_001.ogg')
            bed = np.resize(repitch(motor, 0.9), n(total)) * 0.35
        press = recording(f'{_IM}/impactPlate_heavy_001.ogg')
        if press is not None:
            USED.add(f'{_IM}/impactPlate_heavy_001.ogg')
        x = bed + band(noise(rng, total), lo=100, hi=500) * 0.04
        for k in range(int(total)):
            stamp = mix(0.5, (sweep_low(rng, 110, 40, 0.3, 0.07), 0, 0.8), (clicks(rng, 4, 0.25, 2500, 8000, density=0.6), 0, 0.5),
                        *([] if press is None else [(head(press, 0.5), 0, 0.4)]))
            i = n(k + 0.3)
            x[i:i + len(stamp)] += stamp[:len(x) - i]
    elif name in STEP3_LOOPS:
        x = STEP3_LOOPS[name](rng, total)
    else:
        raise ValueError(name)
    if damaged:
        x = strain(x, seconds, seed)
    return loopify(x, seconds, 0.25)


def write_loop(path: str, name: str, damaged: bool = False) -> dict:
    """One ambience loop as a 16-bit WAV at -6 dB peak. Not synth.write_wav: its fade-out would put a dip in the loop's seam."""
    USED.clear()
    x = ambient_loop(name, damaged=damaged)
    x = x / (np.abs(x).max() or 1.0) * 10 ** (-6.0 / 20)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((x * 32767).astype('<i2').tobytes())
    return {'name': name, 'seconds': len(x) / RATE, 'recordings': sorted(USED)}


def ambience(out: str) -> list[dict]:
    """The audition loops (`--ambient`): `<out>/<Loop>Loop.wav`, to listen to and rate before they are wired in."""
    return [write_loop(os.path.join(out, f'{name}{"Damaged" if damaged else ""}Loop.wav'), name, damaged) for damaged in (False, True) for name in AMBIENT]


def table(path: str = TABLE) -> dict:
    with open(path) as f:
        return json.load(f)


def build(out: str, path: str = TABLE, slots_path: str | None = SLOTS, save: bool = False) -> dict:
    """Render every take into `out`. Hit and select slots come from the slot table (`slots_path`, see SLOTS): `save` writes it back (the command line does; a caller
    that only wants the takes leaves the committed table alone)."""
    t = table(path)
    slot_table = load_slots(slots_path)
    manifest, made = [], 0
    slots: dict[str, int] = {}
    for unit in t['units']:
        if not unit.get('weapon'):
            continue
        pool = LAYER_POOL.get(unit['weapon'], unit['weapon'])  # units drawing on one pool of recordings each get a different one
        slot = slots.get(pool, 0)
        slots[pool] = slot + 1
        event = f"{unit['name'].replace(' ', '')}Weapon"
        os.makedirs(os.path.join(out, event), exist_ok=True)
        USED.clear()
        for take in range(1, t['weaponTakes'] + 1):
            seed = sum(map(ord, unit['name'])) * 100 + take  # stable across runs (str hash() is salted per process)
            synth.write_wav(os.path.join(out, event, f'{event}_{take}.wav'), render_weapon(unit['weapon'], seed, slot), peak_db=-1.0)
            made += 1
        manifest.append({'event': event, 'recipe': unit['weapon'], 'takes': t['weaponTakes'], 'slot': slot, 'recordings': sorted(USED)})
    for kind in DIE_KINDS:
        event = die_pool(kind)
        os.makedirs(os.path.join(out, event), exist_ok=True)
        USED.clear()
        for take in range(1, t['dieTakes'] + 1):
            synth.write_wav(os.path.join(out, event, f'{event}_{take}.wav'), render_die(kind, 7000 + take * 13 + DIE_KINDS.index(kind)),
                            peak_db=-1.0)
            made += 1
        manifest.append({'event': event, 'recipe': f'die:{kind}', 'takes': t['dieTakes'], 'recordings': sorted(USED)})
    for event, recipe in t.get('specials', {}).items():
        USED.clear()
        os.makedirs(os.path.join(out, event), exist_ok=True)
        for take in range(1, t['weaponTakes'] + 1):
            x = SPECIALS[recipe](np.random.default_rng(sum(map(ord, event)) * 10 + take), take)
            synth.write_wav(os.path.join(out, event, f'{event}_{take}.wav'), fit(x, 3.0), peak_db=-1.0)
            made += 1
        manifest.append({'event': event, 'recipe': f'special:{recipe}', 'takes': t['weaponTakes'], 'recordings': sorted(USED)})
    structs = structures()
    select_slot = allocate_slots(slot_table, 'select', [(faction, name) for name, faction, _ in structs])
    for name, faction, role in structs:
        event = f'{name}Select'
        slot = select_slot[(faction, name)]
        USED.clear()
        takes = [select_sound(faction, role, slot, take) for take in (1, 2)]
        if any(x is None for x in takes):
            continue  # no library here: the structure keeps the generic select
        os.makedirs(os.path.join(out, event), exist_ok=True)
        for take, x in enumerate(takes, 1):
            synth.write_wav(os.path.join(out, event, f'{event}_{take}.wav'), x, peak_db=-3.0)
            made += 1
        manifest.append({'event': event, 'recipe': f'select:{faction}:{role}', 'takes': 2, 'recordings': sorted(USED)})
    hits = ordered_hits()
    hit_slot = allocate_slots(slot_table, 'hit', [(cls, event) for event, cls, _ in hits])
    for event, cls, radius in hits:
        slot = hit_slot[(cls, event)]
        USED.clear()
        takes = [hit_sound(cls, radius, slot, take) for take in (1, 2, 3)]
        if any(x is None for x in takes):
            continue
        os.makedirs(os.path.join(out, event), exist_ok=True)
        for take, x in enumerate(takes, 1):
            synth.write_wav(os.path.join(out, event, f'{event}_{take}.wav'), x, peak_db=-1.0)
            made += 1
        manifest.append({'event': event, 'recipe': f'hit:{cls}', 'takes': 3, 'recordings': sorted(USED), 'size': radius})
    for event in UI:
        USED.clear()
        takes = [ui_sound(event, take) for take in (1, 2, 3)]
        if any(x is None for x in takes):
            continue
        os.makedirs(os.path.join(out, event), exist_ok=True)
        for take, x in enumerate(takes, 1):
            synth.write_wav(os.path.join(out, event, f'{event}_{take}.wav'), x, peak_db=-3.0)
            made += 1
        manifest.append({'event': event, 'recipe': 'ui', 'takes': 3, 'recordings': sorted(USED)})
    # structure ambience (sfx.json `ambience`): one seamless loop per structure template, `<Stem>Ambient`, one take each (the engine loops it: docs/formats/audio.md "Loops")
    for amb in t.get('ambience', []):
        event = amb['event']
        loop = write_loop(os.path.join(out, event, f'{event}_1.wav'), amb['loop'], amb.get('state') == 'damaged')
        made += 1
        manifest.append({'event': event, 'recipe': f"ambient:{amb['loop']}" + (':damaged' if amb.get('state') == 'damaged' else ''), 'takes': 1, 'recordings': loop['recordings'], 'seconds': loop['seconds']})
    with open(os.path.join(out, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
    if save and slots_path:
        save_slots(slot_table, slots_path)
    return {'events': len(manifest), 'files': made}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--ambient', action='store_true', help='write the structure ambience audition loops to <out> instead of the pack takes')
    a = ap.parse_args()
    print(json.dumps(ambience(os.path.expanduser(a.out)) if a.ambient else build(os.path.expanduser(a.out), save=True)))


if __name__ == '__main__':
    main()
