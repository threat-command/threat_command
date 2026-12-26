"""ElevenLabs calls for the 2050 skin's "AI" and "Voice" sounds (docs/skins/2050/audio.md).

The key comes from ELEVENLABS_API_KEY; run under `infisical run --env=dev --projectId <id> -- python3 ...`. Each call writes the returned MP3 and
converts it to 48 kHz mono WAV with ffmpeg, so every route hands the same format to post-processing.
"""
from __future__ import annotations

import json
import os
import subprocess
import urllib.request

API = 'https://api.elevenlabs.io/v1'


def _post(path: str, body: dict, out_mp3: str, timeout: float = 120) -> None:
    key = os.environ['ELEVENLABS_API_KEY']
    req = urllib.request.Request(
        f'{API}{path}', data=json.dumps(body).encode(), method='POST',
        headers={'xi-api-key': key, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg'},
    )
    with urllib.request.urlopen(req, timeout=timeout) as r, open(out_mp3, 'wb') as f:
        f.write(r.read())


def to_wav(src: str, dst: str) -> None:
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-ac', '1', '-ar', '48000', '-sample_fmt', 's16', dst], check=True)


def sfx(prompt: str, seconds: float, out_wav: str, influence: float = 0.6) -> None:
    """Text to sound effect. A set duration costs per second; leaving it to the model costs a flat 100 credits."""
    mp3 = out_wav[:-4] + '.mp3'
    _post('/sound-generation?output_format=mp3_44100_128', {'text': prompt, 'duration_seconds': seconds, 'prompt_influence': influence}, mp3)
    to_wav(mp3, out_wav)
    os.remove(mp3)


def tts(voice_id: str, text: str, out_wav: str, model: str = 'eleven_v3', stability: float = 0.5) -> None:
    """Text to speech with one of the account's voices. eleven_v3 reads audio tags such as [shouting] or [whispers]."""
    mp3 = out_wav[:-4] + '.mp3'
    _post(f'/text-to-speech/{voice_id}?output_format=mp3_44100_128',
          {'text': text, 'model_id': model, 'voice_settings': {'stability': stability, 'similarity_boost': 0.75}}, mp3)
    to_wav(mp3, out_wav)
    os.remove(mp3)
