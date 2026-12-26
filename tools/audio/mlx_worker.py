"""A long-lived mlx-audio worker for local voice models (Kokoro, Qwen3-TTS), so a model loads once per run, not once per line.

Run with a Python that has mlx-audio (the Chatterbox service's venv on the dev machine has 0.5.6):
    <venv python> tools/audio/mlx_worker.py <model repo>
then write one JSON job per line on stdin: {"text", "out", ...}; every other key goes to model.generate() (voice, lang_code,
ref_audio, ref_text, instruct, exaggeration, cfg_weight ...).
It answers one JSON line per job: {"ok": true, "seconds": ...} or {"ok": false, "error": ...}. The WAV is mono at the model's rate.
"""
from __future__ import annotations

import json
import os
import sys



def generate_kwargs(job: dict) -> dict:
    """Everything in a job except the text and output path goes to model.generate()."""
    return {k: v for k, v in job.items() if k not in ('text', 'out')}


def main() -> None:
    import numpy as np  # here, not at the top, so generate_kwargs can be tested without mlx-audio installed
    import soundfile as sf
    from mlx_audio.tts.utils import load_model

    # Replies own stdout; anything the libraries print ("Creating new KokoroPipeline…") goes to stderr at the fd level.
    proto = os.fdopen(os.dup(1), 'w', buffering=1)
    os.dup2(2, 1)

    def reply(obj: dict) -> None:
        proto.write(json.dumps(obj) + '\n')
        proto.flush()

    model = load_model(sys.argv[1])
    reply({'ready': True, 'sample_rate': model.sample_rate})
    for line in sys.stdin:
        job = json.loads(line)
        try:
            kwargs = generate_kwargs(job)
            chunks = [np.asarray(r.audio) for r in model.generate(text=job['text'], **kwargs)]
            audio = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)
            sf.write(job['out'], audio, model.sample_rate, subtype='PCM_16')
            reply({'ok': True, 'seconds': round(len(audio) / model.sample_rate, 3)})
        except Exception as e:  # report and keep serving; one bad line must not end the run
            reply({'ok': False, 'error': f'{type(e).__name__}: {e}'})


if __name__ == '__main__':
    main()
