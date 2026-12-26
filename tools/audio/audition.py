"""The step-3 audition: three takes of each new flight, impact, field, point-defence and jamming sound, as wav and ogg beside an index.html.

    .venv (torch, transformers) python3 tools/audio/audition.py <out dir>

One-shots are rendered exactly as the pack builds them (sfx.build's seeds), so take 1 is the shipped file. Loops take seeds 1 to 3; the
pack ships seed 1. Every take is measured from the file on disk: spectral centroid, energy above 3 kHz, the loop's seam, and the top CLAP
label of the library's prompts. A local review file: it holds our own synthesis and Kenney CC0 layers, and is never published.
"""
from __future__ import annotations

import html
import json
import os
import wave

import numpy as np
import soundfile as sf

import pack
import sfx
import synth

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '../..'))

# (group, [(event, loop name or None)]). A one-shot's recipe is its entry in docs/skins/2050/sfx.json `specials`.
GROUPS = [
    ('Flights: loops that follow their missile or shell', [(f'{n}Ambient', n) for n in ('GuidedMissile', 'UnguidedRocket', 'BallisticMissile', 'ArtilleryShell', 'FlatShell')]),
    ('Impacts: a flying weapon going off, by its kind', [(e, None) for e in ('DetonationMissile', 'DetonationShell', 'DetonationBallistic')]),
    ('Fields: loops on the ground', [(f'{n}Ambient', n) for n in ('FireField', 'FireFieldSmall', 'HeatZone', 'CorrosivePool', 'CorrosivePoolSmall', 'FireWallSegment')]),
    ('Point defence', [(e, None) for e in ('Weapon_VigilPointDefense', 'Weapon_LumenPointDefense')]),
    ('Jamming and shot-down stings', [(e, None) for e in ('MunitionShotDown', 'MunitionJammed')]),
    ('Static: the always-on field of the Static', [('StaticAmbient', 'StaticField')]),
]


def loop_wav(path: str, name: str, seed: int) -> None:
    """A loop as sfx.write_loop writes it (16-bit, -6 dB peak, no fade: a fade would put a dip in the seam)."""
    x = sfx.ambient_loop(name, seed=seed)
    x = x / (np.abs(x).max() or 1.0) * 10 ** (-6.0 / 20)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sfx.RATE)
        w.writeframes((x * 32767).astype('<i2').tobytes())


def one_shot_wav(path: str, event: str, recipe: str, take: int) -> None:
    """A one-shot as sfx.build writes it: the same seed, fitted to 3 s, peak -1 dB."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    x = sfx.SPECIALS[recipe](np.random.default_rng(sum(map(ord, event)) * 10 + take), take)
    synth.write_wav(path, sfx.fit(x, 3.0), peak_db=-1.0)


def spectrum(y: np.ndarray) -> tuple[float, float]:
    """(centroid in Hz, share of the energy above 3 kHz in percent) of a mono take."""
    spec = np.abs(np.fft.rfft(y * np.hanning(y.size))) ** 2
    f = np.fft.rfftfreq(y.size, 1.0 / sfx.RATE)
    total = float(spec.sum()) or 1e-20
    return float((f * spec).sum() / total), 100.0 * float(spec[f >= 3000].sum()) / total


def seam(y: np.ndarray) -> float:
    """The wrap step (last sample to first) over the sound's own 99th-percentile sample step: the rule test_audio.py holds every loop to
    (under 6). A median baseline would flag a low hum's wrap for nothing, since its neighbouring samples barely differ."""
    step = float(np.percentile(np.abs(np.diff(y)), 99)) or 1e-12
    return abs(float(y[0]) - float(y[-1])) / step


def main(out: str) -> dict:
    from library import PROMPTS, Clap
    with open(os.path.join(ROOT, 'docs/skins/2050/sfx.json')) as fh:
        specials = json.load(fh)['specials']
    clap = Clap()
    result: dict[str, list[dict]] = {}
    for _, items in GROUPS:
        for event, loop in items:
            clips = []
            takes = []
            for take in (1, 2, 3):
                wav = os.path.join(out, event, f'{event}_{take}.wav')
                if loop:
                    loop_wav(wav, loop, take)
                else:
                    one_shot_wav(wav, event, specials[event], take)
                pack.encode(wav, wav[:-4] + '.ogg')
                y, _ = sf.read(wav, dtype='float64')
                clips.append(y)
                takes.append({'take': take, 'seconds': round(y.size / sfx.RATE, 3)})
            centroid_and_share = [spectrum(y) for y in clips]
            scores = clap.scores(clap.embed(clips))
            for t, y, (centroid, share), sc in zip(takes, clips, centroid_and_share, scores):
                c, s, text = PROMPTS[int(np.argmax(sc))]
                t.update(centroidHz=round(centroid), above3kHzPct=round(share, 1), clap=f'{c}/{s}: {text}', clapScore=round(float(sc.max()), 3),
                         seam=round(seam(y), 2) if loop else None)
            result[event] = takes
    return result


def page(out: str, result: dict[str, list[dict]]) -> str:
    esc = html.escape
    parts = ['<!doctype html><meta charset="utf-8"><title>2050 step 3 audition</title>',
             '<style>body{font:14px system-ui,sans-serif;margin:24px;max-width:1180px}table{border-collapse:collapse;width:100%;margin:6px 0 22px}'
             'td,th{border-bottom:1px solid #ddd;padding:4px 8px;text-align:left;vertical-align:middle}th{font-weight:600}code{font-size:12px}</style>',
             '<h1>2050 step 3: flight, impact, field, point-defence and jamming sounds</h1>',
             '<p>Three takes each. The ogg plays in the page; the wav beside it is the same take at full resolution. Loops are seeds 1 to 3 (the pack ships seed 1).</p>',
             '<p>Seam: the wrap step over the take\'s own 99th-percentile sample step. The loop tests hold every loop under 6; a click shows far above that. '
             'CLAP is the top library prompt for the take (laion/larger_clap_general), a label to read, not a verdict.</p>']
    for group, items in GROUPS:
        parts.append(f'<h2>{esc(group)}</h2>')
        for event, loop in items:
            parts.append(f'<h3><code>{esc(event)}</code>{" (loop, " + esc(loop) + ")" if loop else " (one-shot)"}</h3>')
            parts.append('<table><tr><th>take</th><th>listen</th><th>seconds</th><th>centroid</th><th>energy above 3 kHz</th><th>seam</th><th>CLAP top label</th></tr>')
            for t in result[event]:
                n = t['take']
                seam_cell = '' if t['seam'] is None else f"{t['seam']}"
                parts.append(f'<tr><td>{n}</td><td><audio controls preload="none" src="{esc(event)}/{esc(event)}_{n}.ogg"></audio> '
                             f'<a href="{esc(event)}/{esc(event)}_{n}.wav">wav</a></td><td>{t["seconds"]}</td><td>{t["centroidHz"]} Hz</td>'
                             f'<td>{t["above3kHzPct"]}%</td><td>{seam_cell}</td><td>{esc(t["clap"])} ({t["clapScore"]})</td></tr>')
            parts.append('</table>')
    return '\n'.join(parts) + '\n'


if __name__ == '__main__':
    import sys
    target = sys.argv[1]
    os.makedirs(target, exist_ok=True)
    measured = main(target)
    with open(os.path.join(target, 'measurements.json'), 'w') as fh:
        json.dump(measured, fh, indent=2)
    with open(os.path.join(target, 'index.html'), 'w') as fh:
        fh.write(page(target, measured))
    print(f'{len(measured)} sounds, {sum(len(v) for v in measured.values())} takes -> {target}')
