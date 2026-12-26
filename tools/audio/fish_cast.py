"""Design the 2050 skin's Fish Audio voices: one original voice per cast key, from a written description, saved as a private voice model.

    infisical run --env=dev --projectId <id> -- python3 tools/audio/fish_cast.py <work dir> [cast keys ...]

For each key it asks Voice Design for two candidates reading the key's sample text, keeps both clips in <work dir>/<key>_<n>.wav so a
different candidate can be chosen later, saves candidate `pick` (default 0) as a private model, and records the model id in
fish_voices.json next to this file. A key already in fish_voices.json is skipped.
"""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import fish  # noqa: E402

HERE = os.path.dirname(__file__)
VOICES_JSON = os.path.join(HERE, 'fish_voices.json')

# key: (description, sample text read by the candidates). Sample texts are original lines in the faction's idiom.
DESIGNS: dict[str, tuple[str, str]] = {
    'argent_soldier': (
        'A calm, clipped male soldier in his thirties speaking over a military radio. Low, steady and precise, professional, '
        'never shouts. Neutral American accent.',
        'Copy that, Command. Frame is warm and the grid is clear. I am rerouting to the marked position, eyes up, '
        'and I will paint the target the moment it shows itself.'),
    'argent_eva': (
        'A cool, neutral female AI announcer for a high-tech military network. Smooth, precise and measured, mid-range pitch, '
        'a slight synthetic polish, calm even when delivering bad news.',
        'Alert. Hostile fire on the home grid. Power reserves are holding. A new structure is online and the upgrade has '
        'been deployed to every asset on the network.'),
    'kiln_a': (
        'A gruff, forceful male conscript in his twenties with a hard, barked delivery. Disciplined, loud and proud, '
        'a slight Eastern European accent.',
        'Second line, present! Shoulder to shoulder, we march together. Hold the line and pour it on, comrades, '
        'the furnace does not wait for anyone!'),
    'kiln_b': (
        'A husky, gravelly male soldier in his forties. Deep, rough and disciplined, used to shouting over machinery, '
        'a slight Eastern European accent.',
        'Squad assembled and ready. Keep the line tight and the column moving. Many guns, one target. '
        'We answer as one, and we do not break.'),
    'kiln_eva': (
        'A stern, formal male state announcer in his fifties reading official bulletins. Deep, authoritative, slow and severe, '
        'a slight Eastern European accent.',
        'Attention. Enemy forces are striking our compound. Repel them. The works are finished and production may begin. '
        'The power quota is unmet; raise more furnaces.'),
    'fray_soldier': (
        'A casual, streetwise male fighter in his late twenties. Relaxed, quick and a little cocky, informal, '
        'a mixed urban accent.',
        "Talk to me, I'm listening. I'm taking the back alleys, keeping my head down. When we get there, "
        "we make some noise and we are gone before they know what hit them."),
    'fray_eva': (
        'An energetic, urgent young female radio operator for a rebel network. Fast, informal and slightly breathless, '
        'warm but tense, as if broadcasting from a hidden basement.',
        "Heads up, they found the hideout! Somebody move! Okay, okay, another shack is up, don't ask how. "
        "Lights are flickering, we're running out of juice."),
}


def main() -> None:
    work = sys.argv[1]
    keys = sys.argv[2:] or list(DESIGNS)
    os.makedirs(work, exist_ok=True)
    voices = json.load(open(VOICES_JSON)) if os.path.exists(VOICES_JSON) else {}
    for key in keys:
        if key in voices:
            print('have', key)
            continue
        instruction, text = DESIGNS[key]
        clips = fish.design(instruction, text, n=2)
        for i, wav in enumerate(clips):
            with open(os.path.join(work, f'{key}_{i}.wav'), 'wb') as f:
                f.write(wav)
        pick = 0
        model = fish.create_model(f'Threat Command 2050 - {key}', clips[pick], text, description=instruction)
        voices[key] = {'id': model, 'pick': pick, 'instruction': instruction, 'text': text}
        with open(VOICES_JSON, 'w') as f:
            json.dump(voices, f, indent=1)
        print('designed', key, model, flush=True)


if __name__ == '__main__':
    main()
