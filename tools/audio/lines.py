"""Originality check for the 2050 skin's dialog: no line may copy or closely paraphrase a Zero Hour line (solar.io, 2026-10-20).

The reference is a TSV of Zero Hour's English unit voices and speech, transcribed from the install by local whisper (archive, file, text).
It is EA-derived, so it lives outside git ($GEN_ASSETS_ROOT/threat-command-audio/zh-reference-lines.tsv).

A new line is too close when, after lower-casing and dropping punctuation and eleven_v3 audio tags:
  - its words match a reference line at a similarity of 0.6 or more (unit lines are 2-5 words, so one swapped word must still count), or
  - it shares a run of four or more consecutive words with one.
"""
from __future__ import annotations

import difflib
import re

SIMILAR = 0.6
SHARED_RUN = 4


def words(text: str) -> list[str]:
    text = re.sub(r'\[[^\]]*\]', ' ', text.lower())
    return re.findall(r"[a-z0-9']+", text)


def load_reference(path: str) -> list[str]:
    out = []
    with open(path, encoding='utf-8') as f:
        rows = f.read().splitlines()
    for row in rows:
        parts = row.split('\t')
        if len(parts) == 3 and parts[2].strip() and not parts[2].strip().startswith('['):  # whisper writes [MUSIC], [BLANK_AUDIO] for non-speech
            out.append(parts[2].strip())
    return out


def _runs(w: list[str], n: int) -> set[tuple[str, ...]]:
    return {tuple(w[i:i + n]) for i in range(len(w) - n + 1)}


class Checker:
    def __init__(self, reference: list[str]):
        self.ref = [(r, words(r)) for r in reference]
        self.ref = [(r, w) for r, w in self.ref if w]
        self.runs: dict[tuple[str, ...], str] = {}
        for r, w in self.ref:
            for run in _runs(w, SHARED_RUN):
                self.runs.setdefault(run, r)

    def clash(self, line: str) -> tuple[str, str] | None:
        """(reason, the Zero Hour line) when `line` is too close to one, else None."""
        w = words(line)
        for run in _runs(w, SHARED_RUN):
            if run in self.runs:
                return f'shares "{" ".join(run)}"', self.runs[run]
        best, best_ref = 0.0, ''
        for r, rw in self.ref:
            s = difflib.SequenceMatcher(None, w, rw).ratio()
            if s > best:
                best, best_ref = s, r
        if best >= SIMILAR:
            return f'similarity {best:.2f}', best_ref
        return None
