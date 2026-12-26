"""Fish Audio calls for the 2050 skin's voices: design an original voice from a text description, save it as a private voice model, and
speak lines with it. Designed voices belong to no real person and no other user, which the shipped game needs (the public library is
mostly clones of real people and other games' characters).

The key comes from FISH_AUDIO_API_KEY; run under `infisical run --env=dev --projectId <id> -- python3 ...`.
Docs: https://docs.fish.audio/features/voice-design, .../developer-guide/core-features/creating-models, .../openapi-v1/text-to-speech
"""
from __future__ import annotations

import base64
import json
import os
import subprocess
import urllib.request
import uuid

API = 'https://api.fish.audio'
TTS_MODEL = 's2.1-pro'  # the docs' production model; an unknown model header silently degrades output (Buzz plan, 2026-10-02)


def _key() -> str:
    return os.environ['FISH_AUDIO_API_KEY']


def _request(req: urllib.request.Request, timeout: float) -> bytes:
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def design(instruction: str, reference_text: str, n: int = 2, seed: int | None = None) -> list[bytes]:
    """Candidate voices for a description, each reading `reference_text`, as WAV bytes. Billed once per request."""
    body = {'instruction': instruction, 'reference_text': reference_text, 'language': 'en', 'n': n}
    if seed is not None:
        body['seed'] = seed
    req = urllib.request.Request(f'{API}/v1/voice-design', data=json.dumps(body).encode(), method='POST', headers={
        'Authorization': f'Bearer {_key()}', 'Content-Type': 'application/json', 'model': 'voice-design-1'})
    out = json.loads(_request(req, 180))
    return [base64.b64decode(c['audio_base64']) for c in out['candidates']]


def create_model(title: str, wav: bytes, text: str, description: str = '') -> str:
    """Save a clip as a private voice model; returns its id (the TTS `reference_id`)."""
    boundary = uuid.uuid4().hex
    parts: list[bytes] = []
    for name, value in (('type', 'tts'), ('title', title), ('description', description), ('visibility', 'private'),
                        ('train_mode', 'fast'), ('texts', text), ('enhance_audio_quality', 'false')):
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="voices"; filename="voice.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode()
                 + wav + b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())
    req = urllib.request.Request(f'{API}/model', data=b''.join(parts), method='POST', headers={
        'Authorization': f'Bearer {_key()}', 'Content-Type': f'multipart/form-data; boundary={boundary}'})
    return json.loads(_request(req, 180))['_id']


def tts(reference_id: str, text: str, out_wav: str) -> None:
    """Speak `text` with a saved voice. S2 models read free-form [bracket] cues such as [shouting], like eleven_v3."""
    body = {'text': text, 'reference_id': reference_id, 'format': 'wav', 'sample_rate': 44100, 'normalize': True, 'latency': 'normal'}
    req = urllib.request.Request(f'{API}/v1/tts', data=json.dumps(body).encode(), method='POST', headers={
        'Authorization': f'Bearer {_key()}', 'Content-Type': 'application/json', 'model': TTS_MODEL})
    raw = out_wav[:-4] + '.fish.wav'
    with open(raw, 'wb') as f:
        f.write(_request(req, 120))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', raw, '-ac', '1', '-ar', '48000', '-sample_fmt', 's16', out_wav], check=True)
    os.remove(raw)
