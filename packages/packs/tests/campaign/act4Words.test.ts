// The Act 4 win texts say only what is true however the mission was won: the player may have razed the Fray base (4.2) or killed the relief column (4.3).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const card = (mission: string, key: string): string => {
  const text = readFileSync(new URL(`../../../../content/campaign/words/${mission}.md`, import.meta.url), 'utf8');
  return text.split(/^## /m).find((c) => c.startsWith(`${key}\n`)) ?? '';
};

describe('Act 4 win texts', () => {
  it('4.2 does not say the Fray base is still standing', () => {
    expect(card('audit', 'audit.debrief.win')).toContain('All four Fray cells are gone');
    expect(card('audit', 'audit.debrief.win')).not.toMatch(/base|Wires/);
  });

  it('4.3 does not say the relief column is still coming', () => {
    expect(card('lien', 'lien.debrief.win')).toContain('One side is defeated');
    expect(card('lien', 'lien.debrief.win')).not.toMatch(/relief|column/);
  });
});
