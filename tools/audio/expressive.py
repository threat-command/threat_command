"""A rough, numeric stand-in for "does this voice act?": how much pitch and loudness move within a line.

Flat read-aloud speech holds a narrow pitch band at an even level; excited or shouted game lines swing in pitch and loudness. Per take:
  pitch_range   semitones between the 10th and 90th percentile of the voiced pitch track
  pitch_sd      standard deviation of that track, in semitones
  loud_range    dB between the 10th and 90th percentile of frame loudness over voiced frames
and per unit (a unit's select / move / attack lines):
  voice_spread  semitones between the highest and lowest typical pitch of the unit's lines: one voice stays within a few
                semitones; an engine that re-invents the voice on every call (Qwen3 voice design) drifts 8-10
It is a coarse guide for comparing engines on the same lines, not a quality score: listening decides.

    python3 tools/audio/expressive.py <batch dir>=<label> ...      prints the median of each measure per batch, using the unprocessed takes
"""
from __future__ import annotations

import glob
import json
import os
import sys
import wave

import numpy as np

FRAME = 0.04
HOP = 0.01


def load(path: str) -> tuple[np.ndarray, int]:
    with wave.open(path) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(np.float64) / 32768
        return x, w.getframerate()


def pitch_track(x: np.ndarray, rate: int, fmin: float = 60, fmax: float = 500) -> tuple[np.ndarray, np.ndarray]:
    """Per-frame pitch (Hz, NaN when unvoiced) by normalised autocorrelation, and per-frame loudness (dB)."""
    n, hop = int(FRAME * rate), int(HOP * rate)
    lo, hi = int(rate / fmax), int(rate / fmin)
    f0, db = [], []
    for start in range(0, len(x) - n, hop):
        frame = x[start:start + n] * np.hanning(n)
        energy = float(np.dot(frame, frame))
        db.append(10 * np.log10(energy / n + 1e-12))
        if energy < 1e-6:
            f0.append(np.nan)
            continue
        ac = np.correlate(frame, frame, 'full')[n - 1:]
        ac /= ac[0]
        lag = lo + int(np.argmax(ac[lo:hi]))
        f0.append(rate / lag if ac[lag] > 0.75 else np.nan)
    f0, db = np.array(f0), np.array(db)
    f0[db < db.max() - 30] = np.nan  # only frames within 30 dB of the line's peak: breath and room noise are not speech
    # Undo octave errors (the commonest autocorrelation mistake): fold each voiced frame to within 6 semitones of the median.
    v = ~np.isnan(f0)
    if v.any():
        med = np.median(f0[v])
        st = 12 * np.log2(f0[v] / med)
        st = st - 12 * np.round(st / 12)
        f0[v] = med * 2 ** (st / 12)
    return f0, db


def measure(path: str) -> dict[str, float] | None:
    x, rate = load(path)
    f0, db = pitch_track(x, rate)
    voiced = ~np.isnan(f0)
    if voiced.sum() < 10:
        return None
    semis = 12 * np.log2(f0[voiced] / np.median(f0[voiced]))
    return {
        'pitch_range': float(np.percentile(semis, 90) - np.percentile(semis, 10)),
        'pitch_sd': float(np.std(semis)),
        'loud_range': float(np.percentile(db[voiced], 90) - np.percentile(db[voiced], 10)),
    }


def batch(directory: str) -> dict[str, float]:
    """Median measures over a batch's unprocessed voice takes (the first voice of each line, before the radio filter)."""
    with open(os.path.join(directory, 'manifest.json')) as f:
        events = [e for e in json.load(f) if e['route'] == 'Voice']
    rows = []
    for e in events:
        raws = sorted(p for p in glob.glob(os.path.join(directory, e['event'], f"{e['event']}_{e['take']}.raw0.*.wav"))
                      if not p.endswith(('.trim.wav', '.aligned.wav', '.stretch.wav')))
        m = measure(raws[0]) if raws else None
        if m:
            rows.append(m)
    if not rows:
        return {}
    return {k: float(np.median([r[k] for r in rows])) for k in rows[0]} | {'lines': len(rows)}


def typical_pitch(path: str) -> float:
    """Median pitch of a take in Hz, with a looser voicing gate than pitch_track (only the centre of the line matters here)."""
    x, rate = load(path)
    n, hop = int(FRAME * rate), int(HOP * rate)
    lo, hi = int(rate / 500), int(rate / 60)
    f = []
    for start in range(0, len(x) - n, hop):
        frame = x[start:start + n] * np.hanning(n)
        if float(np.dot(frame, frame)) < 1e-5:
            continue
        ac = np.correlate(frame, frame, 'full')[n - 1:]
        ac /= ac[0]
        lag = lo + int(np.argmax(ac[lo:hi]))
        if ac[lag] > 0.6:
            f.append(rate / lag)
    return float(np.median(f)) if len(f) > 5 else float('nan')


def voice_spread(directory: str) -> float:
    """Median over units of the spread (semitones) of their lines' typical pitch."""
    with open(os.path.join(directory, 'manifest.json')) as f:
        events = [e for e in json.load(f) if e['route'] == 'Voice' and 'Voice' in e['event']]
    units: dict[str, list[float]] = {}
    for e in events:
        raws = sorted(p for p in glob.glob(os.path.join(directory, e['event'], f"{e['event']}_{e['take']}.raw0.*.wav"))
                      if not p.endswith(('.trim.wav', '.aligned.wav', '.stretch.wav')))
        if raws:
            units.setdefault(e['event'].split('Voice')[0], []).append(typical_pitch(raws[0]))
    spreads = [12 * np.log2(np.nanmax(v) / np.nanmin(v)) for v in units.values() if np.sum(~np.isnan(v)) >= 2]
    return float(np.median(spreads)) if spreads else float('nan')


if __name__ == '__main__':
    print(f"{'engine':24} {'pitch range st':>15} {'pitch sd st':>12} {'loud range dB':>14} {'voice spread st':>16} {'lines':>6}")
    for arg in sys.argv[1:]:
        d, label = arg.split('=', 1)
        m = batch(d)
        print(f"{label:24} {m.get('pitch_range', 0):15.1f} {m.get('pitch_sd', 0):12.2f} {m.get('loud_range', 0):14.1f} "
              f"{voice_spread(d):16.1f} {m.get('lines', 0):6}")
