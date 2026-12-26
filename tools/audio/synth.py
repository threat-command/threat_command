"""Procedural sound recipes for the 2050 skin's designed sounds (docs/skins/2050/audio.md, source "Synth").

Each recipe is a pure function of a seed: the same seed always gives the same samples, and each take uses its own seed. Output is mono float32
at RATE, peak-normalised by `write_wav`. Recipes are deliberately simple layers (tone sweep, noise burst, thump, tail) so a take can be tuned by
reading the code.
"""
from __future__ import annotations

import wave

import numpy as np

RATE = 48_000


def _t(seconds: float) -> np.ndarray:
    return np.arange(int(seconds * RATE)) / RATE


def _sweep(f0: float, f1: float, seconds: float, curve: float = 4.0) -> np.ndarray:
    """Phase of a sine whose frequency moves from f0 to f1 along an exponential curve (curve > 0 falls fast at the start)."""
    t = _t(seconds)
    k = (1 - np.exp(-curve * t / seconds)) / (1 - np.exp(-curve))
    f = f0 + (f1 - f0) * k
    return 2 * np.pi * np.cumsum(f) / RATE


def _env(n: int, attack: float, decay: float) -> np.ndarray:
    """Linear attack, then exponential decay with time constant `decay` seconds."""
    t = np.arange(n) / RATE
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    return a * np.exp(-np.maximum(t - attack, 0) / decay)


def _noise(rng: np.random.Generator, seconds: float) -> np.ndarray:
    return rng.uniform(-1, 1, int(seconds * RATE))


def _tail(x: np.ndarray, seconds: float, delay_ms: float = 37, feedback: float = 0.45) -> np.ndarray:
    """A short metallic echo tail (one feedback delay line), so a dry zap sits in a space."""
    d = int(delay_ms * RATE / 1000)
    out = np.concatenate([x, np.zeros(int(seconds * RATE))])
    for i in range(d, len(out)):
        out[i] += feedback * out[i - d] * 0.8
    return out


def _place(dst: np.ndarray, src: np.ndarray, at: float, gain: float = 1.0) -> None:
    i = int(at * RATE)
    n = min(len(src), len(dst) - i)
    dst[i:i + n] += gain * src[:n]


def laser_zap(seed: int, f0: float = 3200, f1: float = 260, seconds: float = 0.22) -> np.ndarray:
    """One crisp beam shot: a falling FM sine with a noise spit at the front."""
    rng = np.random.default_rng(seed)
    f0 *= rng.uniform(0.92, 1.08)
    ph = _sweep(f0, f1, seconds, curve=rng.uniform(3, 6))
    mod = np.sin(ph * rng.uniform(1.98, 2.02)) * rng.uniform(1.5, 3.0)
    body = np.sin(ph + mod) * _env(len(ph), 0.002, seconds / 3)
    spit = _noise(rng, 0.03) * _env(int(0.03 * RATE), 0.0005, 0.006)
    out = body.copy()
    _place(out, spit, 0, 0.5)
    return _tail(out, 0.25, delay_ms=rng.uniform(28, 45), feedback=0.35)


def twin_laser(seed: int) -> np.ndarray:
    """Lumen's anti-air lasers: two zaps 50-80 ms apart, the second slightly detuned."""
    rng = np.random.default_rng(seed)
    a = laser_zap(seed * 7 + 1)
    b = laser_zap(seed * 7 + 2, f0=3200 * rng.uniform(1.04, 1.12))
    out = np.zeros(len(a) + int(0.1 * RATE))
    _place(out, a, 0)
    _place(out, b, rng.uniform(0.05, 0.08), 0.9)
    return out


def heavy_laser(seed: int) -> np.ndarray:
    """Glare's main gun: a short charge whine, an instant crack with a low thump, and a hum that dies away."""
    rng = np.random.default_rng(seed)
    charge_s = rng.uniform(0.14, 0.2)
    charge = np.sin(_sweep(500, 2600, charge_s, curve=-2)) * np.linspace(0, 1, int(charge_s * RATE)) ** 2 * 0.35
    crack = _noise(rng, 0.08) * _env(int(0.08 * RATE), 0.0003, 0.012)
    thump = np.sin(_sweep(160, 45, 0.3, curve=5)) * _env(int(0.3 * RATE), 0.001, 0.07)
    hum_s = 0.7
    t = _t(hum_s)
    hum = (np.sin(2 * np.pi * 110 * t) + 0.5 * np.sin(2 * np.pi * 220.7 * t) + 0.3 * np.sign(np.sin(2 * np.pi * 55 * t))) * _env(len(t), 0.005, 0.18) * 0.3
    beam = laser_zap(seed * 3 + 5, f0=1800, f1=140, seconds=0.35)
    out = np.zeros(int((charge_s + 1.2) * RATE))
    _place(out, charge, 0)
    _place(out, crack, charge_s, 1.0)
    _place(out, thump, charge_s, 0.9)
    _place(out, beam, charge_s, 0.8)
    _place(out, hum, charge_s + 0.02, 1.0)
    return out


def swarm_zap(seed: int) -> np.ndarray:
    """A swarm drone's tiny electric zap: a buzzy square blip plus crackle."""
    rng = np.random.default_rng(seed)
    s = rng.uniform(0.05, 0.08)
    ph = _sweep(rng.uniform(1400, 1900), rng.uniform(600, 900), s, curve=3)
    sq = np.sign(np.sin(ph)) * 0.5 + np.sin(ph * 3.01) * 0.3
    crackle = _noise(rng, s) * (rng.uniform(0, 1, int(s * RATE)) > 0.93)
    out = (sq + crackle * 0.8) * _env(int(s * RATE), 0.001, s / 2.5)
    return _tail(out, 0.08, delay_ms=17, feedback=0.25)


def coil_charge(seed: int) -> np.ndarray:
    """The capacitor whine laid under a coilgun shot (Sabre, Vigil, Rail Battery): rising tone with tremolo, cut off at the shot."""
    rng = np.random.default_rng(seed)
    s = rng.uniform(0.28, 0.38)
    t = _t(s)
    ph = _sweep(rng.uniform(350, 450), rng.uniform(3200, 3800), s, curve=-1.5)
    trem = 0.75 + 0.25 * np.sin(2 * np.pi * np.linspace(18, 60, len(t)) * t)
    return np.sin(ph) * trem * np.linspace(0.1, 1, len(t)) ** 1.5 * 0.6


def coil_crack(seed: int) -> np.ndarray:
    """The electrical snap at the moment a coilgun fires; layered on top of a recorded cannon."""
    rng = np.random.default_rng(seed)
    crack = _noise(rng, 0.05) * _env(int(0.05 * RATE), 0.0002, 0.006)
    ring = np.sin(_sweep(5200, 1800, 0.12, curve=6)) * _env(int(0.12 * RATE), 0.0005, 0.03) * 0.5
    out = np.zeros(int(0.15 * RATE))
    _place(out, crack, 0)
    _place(out, ring, 0)
    return out


# How an unmanned unit's acknowledgement is shaped per cue kind: blip count range, the last blip's glide (>1 rises like a question),
# blip length range (s), gap range (s) and how much square-wave edge is mixed in. None is the plain chirp the pilot used.
VOICE_KINDS = {
    'select': {'count': (2, 4), 'last': (1.3, 1.7), 'len': (0.04, 0.08), 'gap': (0.02, 0.05), 'edge': 0.0},
    'move': {'count': (2, 4), 'last': (0.75, 0.95), 'len': (0.05, 0.09), 'gap': (0.015, 0.04), 'edge': 0.1},
    'attack': {'count': (4, 7), 'last': (0.5, 0.7), 'len': (0.025, 0.05), 'gap': (0.008, 0.02), 'edge': 0.45},
    'create': {'count': (5, 8), 'last': (1.4, 1.9), 'len': (0.05, 0.1), 'gap': (0.02, 0.05), 'edge': 0.1},
}


def _blip_phrase(rng: np.random.Generator, kind: str | None, f_lo: float, f_hi: float, ring: tuple[float, float]) -> np.ndarray:
    """A row of gliding blips; `kind` (VOICE_KINDS) sets their count, length, spacing and edge, and makes the last glide up or down."""
    k = VOICE_KINDS[kind] if kind else {'count': (3, 5), 'last': None, 'len': (0.04, 0.09), 'gap': (0.01, 0.05), 'edge': 0.0}
    count = int(rng.integers(k['count'][0], k['count'][1] + 1))
    out = np.zeros(int(1.6 * RATE))
    at = 0.0
    for i in range(count):
        s = rng.uniform(*k['len'])
        f0 = rng.uniform(f_lo, f_hi)
        f1 = f0 * (rng.uniform(*k['last']) if k['last'] and i == count - 1 else rng.uniform(0.6, 1.6))
        ph = _sweep(f0, f1, s, curve=rng.uniform(-3, 3) or 1)
        tone = (1 - k['edge']) * np.sin(ph) + k['edge'] * np.sign(np.sin(ph)) * 0.6
        blip = tone * np.sin(2 * np.pi * rng.uniform(*ring) * _t(s)) ** 2 * _env(int(s * RATE), 0.004, s / 2)
        _place(out, blip, at)
        at += s + rng.uniform(*k['gap'])
    return out[: int((at + 0.1) * RATE)]


def drone_chirp(seed: int, kind: str | None = None, pitch: float = 1.0) -> np.ndarray:
    """An unmanned Argent unit's 'voice' (Kite, Dart, Shrike, Shade, Kestrel, Mason): gliding sine blips with a little ring modulation.
    `kind` shapes the phrase for a cue (VOICE_KINDS) and `pitch` scales the whole unit, so each drone has its own register."""
    rng = np.random.default_rng(seed)
    return _blip_phrase(rng, kind, 900 * pitch, 2400 * pitch, (40, 90))


def horn_blip(seed: int, kind: str | None = None, pitch: float = 1.0) -> np.ndarray:
    """The driverless Hauler's 'voice': short two-note truck-horn toots (detuned saws through a soft clip) and square reversing beeps.
    select: toot then a beep; move: two toots; attack: one long blast then fast beeps; create: three beeps then a toot."""
    rng = np.random.default_rng(seed)

    def toot(s: float) -> np.ndarray:
        t = _t(s)
        f = rng.uniform(300, 360) * pitch
        saw = sum(((f2 * t) % 1.0) * 2 - 1 for f2 in (f, f * 1.26, f * 1.005))
        return np.tanh(1.8 * saw / 3) * _env(len(t), 0.008, s * 2) * np.clip((s - t) / 0.02, 0, 1)

    def beep(s: float) -> np.ndarray:
        t = _t(s)
        return np.sign(np.sin(2 * np.pi * rng.uniform(980, 1060) * pitch * t)) * 0.35 * np.clip(t / 0.003, 0, 1) * np.clip((s - t) / 0.004, 0, 1)

    plan = {
        'select': [('toot', 0.13), ('beep', 0.09)],
        'move': [('toot', 0.1), ('toot', 0.16)],
        'attack': [('toot', 0.45), ('beep', 0.06), ('beep', 0.06), ('beep', 0.06)],
        'create': [('beep', 0.12), ('beep', 0.12), ('beep', 0.12), ('toot', 0.22)],
    }[kind or 'select']
    out = np.zeros(int(1.6 * RATE))
    at = rng.uniform(0, 0.01)
    for part, s in plan:
        s *= rng.uniform(0.85, 1.15)
        _place(out, toot(s) if part == 'toot' else beep(s), at)
        at += s + (rng.uniform(0.05, 0.09) if part == 'toot' else rng.uniform(0.06, 0.1))
    return _tail(out[: int((at + 0.05) * RATE)], 0.12, delay_ms=rng.uniform(55, 75), feedback=0.2)


def robot_chitter(seed: int, kind: str | None = None, pitch: float = 1.0) -> np.ndarray:
    """The Tick's 'voice': insect-like robot chatter, bursts of fast FM clicks over a little servo whine. attack is frantic and rising,
    create is a slow boot-up then a burst."""
    rng = np.random.default_rng(seed)
    shape = {'select': (2, 0.12, 1.1), 'move': (2, 0.1, 0.95), 'attack': (4, 0.07, 1.25), 'create': (3, 0.14, 1.15)}[kind or 'select']
    bursts, rest, climb = shape
    out = np.zeros(int(1.6 * RATE))
    at = 0.0
    base = rng.uniform(2200, 3000) * pitch
    for b in range(bursts):
        n = int(rng.integers(5, 10))
        rate = rng.uniform(28, 45) if kind != 'create' or b else 14.0  # clicks per second; create's first burst starts slow
        for c in range(n):
            s = rng.uniform(0.008, 0.016)
            f = base * climb ** ((b * n + c) / max(1, bursts * n)) * rng.uniform(0.9, 1.1)
            ph = 2 * np.pi * f * _t(s)
            click = np.sin(ph + 3 * np.sin(ph * 0.5)) * _env(int(s * RATE), 0.0005, s / 3)
            _place(out, click, at)
            at += 1 / rate
        at += rest * rng.uniform(0.7, 1.3)
    end = at
    t = _t(end)
    whine = np.sin(2 * np.pi * rng.uniform(600, 800) * pitch * t * (1 + 0.1 * np.sin(2 * np.pi * 7 * t))) * 0.08
    _place(out, whine * np.clip(t / 0.02, 0, 1) * np.clip((end - t) / 0.05, 0, 1), 0)
    return out[: int((end + 0.05) * RATE)]


RANK_UP_ROOTS = (523.25, 554.37, 493.88)  # C5, C#5, B4: one root per take


def _bell(f: float, seconds: float, decay: float, detune_cents: float = 0.0) -> np.ndarray:
    """A clean struck tone: the fundamental with two soft overtones (2f, 3f), a 4 ms attack and an exponential ring."""
    t = _t(seconds)
    f = f * 2 ** (detune_cents / 1200)
    body = np.sin(2 * np.pi * f * t) + 0.32 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3 * f * t)
    return body * _env(len(t), 0.004, decay)


def rank_up(seed: int, take: int = 1) -> np.ndarray:
    """The promotion cards arriving (`UiRankUp`, generals P1): a soft low seat, then a bugle-like rising call (root, the fourth, the octave), the last note ringing as a
    dyad with its fifth, widened by a slightly detuned double, in a short tail. A call up, not an alarm and not the hacks' triad (`HackRestored` climbs a major triad)."""
    rng = np.random.default_rng(seed)
    root = RANK_UP_ROOTS[(take - 1) % len(RANK_UP_ROOTS)] * rng.uniform(0.997, 1.003)
    out = np.zeros(int(0.95 * RATE))
    seat = np.sin(_sweep(170, 70, 0.14, curve=5)) * _env(int(0.14 * RATE), 0.002, 0.05)
    _place(out, seat, 0.0, 0.45)
    for at, ratio, decay, gain in ((0.03, 1.0, 0.07, 0.42), (0.12, 4 / 3, 0.07, 0.46)):
        _place(out, _bell(root * ratio, 0.22, decay), at, gain)
    top = root * 2
    _place(out, _bell(top, 0.62, 0.22), 0.21, 0.5)
    _place(out, _bell(top, 0.62, 0.22, detune_cents=6), 0.21, 0.22)
    _place(out, _bell(top * 1.5, 0.5, 0.16), 0.23, 0.16)
    return _tail(out, 0.25, delay_ms=41, feedback=0.3)[: int(1.1 * RATE)]


RECIPES = {
    'rank_up': rank_up,
    'laser_zap': laser_zap,
    'twin_laser': twin_laser,
    'heavy_laser': heavy_laser,
    'swarm_zap': swarm_zap,
    'coil_charge': coil_charge,
    'coil_crack': coil_crack,
    'drone_chirp': drone_chirp,
    'horn_blip': horn_blip,
    'robot_chitter': robot_chitter,
}


def render(recipe: str, seed: int, **kw) -> np.ndarray:
    """`kw` goes to the recipe: the unit-voice recipes (drone_chirp, horn_blip, robot_chitter) take `kind` and `pitch`."""
    return RECIPES[recipe](seed, **kw).astype(np.float32)


def write_wav(path: str, x: np.ndarray, peak_db: float = -1.0) -> None:
    """16-bit mono WAV, peak-normalised to `peak_db` dBFS, with a 5 ms fade-out so a take never ends on a click."""
    x = np.asarray(x, dtype=np.float64)
    fade = min(len(x), int(0.005 * RATE))
    if fade:
        x[-fade:] *= np.linspace(1, 0, fade)
    peak = np.max(np.abs(x)) or 1.0
    x = x / peak * 10 ** (peak_db / 20)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((x * 32767).astype('<i2').tobytes())
