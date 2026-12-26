"""Machine-voice treatments for the Null Directive (2026-10-26 pilot): the same spoken take in three clearly different voices.

    A  plain     the Qwen3-TTS take with light processing (`A_FILTER`): a flat synthetic voice, still human-sized
    B  machine   `heavy()`: the formants dropped by a sixth of the spectrum, a 58 Hz ring modulator, a sample-and-hold bit crush
    C  vocoder   `vocode()`: the take's spectral envelope imposed on OUR OWN carrier, a 82 Hz sawtooth with noise for the consonants.
                 The speaker's pitch is thrown away: whatever Qwen read, the voice buzzes on one note, like a speak-and-spell
                 built from a machine's own oscillator. (The words still come from a Qwen take; no text-to-speech runs in the signal
                 path, so this is the "fully synthesised" voice as far as the sound goes, not as far as the words go.)

Pure numpy and sox. Every function takes and gives mono float arrays at RATE (48 kHz), except `heavy`, which needs sox for its formant shift.
"""
from __future__ import annotations

import os
import subprocess
import tempfile
import wave

import numpy as np

RATE = 48_000

# Treatment A: the flat synthetic voice, lightly processed: a bright presence lift, a 9 ms comb so it rings a little metallic, steady compression.
A_FILTER = 'highpass=f=110,lowpass=f=7500,equalizer=f=2400:t=q:w=1.2:g=3,aecho=0.7:0.5:9:0.3,acompressor=threshold=-20dB:ratio=4,volume=1.3,alimiter=limit=0.89'


def load(path: str) -> np.ndarray:
    with wave.open(path) as w:
        assert w.getframerate() == RATE and w.getnchannels() == 1
        return np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(np.float64) / 32768


# ---------- C: the vocoder ----------
F0 = 82.0  # the carrier's one note (E2): a machine does not sing
BANDS = 34
N_FFT, HOP = 1024, 256


def carrier(n: int, f0: float = F0, noise: float = 0.55, seed: int = 7) -> np.ndarray:
    """Our oscillator: a band-limited sawtooth (every harmonic below 10 kHz) plus white noise, so the vocoder has energy to shape in
    every band, the voiced ones from the harmonics and the consonants from the noise."""
    t = np.arange(n) / RATE
    saw = np.zeros(n)
    for k in range(1, int(10_000 / f0) + 1):
        saw += np.sin(2 * np.pi * k * f0 * t) / k
    saw /= np.abs(saw).max() or 1.0
    rng = np.random.default_rng(seed)
    return saw + noise * rng.normal(0, 0.3, n)


def _frames(x: np.ndarray) -> np.ndarray:
    pad = np.pad(x, (N_FFT, N_FFT + HOP))
    count = 1 + (len(pad) - N_FFT) // HOP
    idx = np.arange(N_FFT)[None, :] + HOP * np.arange(count)[:, None]
    return pad[idx] * np.hanning(N_FFT)[None, :]


def _band_edges() -> np.ndarray:
    return np.geomspace(100, 11_000, BANDS + 1)


def vocode(mod: np.ndarray, f0: float = F0, noise: float = 0.55, tilt: float = 0.6) -> np.ndarray:
    """The spectral envelope of `mod` (BANDS log-spaced bands, frame by frame) laid on a carrier of our own. `tilt` is a pre-emphasis on the
    modulator, a lift of the consonants' bands: 0.92 made the voice a 4.4 kHz-centroid hiss (still 100% under whisper); 0.6 keeps the same
    accuracy on six test lines at a 0.9 kHz centroid."""
    mod = np.append(mod[0], mod[1:] - tilt * mod[:-1])
    car = carrier(len(mod), f0, noise)
    fm, fc = np.fft.rfft(_frames(mod), axis=1), np.fft.rfft(_frames(car), axis=1)
    freqs = np.fft.rfftfreq(N_FFT, 1 / RATE)
    edges = _band_edges()
    gain = np.zeros(fm.shape)
    centres = np.sqrt(edges[:-1] * edges[1:])
    band_gain = np.zeros((fm.shape[0], BANDS))
    for b in range(BANDS):
        sel = (freqs >= edges[b]) & (freqs < edges[b + 1])
        if not sel.any():  # a band narrower than one FFT bin (the lowest ones): the bin nearest its centre stands for it
            sel = np.zeros(len(freqs), bool)
            sel[int(np.argmin(np.abs(freqs - centres[b])))] = True
        pm = np.mean(np.abs(fm[:, sel]) ** 2, axis=1)
        pc = np.mean(np.abs(fc[:, sel]) ** 2, axis=1)
        band_gain[:, b] = np.sqrt(pm / (pc + 1e-12))
    for i in range(fm.shape[0]):  # interpolate band gains over the bins so the carrier is shaped smoothly, not in steps
        gain[i] = np.interp(np.log(np.maximum(freqs, 1.0)), np.log(centres), band_gain[i])
    gain[:, freqs < 100] = 0.0
    out_frames = np.fft.irfft(fc * gain, n=N_FFT, axis=1) * np.hanning(N_FFT)[None, :]
    y = np.zeros(len(mod) + 2 * N_FFT + HOP)
    for i, fr in enumerate(out_frames):
        y[i * HOP:i * HOP + N_FFT] += fr
    y = y[N_FFT:N_FFT + len(mod)]
    return y / (np.abs(y).max() or 1.0)


# ---------- B: the heavy machine ----------
def formant_shift(x: np.ndarray, factor: float = 0.84) -> np.ndarray:
    """Formants down to `factor` of their frequency at the same length and a lower pitch: sox slows and lowers the tape, then restores the
    length (its tempo effect keeps pitch), so the voice keeps its words but becomes a bigger, hollower body."""
    with tempfile.TemporaryDirectory() as d:
        a, b = os.path.join(d, 'a.wav'), os.path.join(d, 'b.wav')
        with wave.open(a, 'wb') as w:
            w.setnchannels(1), w.setsampwidth(2), w.setframerate(RATE)
            w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
        subprocess.run(['sox', a, b, 'speed', f'{factor}', 'tempo', f'{1 / factor:.4f}'], check=True)
        return load(b)


def ring_mod(x: np.ndarray, freq: float = 58.0, mix: float = 0.6) -> np.ndarray:
    """The take multiplied by a sine: `mix` of the product (sidebands at f ± freq, the metallic part) over the dry voice."""
    t = np.arange(len(x)) / RATE
    return (1 - mix) * x + mix * x * np.sin(2 * np.pi * freq * t)


def bit_crush(x: np.ndarray, bits: int = 6, hold: int = 4) -> np.ndarray:
    """Sample-and-hold every `hold` samples (48 kHz / 4 = 12 kHz, aliasing and all), quantised to 2**bits levels."""
    held = np.repeat(x[::hold], hold)[:len(x)]
    levels = 2 ** (bits - 1)
    return np.round(held * levels) / levels


def heavy(x: np.ndarray) -> np.ndarray:
    y = formant_shift(x, 0.84)
    y = ring_mod(y, 58.0, 0.45)
    y = bit_crush(y / (np.abs(y).max() or 1.0) * 0.9, bits=7, hold=3)
    y = np.tanh(1.8 * y)  # a hard, overdriven edge
    return y / (np.abs(y).max() or 1.0)
