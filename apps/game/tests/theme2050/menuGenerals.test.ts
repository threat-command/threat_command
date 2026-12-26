// The main menu's faction spotlight names the faction's generals, from the shipped rules.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generalsLine } from '../../src/ui/theme2050/factions';

const RULES = join(import.meta.dirname, '../../../../content/packs/u2050-rules/rules/factions.json');
const generals = (JSON.parse(readFileSync(RULES, 'utf8')) as { entries: { id: string; generals: { label: string }[] }[] }).entries
  .flatMap((f) => f.generals.map((g) => ({ faction: f.id, label: g.label })));

describe('the menu spotlight', () => {
  it('names each faction\u2019s generals', () => {
    expect(generalsLine(generals, 'fray')).toBe('Generals: Wreckers, Ghost Cell, Sky Rats');
    for (const k of ['argent', 'kiln', 'null-directive'] as const) expect(generalsLine(generals, k)).toMatch(/^Generals: \S/);
    expect(generalsLine([], 'fray')).toBe('');
  });
});
