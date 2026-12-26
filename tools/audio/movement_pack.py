"""Add the 2050 locomotion edits to an existing pack, without rebuilding it.

python3 tools/audio/movement_pack.py <sound-library> <existing pack directory>
Requires ffmpeg with libopus. Only the recipe's events and output paths are owned here.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

RECIPE = Path(__file__).resolve().parents[2] / 'docs/skins/2050/movement-sfx.json'


def tread_layer(spec, length):
    """Original, procedural track clatter: `clanks` metallic hits spaced exactly length/clanks apart, so the layer wraps.

    Each hit is decaying inharmonic partials (pitch varied per hit, deterministically) plus a band-passed noise tick from a
    seeded source. Each hit has decayed to near silence before the next, so the loop point has no click.
    """
    period = length / spec['clanks']
    tm, idx = f'mod(t,{period:.9f})', f'floor(t/{period:.9f})'
    hit = f'(1-exp(-{tm}*3000))*(0.8+0.2*sin({idx}*2.399))'
    tone = '+'.join(f"{amp}*sin(2*PI*{f}*(1+0.06*sin({idx}*{vary}))*{tm})*exp(-{tm}*{decay})" for f, amp, decay, vary in spec['partials'])
    return (f"aevalsrc='{hit}*({tone})':s=48000:d={length:.9f},aformat=channel_layouts=mono[tone];"
            f"anoisesrc=color=white:seed={spec['seed']}:sample_rate=48000:duration={length:.9f},aformat=channel_layouts=mono,"
            f"bandpass=f={spec['noise_hz']}:width_type=h:w={spec['noise_hz']}[nz];"
            f"aevalsrc='{hit}*exp(-{tm}*{spec['noise_decay']})':s=48000:d={length:.9f},aformat=channel_layouts=mono[nenv];"
            f"[nz][nenv]amultiply,volume={spec['noise_db']}dB[tick];"
            f"[tone][tick]amix=inputs=2:normalize=0,lowpass=f={spec['lowpass']},volume={spec['db']}dB[tread]")


def render(row, root, output):
    inputs, filters, clips = [], [], []
    for i, clip in enumerate(row['clips']):
        src = root / clip['path']
        if hashlib.sha256(src.read_bytes()).hexdigest() != clip['sha256']:
            raise ValueError(f'Unexpected source bytes: {src}')
        inputs += ['-i', str(src)]
        filters.append(f"[{i}:a]atrim=start={clip['start']}:duration={clip['length']},asetpts=PTS-STARTPTS,"
                       f"aresample=48000,aformat=channel_layouts=mono,apad=pad_dur={clip.get('pad', 0)}[clip{i}]")
        clips.append(f'[clip{i}]')
    duration = sum(c['length'] + c.get('pad', 0) for c in row['clips'])
    fade = row['crossfade']
    filters += [f"{''.join(clips)}concat=n={len(clips)}:v=0:a=1,{row['filter']},asplit[body][head]",
                f'[body]atrim=start={fade}:end={duration},asetpts=PTS-STARTPTS[b]',
                f'[head]atrim=end={fade},asetpts=PTS-STARTPTS[h]',
                f'[b][h]acrossfade=d={fade}[eng]']
    if 'tread' in row:  # the loop is `duration - fade` long once the ends are crossfaded; the layer is built to that length
        filters += [tread_layer(row['tread'], duration - fade), '[eng][tread]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-23:TP=-3:LRA=7[out]']
    else:
        filters.append('[eng]loudnorm=I=-23:TP=-3:LRA=7[out]')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', ';'.join(filters), '-map', '[out]',
                    '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-ar', '48000',
                    '-c:a', 'libopus', '-b:a', '48k', str(output)], check=True)


def append(library, pack):
    recipe = json.loads(RECIPE.read_text())
    manifest = pack / 'audio/events.json'
    doc = json.loads(manifest.read_text())
    ids = {r['event'] for r in recipe['loops']}
    if not isinstance(doc.get('skin'), dict):
        raise ValueError('Expected a skin pack')
    doc['events'] = [e for e in doc['events'] if e['id'] not in ids]
    credits_path = pack / 'CREDITS.md'
    credits = credits_path.read_text()
    intro, music = credits.split('Music, played', 1)
    intro = intro.split('Locomotion loops,', 1)[0]
    credits_lines = []
    with tempfile.TemporaryDirectory(dir=pack) as stage:
        rendered = []
        for row in recipe['loops']:
            name = row['event']
            rel = f'audio/movement/{name}.ogg'
            temp = Path(stage) / f'{name}.ogg'
            render(row, library, temp)
            rendered.append((temp, pack / rel))
            doc['events'].append(dict(id=name, kind='sound', files=[rel], filesMorning=[], filesEvening=[], filesNight=[], attack=[], decay=[],
                                      volume=row['volume'], minVolume=0, volumeShift=0, pitchShift=[0, 0], delayMs=[0, 0], limit=row['limit'], loopCount=0,
                                      priority='lowest', control=['loop'], type=['world', 'shrouded', 'everyone'], minRange=40, maxRange=row['range'], lowPassCutoff=0))
            source = recipe['sources'][row['source']]
            credits_lines.append(f"- **{source['name']}** by {source['author']}, {source['licence']}, {source['url']}: {name}")
            if 'tread' in row:
                layer = recipe['synth'][row['tread']['synth']]
                credits_lines.append(f"- {layer['name']}, {layer['licence']}, made by {layer['author']} ({layer['url']}): {name}")
        for temp, dest in rendered:
            dest.parent.mkdir(parents=True, exist_ok=True)
            if not dest.exists() or dest.read_bytes() != temp.read_bytes():
                temp.replace(dest)
    doc['events'].sort(key=lambda event: event['id'].lower())
    manifest.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + '\n')
    credits_path.write_text(intro + 'Locomotion loops, edited from existing recordings (trimmed and filtered, arranged for steps, crossfaded and levelled):\n\n'
                            + '\n'.join(credits_lines) + '\n\nMusic, played' + music)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('library', type=Path)
    parser.add_argument('pack', type=Path)
    args = parser.parse_args()
    append(args.library, args.pack)
