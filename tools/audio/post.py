"""Post-processing for the 2050 skin's voices and layered sounds, with ffmpeg filters.

The faction treatments follow the voice direction in docs/skins/2050/audio.md: Argent clean radio with a data chirp at the end, Kiln a
loudspeaker horn (EVA) or squad radio (units), Fray a noisy hacked channel.
"""
from __future__ import annotations

import os
import subprocess

FILTERS = {
    # Clean military radio: narrow band, light compression.
    'argent_radio': 'highpass=f=320,lowpass=f=3600,acompressor=threshold=-18dB:ratio=4:attack=5:release=80,volume=1.4',
    # Neutral AI announcer: full band, a touch of chorus so it reads as synthetic.
    'argent_eva': 'highpass=f=90,chorus=0.7:0.8:22:0.25:0.3:2,acompressor=threshold=-16dB:ratio=3',
    # Squad radio with grit.
    'kiln_radio': 'highpass=f=450,lowpass=f=3000,acrusher=bits=10:mix=0.25,acompressor=threshold=-20dB:ratio=6,volume=1.6',
    # A loudspeaker horn on a pole: band-limited, overdriven, slapback from buildings.
    'kiln_eva': 'highpass=f=500,lowpass=f=2600,acrusher=bits=8:mix=0.3,aecho=0.8:0.6:120|260:0.35|0.2,acompressor=threshold=-18dB:ratio=6,volume=1.8',
    # Street radio: band-limited and lightly crushed.
    'fray_radio': 'highpass=f=380,lowpass=f=3400,acrusher=bits=9:mix=0.3,acompressor=threshold=-20dB:ratio=5,volume=1.5',
    # A hacked channel: crushed harder, with a wobble.
    'fray_eva': 'highpass=f=420,lowpass=f=3000,acrusher=bits=6:mix=0.45,vibrato=f=7:d=0.15,acompressor=threshold=-20dB:ratio=6,volume=1.6',
}


def _run(args: list[str]) -> None:
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *args], check=True)


def trim(src: str, dst: str) -> None:
    """Cut silence from both ends of a spoken line: TTS pads about a second at the end, which delays Argent's chirp and the next voice.
    sox, because ffmpeg 9's areverse + silenceremove leaves the tail in place."""
    subprocess.run(['sox', src, dst, 'silence', '1', '0.01', '-45d', 'reverse', 'silence', '1', '0.01', '-45d', 'reverse', 'pad', '0', '0.06'], check=True)


def trim_start(src: str, dst: str) -> None:
    """Cut the silence before a recording's first transient, so layered takes line up on their delays."""
    subprocess.run(['sox', src, dst, 'silence', '1', '0.002', '-40d'], check=True)


def duration(path: str) -> float:
    return float(subprocess.run(['soxi', '-D', path], check=True, capture_output=True, text=True).stdout)


def align(srcs: list[str], dsts: list[str]) -> None:
    """Trim each take of a line spoken by several voices, then time-stretch every take to the first one's length (pitch kept), so
    voices meant to speak together finish together. Without it a slower voice lands its last word after the others ("March. March.")."""
    for s, d in zip(srcs, dsts):
        trim(s, d)
    target = duration(dsts[0])
    for d in dsts[1:]:
        factor = min(1.33, max(0.75, duration(d) / target))
        if abs(factor - 1) > 0.01:
            tmp = d[:-4] + '.stretch.wav'
            subprocess.run(['sox', d, tmp, 'tempo', '-s', f'{factor:.4f}'], check=True)
            os.replace(tmp, d)


def treat(src: str, dst: str, name: str) -> None:
    trimmed = dst[:-4] + '.trim.wav'
    trim(src, trimmed)
    _run(['-i', trimmed, '-af', f'{FILTERS[name]},alimiter=limit=0.89', '-ar', '48000', '-ac', '1', dst])


def peak(src: str, dst: str, db: float = -1.0) -> None:
    """Normalise the peak to `db` dBFS (generated weapons come back at 0 dBFS and clip once pitch-shifted)."""
    subprocess.run(['sox', src, dst, 'gain', '-n', str(db)], check=True)


def append(first: str, second: str, dst: str, gap_s: float = 0.04) -> None:
    """`first`, a short silence, then `second` (Argent's data chirp after a line)."""
    _run(['-i', first, '-i', second, '-filter_complex',
          f'[0]apad=pad_dur={gap_s}[a];[a][1]concat=n=2:v=0:a=1,alimiter=limit=0.89', '-ar', '48000', '-ac', '1', dst])


def mix(srcs: list[str], dst: str, delays_ms: list[int] | None = None, gains: list[float] | None = None) -> None:
    """Layer several takes into one (a coilgun = cannon body + charge + crack; two Levies answering together)."""
    delays_ms = delays_ms or [0] * len(srcs)
    gains = gains or [1.0] * len(srcs)
    args: list[str] = []
    for s in srcs:
        args += ['-i', s]
    chains = [f'[{i}]adelay={d}|{d},volume={g}[s{i}]' for i, (d, g) in enumerate(zip(delays_ms, gains))]
    inputs = ''.join(f'[s{i}]' for i in range(len(srcs)))
    graph = ';'.join(chains) + f';{inputs}amix=inputs={len(srcs)}:duration=longest:normalize=0,alimiter=limit=0.89'
    _run([*args, '-filter_complex', graph, '-ar', '48000', '-ac', '1', dst])


def to_m4a(src: str, dst: str, kbps: int = 128) -> None:
    """A small AAC copy for the listening page (this ffmpeg build has no libvorbis; the shipping format is still open)."""
    _run(['-i', src, '-c:a', 'aac', '-b:a', f'{kbps}k', dst])
