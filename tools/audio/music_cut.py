#!/usr/bin/env python3
"""Cuts the match-end music (victory and defeat stings, the score screen's loop) out of the sound library's music tracks, on the track's own bar grid.

Reproducible: `python3 tools/audio/music_cut.py render` rebuilds every candidate of `CANDIDATES` below into --out (WAV, 16-bit stereo 44.1 kHz, and an MP3 beside it), each at
-16 LUFS integrated like the pack's music (pack.py `encode_music`). `python3 tools/audio/music_cut.py analyse <track.ogg> [bpm]` prints the track's tempo, the bar grid and,
per 4-bar phrase, the energy, the energy jump into it, and the mode (major or minor) its chords lean to; that is how the cut points in `CANDIDATES` were chosen.

How a cut is made
- Tempo and bar grid: the track's tempo comes from its file name when it has one (`_120bpm`), else it is searched; the beat phase is the one whose grid sits on the most onset
  energy, the downbeat the one of the four beats with the most bass onset energy. The cut times are then snapped to the strongest onset within 30 ms, so a cut lands on the hit.
- A sting is `bars` bars from a phrase start, then the downbeat that ends them rings: the music is cut 0.3 s after that downbeat and what is left is the downbeat's own reverb
  (`victory`: a bright room tail) or a low-pass that closes over the tail (`defeat`: the sound loses its top, as if power is cut). It does not stop dead.
- A loop is `bars` bars whose last `xfade` seconds are mixed under the start (equal power), so it wraps with no click and the beat keeps going.
Nothing here uses a model or a paid service; the material is the library's (CC0 unless the candidate's credit says otherwise).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import wave

import numpy as np
from scipy import signal

SR = 44100
HOP = 128
NFFT = 1024
LIBRARY = os.path.expanduser((os.environ.get('GEN_ASSETS_ROOT', '~/threat-command-assets') + '/sound-library'))
TARGET_LUFS = -16.0
CEILING_DB = -4.0

MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']


def load(path: str) -> np.ndarray:
    """The file as float32 stereo at 44.1 kHz, shape (n, 2)."""
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()


def bpm_of_name(path: str) -> float | None:
    m = re.search(r'[_-](\d+)bpm', os.path.basename(path))
    if not m:
        return None
    v = float(m.group(1))
    return v / 10 if v > 300 else v  # `through_the_sewers_1766bpm` is 176.6


def flux(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(onset strength, bass onset strength) per HOP-sample frame of the mono mix: positive spectral flux."""
    mono = x.mean(axis=1)
    win = np.hanning(NFFT).astype(np.float32)
    n = (len(mono) - NFFT) // HOP
    idx = np.arange(NFFT)[None, :] + HOP * np.arange(n)[:, None]
    mag = np.abs(np.fft.rfft(mono[idx] * win, axis=1))
    mag = np.log1p(mag * 10)
    d = np.maximum(mag[1:] - mag[:-1], 0)
    bass_bins = int(200 / (SR / NFFT))
    return np.concatenate([[0], d.sum(axis=1)]), np.concatenate([[0], d[:, :bass_bins].sum(axis=1)])


def grid(x: np.ndarray, bpm_hint: float | None) -> dict:
    """The bar grid: bpm, the time of the first downbeat, the bar length in seconds, and the onset envelopes."""
    on, bass = flux(x)
    fs = SR / HOP
    cands = [bpm_hint * (1 + e) for e in np.linspace(-0.02, 0.02, 81)] if bpm_hint else list(np.arange(78, 170, 0.25))
    best = (-1.0, 0.0, 0.0)
    n = len(on)
    for b in cands:
        p = fs * 60 / b
        for ph in np.arange(0, p, 0.5):
            ks = np.arange(ph, n - 1, p).astype(int)
            s = on[ks].sum() / len(ks)
            if s > best[0]:
                best = (s, float(b), float(ph))
    _, bpm, phase = best
    p = fs * 60 / bpm
    ks = np.arange(phase, n - 1, p)
    # which beat of four carries the bass: that is the downbeat
    per = [bass[ks[i::4].astype(int)].mean() for i in range(4)]
    first = int(np.argmax(per))
    t0 = ks[first] / fs
    return {'bpm': bpm, 't0': t0, 'bar': 4 * 60 / bpm, 'on': on, 'bass': bass, 'fs': fs}


def snap(g: dict, t: float, within: float = 0.03) -> float:
    """The strongest onset within `within` seconds of `t`."""
    fs = g['fs']
    lo, hi = int(max(0, (t - within) * fs)), int((t + within) * fs) + 1
    return (lo + int(np.argmax(g['on'][lo:hi]))) / fs if hi > lo else t


def bar_time(g: dict, bar_index: int) -> float:
    return g['t0'] + bar_index * g['bar']


def mode_of(x: np.ndarray) -> tuple[str, float]:
    """('C major' / 'A minor', margin): the best Krumhansl-Schmuckler key of the segment's chroma, and how far it beats the best of the other mode."""
    mono = x.mean(axis=1)
    n = len(mono) // 4096
    if n < 1:
        return '?', 0.0
    fr = mono[: n * 4096].reshape(n, 4096) * np.hanning(4096)
    mag = np.abs(np.fft.rfft(fr, axis=1)).mean(axis=0)
    f = np.arange(len(mag)) * SR / 4096
    ok = (f > 60) & (f < 2000)
    pc = (np.round(12 * np.log2(f[ok] / 440) + 9).astype(int)) % 12
    chroma = np.bincount(pc, weights=mag[ok] ** 2, minlength=12)
    best = {}
    for name, prof in (('major', MAJOR), ('minor', MINOR)):
        best[name] = max((np.corrcoef(np.roll(chroma, -k), prof)[0, 1], k) for k in range(12))
    m = 'major' if best['major'][0] >= best['minor'][0] else 'minor'
    return f'{NOTES[best[m][1]]} {m}', float(abs(best['major'][0] - best['minor'][0]))


def rms_db(x: np.ndarray) -> float:
    return float(10 * np.log10(np.mean(x.astype(np.float64) ** 2) + 1e-12))


def analyse(path: str, bpm: float | None = None) -> None:
    x = load(path)
    g = grid(x, bpm if bpm is not None else bpm_of_name(path))
    print(f"{os.path.basename(path)}: {len(x) / SR:.1f}s  bpm {g['bpm']:.2f}  first downbeat {g['t0']:.3f}s  bar {g['bar']:.3f}s")
    bars = int((len(x) / SR - g['t0']) / g['bar'])
    prev = None
    for b in range(0, bars - 4, 4):
        s, e = int(bar_time(g, b) * SR), int(bar_time(g, b + 4) * SR)
        seg = x[s:e]
        key, margin = mode_of(seg)
        db = rms_db(seg)
        print(f'  bar {b:4d}  t={bar_time(g, b):7.2f}s  {db:6.1f} dB  jump {0 if prev is None else db - prev:+5.1f}  {key} ({margin:.2f})')
        prev = db


# ---------------------------------------------------------------- rendering

def reverb_ir(seconds: float, rng: np.random.Generator) -> np.ndarray:
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = rng.standard_normal((n, 2)) * np.exp(-t * (6.9 / seconds))[:, None]  # -60 dB at `seconds`
    ir[:, 0] = signal.lfilter(*signal.butter(1, 7000 / (SR / 2)), ir[:, 0])
    ir[:, 1] = signal.lfilter(*signal.butter(1, 7000 / (SR / 2)), ir[:, 1])
    return ir.astype(np.float32) / np.sqrt(np.sum(ir ** 2, axis=0) + 1e-9).astype(np.float32) * 6


def sting(x: np.ndarray, g: dict, start_bar: int, bars: int, kind: str, tail_s: float = 2.0) -> np.ndarray:
    """`bars` bars from `start_bar`; the downbeat that ends them is kept for 0.3 s and left to ring (victory: room tail) or to lose its top end (defeat)."""
    s = snap(g, bar_time(g, start_bar))
    e = snap(g, bar_time(g, start_bar + bars))
    keep = e + 0.3
    seg = x[int(s * SR): int(keep * SR)].copy()
    n = len(seg)
    seg[: int(0.004 * SR)] *= np.linspace(0, 1, int(0.004 * SR))[:, None]  # no click at the start
    hold = n - int(0.3 * SR)
    pad = int(tail_s * SR)
    out = np.concatenate([seg, np.zeros((pad, 2), np.float32)])
    if kind == 'victory':
        env = np.ones(n, np.float32)
        env[hold:] = np.cos(np.linspace(0, np.pi / 2, n - hold)) ** 2  # the dry hit fades over 0.3 s
        dry = np.concatenate([seg * env[:, None], np.zeros((pad, 2), np.float32)])
        # the wet send is the last beat only, so the room rings the hit rather than the whole phrase
        send = np.zeros_like(out)
        send[hold - int(0.15 * SR): n] = seg[hold - int(0.15 * SR):]
        wet = np.stack([signal.fftconvolve(send[:, c], reverb_ir(tail_s, np.random.default_rng(7 + c))[:, c])[: len(out)] for c in range(2)], axis=1)
        y = dry + 0.55 * wet
    else:
        # defeat: from the downbeat on, the sound slides through four low-passes (9 kHz, 2.5 kHz, 700 Hz, 250 Hz) while it fades, and a quiet tail of the lowest one is left to die
        ext = np.concatenate([x[int(e * SR): int((e + 0.3 + tail_s) * SR)].copy()])
        ext = ext[: int((0.3 + tail_s) * SR)]
        if len(ext) < int((0.3 + tail_s) * SR):
            ext = np.concatenate([ext, np.zeros((int((0.3 + tail_s) * SR) - len(ext), 2), np.float32)])
        body = x[int(s * SR): int(e * SR)].copy()
        body[: int(0.004 * SR)] *= np.linspace(0, 1, int(0.004 * SR))[:, None]
        m = len(ext)
        stages = [signal.sosfilt(signal.butter(2, fc / (SR / 2), output='sos'), ext, axis=0) for fc in (9000, 2500, 700, 250)]
        t = np.linspace(0, 1, m)[:, None]
        # piecewise-linear morph between stages
        pos = t * (len(stages) - 1)
        mix = np.zeros_like(ext)
        for i, st in enumerate(stages):
            w = np.clip(1 - np.abs(pos - i), 0, 1)
            mix += st * w
        fade = np.exp(-t * 3.2)
        fade[: int(0.02 * SR)] = 1.0
        y = np.concatenate([body, (mix * fade).astype(np.float32)])
        y[len(body):] *= np.minimum(1, (m - np.arange(m)[:, None] * 1.0) / (0.4 * SR)).astype(np.float32)
    return y.astype(np.float32)


def loop(x: np.ndarray, g: dict, start_bar: int, bars: int, xfade: float = 1.5) -> np.ndarray:
    """A seamless loop of `bars` bars: the `xfade` seconds of music after the loop point are mixed (equal power) under the start, so the wrap carries the beat on."""
    s = snap(g, bar_time(g, start_bar))
    e = snap(g, bar_time(g, start_bar + bars))
    n = int(round((e - s) * SR))
    k = int(xfade * SR)
    seg = x[int(s * SR): int(s * SR) + n + k].copy()
    head, tail = seg[:k], seg[n: n + k]
    t = np.linspace(0, np.pi / 2, k)[:, None]
    out = seg[:n].copy()
    out[:k] = head * np.sin(t) + tail * np.cos(t)  # the start rises as the continuation falls: the wrap is the continuation of the last bar
    return out.astype(np.float32)


def write_wav(path: str, y: np.ndarray) -> None:
    pcm = (np.clip(y, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def measure(path: str) -> tuple[float, float]:
    """(integrated LUFS, true peak dBTP) by ffmpeg's EBU R128 filter."""
    r = subprocess.run(['ffmpeg', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True, check=True)
    tail = r.stderr[r.stderr.rindex('Summary:'):]
    return float(re.search(r'I:\s+(-?[\d.]+) LUFS', tail).group(1)), float(re.search(r'Peak:\s+(-?[\d.]+) dBFS', tail).group(1))


def read_wav(path: str) -> np.ndarray:
    with wave.open(path, 'rb') as w:
        raw = w.readframes(w.getnframes())
    return (np.frombuffer(raw, dtype='<i2').reshape(-1, 2) / 32768).astype(np.float32)


def normalise(y: np.ndarray, tmp: str) -> np.ndarray:
    """-16 LUFS integrated with the true peak under the ceiling: one gain, then ffmpeg's `alimiter` if that leaves the peak over (as pack.py does), then the gain is trimmed for
    what the limiter took and the limiter run again; up to four rounds, until the loudness is within 0.2 LU of the target."""
    z = y
    for _ in range(4):
        write_wav(tmp, z)
        lufs, peak = measure(tmp)
        if abs(lufs - TARGET_LUFS) < 0.2 and peak <= CEILING_DB + 0.05:
            return z
        gain = TARGET_LUFS - lufs
        z = z * (10 ** (gain / 20))
        if peak + gain > CEILING_DB:
            write_wav(tmp, z)
            lim = tmp + '.lim.wav'
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-af', f'alimiter=limit={10 ** ((CEILING_DB - 0.3) / 20):.4f}:attack=3:release=40:level=disabled', '-ar', str(SR), '-c:a', 'pcm_s16le', lim], check=True)
            z = read_wav(lim)
            os.remove(lim)
    return z


# Every candidate: where it comes from and where it was cut. `bar` indexes the bar grid `analyse` prints. See candidates.md for why each was chosen.
CANDIDATES_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'music_candidates.json')


def cut(source: str, spec: dict, tmp: str) -> np.ndarray:
    """One candidate cut from the track at `source`: `spec` is {kind, startBar, bars[, bpm, xfade, tail]}; the result is at -16 LUFS under the true-peak ceiling. `tmp` is a scratch WAV path."""
    x = load(source)
    g = grid(x, spec.get('bpm') or bpm_of_name(source))
    y = loop(x, g, spec['startBar'], spec['bars'], spec.get('xfade', 1.5)) if spec['kind'] == 'score' else sting(x, g, spec['startBar'], spec['bars'], spec['kind'], spec.get('tail', 2.0))
    return normalise(y, tmp)


def render(out_dir: str, only: list[str] | None = None) -> list[dict]:
    os.makedirs(out_dir, exist_ok=True)
    cache: dict[str, tuple[np.ndarray, dict]] = {}
    report = []
    for c in json.load(open(CANDIDATES_FILE)):
        if only and c['name'] not in only:
            continue
        src = os.path.join(LIBRARY, c['source'])
        if src not in cache:
            x = load(src)
            cache[src] = (x, grid(x, c.get('bpm') or bpm_of_name(src)))
        x, g = cache[src]
        y = loop(x, g, c['startBar'], c['bars'], c.get('xfade', 1.5)) if c['kind'] == 'score' else sting(x, g, c['startBar'], c['bars'], c['kind'], c.get('tail', 2.0))
        y = normalise(y, os.path.join(out_dir, '.tmp.wav'))
        base = os.path.join(out_dir, c['name'])
        write_wav(base + '.wav', y)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', base + '.wav', '-c:a', 'libmp3lame', '-b:a', '192k', base + '.mp3'], check=True)
        lufs, peak = measure(base + '.wav')
        key, _ = mode_of(x[int(bar_time(g, c['startBar']) * SR): int(bar_time(g, c['startBar'] + c['bars']) * SR)])
        row = {'name': c['name'], 'kind': c['kind'], 'source': c['source'], 'bpm': round(g['bpm'], 2), 'startBar': c['startBar'], 'bars': c['bars'], 'key': key,
               'start': round(snap(g, bar_time(g, c['startBar'])), 3), 'end': round(snap(g, bar_time(g, c['startBar'] + c['bars'])), 3),
               'seconds': round(len(y) / SR, 2), 'lufs': round(lufs, 2), 'peakDb': round(peak, 2)}
        report.append(row)
        print(json.dumps(row), flush=True)
    try:
        os.remove(os.path.join(out_dir, '.tmp.wav'))
    except OSError:
        pass
    return report


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('analyse')
    a.add_argument('track')
    a.add_argument('bpm', nargs='?', type=float)
    r = sub.add_parser('render')
    r.add_argument('--out', required=True)
    r.add_argument('--only', nargs='*')
    args = ap.parse_args(argv)
    if args.cmd == 'analyse':
        analyse(args.track, args.bpm)
    else:
        render(args.out, args.only)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
