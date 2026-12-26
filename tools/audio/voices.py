"""Bulk voice run for the 2050 skin: speak every line of the faction scripts (docs/skins/2050/voice/{argent,kiln,fray}.json) with
its cast and faction treatment.

    python3 tools/audio/voices.py <out dir> --reference <zh-reference-lines.tsv>                      # dry run: what is missing
    python3 tools/audio/voices.py <out dir> --reference <tsv> --design-only --run                     # design every part's voice
    python3 tools/audio/voices.py <out dir> --reference <tsv> --run [--faction kiln] [--limit N]      # record

The default engine is `qwen-clone` (solar.io's pick, 2026-10-20): each part's voice is designed once from docs/skins/2050/voice/designs.json
and Qwen3-TTS clones it for every line, locally and under open licences. Every take is transcribed and must match its script line,
and its typical pitch must sit in the part's band; a take that fails is retaken (--tries) and the best is kept, with what was heard and
the match recorded in manifest.json for review. `--engine eleven` is the older ElevenLabs route and needs a paid plan (docs/licensing.md).

Nothing is spoken unless the scripts pass script.py's checks (counts, cast, repeats, Zero Hour). Finished lines are skipped, so a run
can be stopped and resumed. Writes <out>/<Event>/<Event>_<take>.wav and <out>/manifest.json.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
import cast  # noqa: E402
import lines  # noqa: E402
import post  # noqa: E402
import script  # noqa: E402
import synth  # noqa: E402

SCRIPTS = os.path.join(os.path.dirname(__file__), '../../docs/skins/2050/voice')
DUO_DELAYS_MS = [0, 35, 70]
DUO_GAINS = [1.0, 0.85, 0.75]


def raw_path(out: str, ln: script.Line, i: int, voice_key: str, engine: str) -> str:
    key = hashlib.sha1(f'{engine}|{voice_key}|{ln.text}'.encode()).hexdigest()[:10]
    return os.path.join(out, ln.event, f'{ln.event}_{ln.take}.raw{i}.{voice_key}.{key}.wav')


def final_path(out: str, ln: script.Line) -> str:
    return os.path.join(out, ln.event, f'{ln.event}_{ln.take}.wav')


def credits(ln: script.Line) -> int:
    """ElevenLabs credits for a line: one per character per voice."""
    return len(ln.text) * len(ln.cast)


def speak(out: str, ln: script.Line, engine: str, tries: int) -> list[dict]:
    """Record one line; returns, per voice, what the check heard (local engines)."""
    os.makedirs(os.path.join(out, ln.event), exist_ok=True)
    raws, checks = [], []
    for i, v in enumerate(ln.cast):
        raw = raw_path(out, ln, i, v, engine)
        if not os.path.exists(raw):
            if engine == 'qwen-clone':
                import local
                import verify
                if ln.treatment == 'null_vocoder':  # the vocoded result is what is heard, so it is what must pass, in the pilot's vocabulary
                    import null_pilot
                    s, heard, used = verify.speak_checked(local.qwen_clone_tts, v, ln.text, raw, tries=tries,
                                                          hear=lambda p, t=ln.text: null_pilot.heard_vocoded(p, t),
                                                          accept=lambda p, k=v: local.line_in_band(p, k))
                else:
                    s, heard, used = verify.speak_checked(local.qwen_clone_tts, v, ln.text, raw, tries=tries,
                                                          accept=lambda p, k=v: local.line_in_band(p, k))
                checks.append({'voice': v, 'match': round(s, 3), 'heard': heard, 'takes': used})
            else:
                import eleven
                eleven.tts(cast.VOICES[v], ln.text, raw)
        raws.append(raw)
    base = final_path(out, ln)[:-4]
    dry = raws[0]
    if len(raws) > 1:
        dry = base + '.duo.wav'
        aligned = [r[:-4] + '.aligned.wav' for r in raws]
        post.align(raws, aligned)
        post.mix(aligned, dry, delays_ms=DUO_DELAYS_MS[:len(raws)], gains=DUO_GAINS[:len(raws)])
    if ln.treatment == 'argent_radio':
        wet = base + '.wet.wav'
        post.treat(dry, wet, ln.treatment)
        chirp = base + '.chirp.wav'
        synth.write_wav(chirp, synth.render('swarm_zap', 900 + ln.take), peak_db=-14)
        post.append(wet, chirp, final_path(out, ln))
    elif ln.treatment == 'null_vocoder':
        import null_pilot
        null_pilot.vocoded(dry, final_path(out, ln))
    else:
        post.treat(dry, final_path(out, ln), ln.treatment)
    return checks


def recheck(a, all_lines: list) -> None:
    """Re-score each recorded voice take (words, and pitch against its part's voice). A take that fails is moved aside as .old.wav
    and spoken again with up to --tries takes; the line's mix and treatment are rebuilt. Passing takes are left alone."""
    import local
    import verify
    mpath = os.path.join(a.out, 'manifest.json')
    with open(mpath) as f:
        manifest = {(m['event'], m['take']): m for m in json.load(f)}
    redo, kept = 0, 0
    for i, ln in enumerate(all_lines, 1):
        entry = manifest.get((ln.event, ln.take))
        if entry is None or not os.path.exists(final_path(a.out, ln)):
            continue
        checks, bad = [], False
        for vi, v in enumerate(ln.cast):
            raw = raw_path(a.out, ln, vi, v, a.engine)
            heard = verify.transcribe(raw)
            sc = verify.score(heard, ln.text) - (0 if local.line_in_band(raw, v) else 1.0)
            if sc < verify.MATCH and a.run:
                os.replace(raw, raw[:-4] + '.old.wav')
                bad = True
            checks.append({'voice': v, 'match': round(sc, 3), 'heard': heard, 'takes': 0})
        if bad:
            os.replace(final_path(a.out, ln), final_path(a.out, ln)[:-4] + '.old.wav')
            fresh = {c['voice']: c for c in speak(a.out, ln, a.engine, a.tries)}
            checks = [fresh.get(c['voice'], c) for c in checks]
            redo += 1
        else:
            kept += 1
        entry['checks'] = checks
        if i % 25 == 0 or bad:
            with open(mpath, 'w') as f:
                json.dump(list(manifest.values()), f, indent=1)
            weak = [c for c in checks if c['match'] < verify.MATCH]
            print(f'[{i}/{len(all_lines)}] {ln.event} {ln.take}' + (' retaken' if bad else '') + (f'  CHECK {weak}' if weak else ''), flush=True)
    with open(mpath, 'w') as f:
        json.dump(list(manifest.values()), f, indent=1)
    print(f'recheck: {kept} kept, {redo} retaken', flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--reference', required=True)
    ap.add_argument('--engine', default='qwen-clone', choices=['qwen-clone', 'eleven'])
    ap.add_argument('--faction', default='')
    ap.add_argument('--limit', type=int, default=0, help='speak at most N missing lines')
    ap.add_argument('--tries', type=int, default=4, help='most takes per voice before keeping the best')
    ap.add_argument('--design-only', action='store_true', help='design every part voice the lines need, record nothing')
    ap.add_argument('--recheck', action='store_true', help='re-score every recorded take with the current checks; retake only those that fail')
    ap.add_argument('--run', '--spend', dest='run', action='store_true', help='generate; without it this is a dry run')
    a = ap.parse_args()

    paths = [p for p in script.faction_scripts(SCRIPTS) if not a.faction or os.path.basename(p) == f'{a.faction}.json']
    if not paths:
        sys.exit(f'no voice scripts for {a.faction!r}')
    all_lines, problems = script.check(paths, lines.Checker(lines.load_reference(a.reference)))
    if problems:
        print('\n'.join(problems), file=sys.stderr)
        sys.exit(f'{len(problems)} script problems; fix them before speaking anything')

    parts = sorted({v for ln in all_lines for v in ln.cast})
    if a.design_only:
        if a.engine != 'qwen-clone':
            sys.exit('--design-only is for the qwen-clone engine')
        import local
        for i, k in enumerate(parts, 1):
            had = os.path.exists(os.path.join(local.DESIGNED_DIR, f'{k}.wav'))
            if a.run and not had:
                t0 = time.time()
                try:
                    local.designed_reference(k)
                    print(f'[{i}/{len(parts)}] designed {k} in {time.time() - t0:.0f}s', flush=True)
                except Exception as e:  # report and carry on; the part's lines will fail loudly when recorded
                    print(f'[{i}/{len(parts)}] FAILED {k}: {e}', flush=True)
            else:
                print(f'[{i}/{len(parts)}] {k}: {"designed" if had else "to design"}', flush=True)
        return

    if a.recheck:
        recheck(a, all_lines)
        return

    todo = [ln for ln in all_lines if not os.path.exists(final_path(a.out, ln))]
    if a.limit:
        todo = todo[:a.limit]
    print(f'{len(all_lines)} lines, {len(all_lines) - len(todo) if not a.limit else "?"} done, {len(todo)} to speak'
          + (f', about {sum(credits(ln) for ln in todo)} ElevenLabs credits' if a.engine == 'eleven' else ''), flush=True)
    if not a.run:
        return

    os.makedirs(a.out, exist_ok=True)
    mpath = os.path.join(a.out, 'manifest.json')
    manifest = json.load(open(mpath)) if os.path.exists(mpath) else []
    t0 = time.time()
    failed = []
    for i, ln in enumerate(todo, 1):
        try:
            checks = speak(a.out, ln, a.engine, a.tries)
        except Exception as e:  # one bad line must not stop an 800-line run; it is listed at the end and rerun picks it up
            failed.append((ln.event, ln.take, str(e)))
            print(f'[{i}/{len(todo)}] FAILED {ln.event} {ln.take}: {e}', flush=True)
            continue
        manifest = [m for m in manifest if (m['event'], m['take']) != (ln.event, ln.take)]
        manifest.append({'event': ln.event, 'take': ln.take, 'route': 'Voice', 'engine': a.engine, 'voices': list(ln.cast),
                         'text': ln.text, 'treatment': ln.treatment, 'checks': checks})
        with open(mpath, 'w') as f:
            json.dump(manifest, f, indent=1)
        weak = [c for c in checks if c['match'] < 0.95]
        left = (time.time() - t0) / i * (len(todo) - i)
        print(f'[{i}/{len(todo)}] {ln.event} {ln.take}' + (f'  CHECK {weak}' if weak else '') + f'  ~{left / 60:.0f} min left', flush=True)
    print(f'done: {len(todo) - len(failed)} recorded, {len(failed)} failed', flush=True)
    for f in failed:
        print('  FAILED', *f, flush=True)


if __name__ == '__main__':
    main()
