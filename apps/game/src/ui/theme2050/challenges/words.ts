// The words of a challenge card (content/help/u2050/challenges.md). The help loader joins a card's lines with spaces, so the text reads `Brief: ... Setup: ... Goal: ... Bronze: ... Silver: ...
// Gold: ...`; a label starts a part, and the part runs to the next label. Keep a label word followed by a colon out of the sentences themselves. Pure.
export interface ChallengeWords { brief: string; setup: string; goal: string; bronze: string; silver: string; gold: string }

const LABEL = /(?:^|\s)(Brief|Setup|Goal|Bronze|Silver|Gold):\s*/g;

/** Reads a card's text (`HelpBook.card(id).text`); a part that is missing reads as empty. */
export function challengeWords(text: string): ChallengeWords {
  const out: ChallengeWords = { brief: '', setup: '', goal: '', bronze: '', silver: '', gold: '' };
  const marks = [...text.matchAll(LABEL)];
  marks.forEach((m, k) => {
    const end = marks[k + 1]?.index ?? text.length;
    out[(m[1] as string).toLowerCase() as keyof ChallengeWords] = text.slice((m.index ?? 0) + m[0].length, end).trim();
  });
  return out;
}
