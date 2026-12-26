"""Local voices for the 2050 skin: Chatterbox Turbo running locally (a Chatterbox TTS service on 127.0.0.1), the open-source route.

The model is MIT-licensed (ResembleAI/chatterbox-turbo; the mlx-community conversion is Apache-2.0) and runs locally, so its output carries
no vendor terms. Each part's voice is a reference clip from kyutai/tts-voices, and only CC0 or CC-BY-4.0 clips are cast (never the
CC-BY-NC Expresso/EARS sets or Buzz's personal clips). CC-BY voices need a credit line, which local_voices.json records with each source.
See docs/licensing.md.

Chatterbox reads plain text; the eleven_v3/Fish delivery cues ([shouting], [stern]) are stripped before it speaks.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import urllib.request

URL = os.environ.get('CHATTERBOX_URL', 'http://127.0.0.1:6302/tts')
VOICES_JSON = os.path.join(os.path.dirname(__file__), 'local_voices.json')
OPEN_LICENCES = {'CC0-1.0', 'CC-BY-4.0'}


def plain(text: str) -> str:
    """The line without bracketed delivery cues and with tidy spacing."""
    return re.sub(r'\s+', ' ', re.sub(r'\[[^\]]*\]', ' ', text)).strip()


def cast(path: str = VOICES_JSON) -> dict[str, dict]:
    with open(path) as f:
        voices = json.load(f)
    bad = {k: v['license'] for k, v in voices.items() if v['license'] not in OPEN_LICENCES}
    if bad:
        raise ValueError(f'voices without an open licence: {bad}')
    return voices


def tts(slug: str, text: str, out_wav: str, timeout: float = 120) -> None:
    """Speak `text` with a Chatterbox voice slug; the server streams headerless PCM16 mono at 24 kHz."""
    body = json.dumps({'text': plain(text), 'voice': slug}).encode()
    req = urllib.request.Request(URL, data=body, method='POST', headers={'Content-Type': 'application/json'})
    raw = out_wav[:-4] + '.pcm'
    with urllib.request.urlopen(req, timeout=timeout) as r, open(raw, 'wb') as f:
        f.write(r.read())
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', raw,
                    '-ar', '48000', '-sample_fmt', 's16', out_wav], check=True)
    os.remove(raw)


# Kokoro-82M and Qwen3-TTS-0.6B-Base (both Apache-2.0) run through mlx-audio in their own venv, outside the repo, via mlx_worker.py.
# Kokoro speaks with its bundled preset voices (kokoro_voices.json). Qwen3-TTS Base has no presets: it clones the same CC0 / CC-BY
# reference clips as Chatterbox, which needs each clip's transcript (ref_text in local_voices.json).
MLX_PYTHON = os.environ.get('MLX_PYTHON', os.path.expanduser((os.environ.get('GEN_ASSETS_ROOT', '~/threat-command-assets') + '/threat-command-audio/.venv-mlx/bin/python')))
REF_DIR = os.environ.get('REF_VOICES', os.path.expanduser((os.environ.get('GEN_ASSETS_ROOT', '~/threat-command-assets') + '/threat-command-audio/ref-voices')))
KOKORO_JSON = os.path.join(os.path.dirname(__file__), 'kokoro_voices.json')
MODELS = {'kokoro': 'mlx-community/Kokoro-82M-bf16', 'qwen': 'mlx-community/Qwen3-TTS-12Hz-0.6B-Base-bf16'}
_workers: dict[str, subprocess.Popen] = {}


def _worker(engine: str) -> subprocess.Popen:
    w = _workers.get(engine)
    if w is None or w.poll() is not None:
        w = subprocess.Popen([MLX_PYTHON, os.path.join(os.path.dirname(__file__), 'mlx_worker.py'), MODELS[engine]],
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, bufsize=1)
        ready = json.loads(w.stdout.readline())
        if not ready.get('ready'):
            raise RuntimeError(f'{engine} worker did not start: {ready}')
        _workers[engine] = w
    return w


def _job(engine: str, job: dict, out_wav: str) -> None:
    w = _worker(engine)
    raw = out_wav[:-4] + '.24k.wav'
    w.stdin.write(json.dumps({**job, 'out': raw}) + '\n')
    reply = json.loads(w.stdout.readline())
    if not reply.get('ok'):
        raise RuntimeError(f'{engine}: {reply.get("error")}')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', raw, '-ac', '1', '-ar', '48000', '-sample_fmt', 's16', out_wav], check=True)
    os.remove(raw)


def kokoro_cast() -> dict[str, str]:
    with open(KOKORO_JSON) as f:
        return {k: v['voice'] for k, v in json.load(f).items()}


def kokoro_tts(voice: str, text: str, out_wav: str) -> None:
    """A Kokoro preset: 'a…' voices are American English, 'b…' British."""
    _job('kokoro', {'text': plain(text), 'voice': voice, 'lang_code': voice[0]}, out_wav)


def qwen_tts(cast_key: str, text: str, out_wav: str) -> None:
    """Qwen3-TTS cloning a cast key's open-licence reference clip."""
    v = cast()[cast_key]
    _job('qwen', {'text': plain(text), 'ref_audio': os.path.join(REF_DIR, v['file']), 'ref_text': v['ref_text']}, out_wav)


# Expressive local engines (solar.io, 2026-10-20: Kokoro and Qwen3-TTS Base read clearly but flat; a game needs excitement).
#   qwen-design   Qwen3-TTS-12Hz-1.7B-VoiceDesign (Apache-2.0): the voice AND its delivery come from a written instruction, so each line
#                 gets the part's description (designs.json) plus the line's delivery.
#   chatterbox-x  Chatterbox (original, not Turbo; MIT, mlx Apache-2.0) cloning the open-licence reference clips, with its emotion
#                 `exaggeration` turned up on lines that carry a delivery cue.
MODELS['qwen-design'] = 'mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16'
MODELS['chatterbox-x'] = 'mlx-community/chatterbox-fp16'

# A delivery cue in the script ([shouting] ...) to words the models act on. Untagged lines get the faction's default energy.
DELIVERY = {
    'shouting': 'shouting at full volume with high energy, like a soldier yelling over gunfire',
    'excited': 'excited and fired up, grinning, fast and energetic',
    'urgent': 'urgent and alarmed, fast and breathless',
    'stern': 'stern, forceful and commanding, every word hit hard',
}
FACTION_ENERGY = {
    'argent': 'focused and alert, with controlled intensity, like a professional in combat',
    'kiln': 'forceful and proud, loud and disciplined',
    'fray': 'lively, cocky and energetic, a little reckless',
}


def delivery(cast_key: str, text: str) -> tuple[str, bool]:
    """The words describing how a line is spoken, and whether the script asked for heightened emotion."""
    cues = [c.strip().lower() for c in re.findall(r'\[([^\]]*)\]', text)]
    acted = [DELIVERY.get(c, c) for c in cues]
    if acted:
        return '; '.join(acted), True
    return FACTION_ENERGY[cast_key.split('_')[0]], False


def qwen_design_tts(cast_key: str, text: str, out_wav: str) -> None:
    how, _ = delivery(cast_key, text)
    instruct = f"{designs()[cast_key]['description']} Delivery: {how}."
    _job('qwen-design', {'text': plain(text), 'instruct': instruct, 'language': 'english'}, out_wav)


def chatterbox_x_tts(cast_key: str, text: str, out_wav: str) -> None:
    v = cast()[cast_key]
    _, heightened = delivery(cast_key, text)
    knobs = {'exaggeration': 0.9, 'cfg_weight': 0.3} if heightened else {'exaggeration': 0.6, 'cfg_weight': 0.4}
    _job('chatterbox-x', {'text': plain(text), 'ref_audio': os.path.join(REF_DIR, v['file']), **knobs}, out_wav)


#   qwen-clone    design-then-clone: Qwen3 voice design is expressive but re-invents the voice on every call (one unit's lines drifted
#                 up to 10 semitones apart), so each part's voice is designed ONCE, reading its sample text with high energy, and
#                 Qwen3-TTS Base then clones that clip for every line. The clip is our own output from an Apache-2.0 model.
DESIGNED_DIR = os.path.join(REF_DIR, 'designed')


# Every part's designed voice is described in docs/skins/2050/voice/designs.json: who the voice is, how it delivers, an original
# sample it reads once, and its gender. Announcers were rewritten after solar.io's listen (2026-10-20): the first ones were flat, and the
# Fray one sounded like a child at a typical 414 Hz.
DESIGNS_JSON = os.path.join(os.path.dirname(__file__), '../../docs/skins/2050/voice/designs.json')
# Asking Qwen3 for urgency lifts the voice: one redesign put the Kiln announcer (a man) at 237-379 Hz.
ANNOUNCER_ENERGY = 'urgent and dramatic, punchy, every alert hit hard, like an action-game announcer, while the voice stays low and full'
# Typical speaking pitch (Hz) a part's designed voice and every recorded line must land in. Soldiers shout, which lifts pitch, so
# their bands are generous; announcers must sound like full adult voices. A child sits around 300-450 Hz.
PITCH_BANDS = {'m': (75, 260), 'f': (150, 290)}
ANNOUNCER_BANDS = {'m': (80, 200), 'f': (150, 240)}  # a man's raised, urgent voice sits around 150-200 Hz


def designs(path: str = DESIGNS_JSON) -> dict[str, dict]:
    with open(path) as f:
        return {k: v for k, v in json.load(f).items() if not k.startswith('_')}


def band(cast_key: str) -> tuple[int, int]:
    return (ANNOUNCER_BANDS if cast_key.endswith('_eva') else PITCH_BANDS)[designs()[cast_key]['gender']]


def in_band(path: str, cast_key: str) -> bool:
    """A designed voice's check: the absolute adult band of its part."""
    import expressive
    lo, hi = band(cast_key)
    return lo <= expressive.typical_pitch(path) <= hi


# A recorded line is judged against its own part's designed voice instead: shouting lifts a voice several semitones, which the fixed
# bands mistook for a different voice on 60-odd good takes in the first bulk run. A line may sit 5 semitones below or 8 above the
# part's typical pitch, and never in a child's range for an adult part.
LINE_BELOW_ST, LINE_ABOVE_ST = 5, 8
CHILD_HZ = 400


def line_in_band(path: str, cast_key: str) -> bool:
    import expressive
    ref = expressive.typical_pitch(os.path.join(DESIGNED_DIR, f'{cast_key}.wav'))
    p = expressive.typical_pitch(path)
    if p != p or ref != ref:  # NaN: unreadable pitch, judge by words alone
        return True
    return ref * 2 ** (-LINE_BELOW_ST / 12) <= p <= min(ref * 2 ** (LINE_ABOVE_ST / 12), CHILD_HZ)


def design_instruction(cast_key: str) -> str:
    d = designs()[cast_key]
    if d.get('instruction'):  # a part that must not sound animated (the Null Directive's machines) gives the whole instruction
        return d['instruction']
    energy = d.get('energy') or FACTION_ENERGY[cast_key.split('_')[0]]
    if energy == 'announcer':
        energy = ANNOUNCER_ENERGY
    return f"{d['description']} Delivery: {energy}, expressive and animated, like a character in an action game."


def pick_candidate(candidates: list[str], cast_key: str) -> str | None:
    """The most expressive designed clip whose typical pitch suits the part, or None when none does."""
    import expressive
    flat = bool(designs()[cast_key].get('flat'))  # a flat part keeps the LEAST expressive candidate
    best, best_score = None, -1e9
    for c in candidates:
        if not in_band(c, cast_key):
            continue
        m = expressive.measure(c) or {}
        score = m.get('pitch_range', 0) + m.get('loud_range', 0) / 2
        score = -score if flat else score
        if score > best_score:
            best, best_score = c, score
    return best


def designed_reference(cast_key: str, candidates: int = 6) -> tuple[str, str]:
    """The part's designed reference clip and its text. Made on first use: several candidates are designed, and the most expressive
    one whose pitch suits the part is kept (the others stay beside it as <key>.cand<n>.wav)."""
    sample = designs()[cast_key]['sample']
    path = os.path.join(DESIGNED_DIR, f'{cast_key}.wav')
    if not os.path.exists(path):
        os.makedirs(DESIGNED_DIR, exist_ok=True)
        made = []
        for n in range(1, candidates + 1):
            c = os.path.join(DESIGNED_DIR, f'{cast_key}.cand{n}.wav')
            if not os.path.exists(c):  # candidates from an earlier run are judged again, not designed again
                _job('qwen-design', {'text': sample, 'instruct': design_instruction(cast_key), 'language': 'english'}, c)
            made.append(c)
        chosen = pick_candidate(made, cast_key)
        if chosen is None:
            raise RuntimeError(f'no designed voice for {cast_key} landed in its pitch band {band(cast_key)}; '
                               'rewrite its description or design more candidates')
        shutil.copyfile(chosen, path)
    return path, sample


def qwen_clone_tts(cast_key: str, text: str, out_wav: str) -> None:
    ref, ref_text = designed_reference(cast_key)
    _job('qwen', {'text': plain(text), 'ref_audio': ref, 'ref_text': ref_text}, out_wav)
