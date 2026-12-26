"""Check that a spoken take says its line, and retake it until it does.

Local Chatterbox sometimes slurs a short line ("Alert." came out as "A late", "Rerouting" as "Reroding") while a retake of the same text is
fine. So every take is transcribed with local whisper (whisper-cli, the large-v3-turbo model Buzz uses) and compared with the script; a take
whose words match less than MATCH is spoken again, up to `tries` times, and the best one is kept.
"""
from __future__ import annotations

import difflib
import os
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, os.path.dirname(__file__))
import lines  # noqa: E402

MODEL = os.environ.get('WHISPER_MODEL', os.path.expanduser('~/.buzz/models/whisper/ggml-large-v3-turbo.bin'))
# British spellings in the scripts against whisper's American ones, and a few homophones it cannot tell apart.
SPELLING = {'armour': 'armor', 'armoured': 'armored', 'defence': 'defense', 'smoulder': 'smolder', 'fuelled': 'fueled',
            'grey': 'gray', 'colour': 'color', 'block': 'bloc', 'blocs': 'blocs', 'centre': 'center', 'metre': 'meter'}
MATCH = 0.95  # one stray or missing word in a short line falls below this (0.92 let a leading "Ant." through)


# The 2050 skin's own words, given to whisper as a prompt so it writes "Warferry", "Mire" and "Bloc" rather than "Warfairy", "Meyer"
# and "block" (the first bulk run flagged dozens of good takes that way).
VOCABULARY = ('Argent, Kiln, Fray, the Bloc, Warden, Lancer, Wraith, Needle, Sweeper, Conductor, Mason, Sabre, Longbow, Dart, Mender, '
              'Vigil, Kite, Lumen, Hush, Ferry, Shrike, Mantis, Comet, Shade, Glare, Nova, Warferry, Kestrel, Levy, Breaker, Splicer, '
              'Vesper, Rigger, Hauler, Ram, Anvil, Hive, Hark, Thresher, Brand, Ember, Pyre, Static, Flint, Bison, Bastion, Rotor, '
              'Bulwark, Lookout, Tinker, Partisan, Barb, Tick, Rabble, Jack, Nomad, Glitch, Rattler, Bandit, Snoop, Hail, Mire, '
              'Skitter, Magpie, Trojan, Sling, Razor, Ark, exoframe, coilgun, wrecks.')


def transcribe(wav: str, prompt: str = VOCABULARY) -> str:
    with tempfile.TemporaryDirectory() as d:
        mono = os.path.join(d, 'a.wav')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-ar', '16000', '-ac', '1', mono], check=True)
        subprocess.run(['whisper-cli', '-m', MODEL, '-nt', '-np', '-l', 'en', '-otxt', '--prompt', prompt, '-f', mono],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with open(mono + '.txt') as f:
            return ' '.join(f.read().split())


def score(heard: str, expected: str) -> float:
    """Word-level similarity of what was heard to the script, ignoring case, punctuation, apostrophes and [cues]
    (whisper writes "Frame's warm" as "Frames warm")."""
    def norm(t: str) -> list[str]:
        return [SPELLING.get(w, w) for w in (w.replace("'", '') for w in lines.words(t))]
    return difflib.SequenceMatcher(None, norm(heard), norm(expected)).ratio()


def speak_checked(speak, voice: str, text: str, out_wav: str, tries: int = 4, hear=None, accept=None) -> tuple[float, str, int]:
    """Call speak(voice, text, path) until the take matches the script; keep the best take at out_wav.
    `accept(path)`, when given, is a further check (a pitch band): a take that fails it counts one point lower, so it is kept only
    when no take passes. Returns (score, what was heard, takes used)."""
    hear = hear or transcribe  # looked up per call, so a test (or a different recogniser) can stand in for whisper
    best = (-1.0, '', 0)
    attempt = 0
    for attempt in range(1, tries + 1):
        tmp = f'{out_wav[:-4]}.try{attempt}.wav'
        speak(voice, text, tmp)
        heard = hear(tmp)
        s = score(heard, text)
        if accept is not None and not accept(tmp):
            s -= 1.0
        if s > best[0]:
            best = (s, heard, attempt)
            shutil.copyfile(tmp, out_wav)
        os.remove(tmp)
        if s >= MATCH:
            break
    return best[0], best[1], attempt
