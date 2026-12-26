"""One Nano Banana 2.1 Advanced render on Wiro to a file, for one-off art.
usage: nb_one.py <out.webp> <ref url or -> <prompt> [system]

It runs through render_ability_icons.run_model: a task still running when run_model returns is polled with get_task and never started again. This script
used to call run_model again after its 45 s default wait, and every call is a new task Wiro bills (2026-11-15: nine paid renders were left unread)."""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from render_ability_icons import run_model   # noqa: E402

if __name__ == '__main__':
    out, ref, prompt = sys.argv[1], sys.argv[2], sys.argv[3]
    system = sys.argv[4] if len(sys.argv) > 4 else ''
    params = {'prompt': prompt, 'resolution': '2K', 'aspectRatio': '1:1', 'outputFormat': 'webp', 'thinkingLevel': 'high'}
    if system: params['systemInstructions'] = system
    if ref != '-': params['inputImage'] = [ref]
    try:
        url, _ = run_model('google/nano-banana-2-1-advanced', params, out, os.path.basename(out))
    except RuntimeError as e:
        print('FAIL', e); sys.exit(1)
    print(url)
