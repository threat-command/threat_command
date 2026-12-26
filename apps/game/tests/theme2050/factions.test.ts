// The four 2050 factions as the theme shows them: the picker's keys, the look a side or faction id takes, the labels, and the emblem, theme colour and front door entry each one needs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FACTION_KEYS, FACTION_LABEL, SIGNATURE, descKey, factionLookOf } from '../../src/ui/theme2050/factions';
import { EMBLEMS } from '../../src/ui/theme2050/glyphs';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const text = (p: string): string => readFileSync(join(ROOT, p), 'utf8');

describe('the 2050 faction picker', () => {
  it('offers Argent, Kiln, Fray and Null Directive in that order, each with a label, a description in the ruleset, a signature render and an emblem', () => {
    expect([...FACTION_KEYS]).toEqual(['argent', 'kiln', 'fray', 'null-directive']);
    expect(FACTION_LABEL['null-directive']).toBe('Null Directive');
    for (const k of FACTION_KEYS) expect(text('content/packs/u2050-rules/ui/strings/en.json'), k).toContain(`"key": "${descKey(k)}"`);
    expect(SIGNATURE['null-directive']).toBe('null-directive/stalker');
    for (const k of FACTION_KEYS) expect(EMBLEMS[k].fill.length, k).toBeGreaterThan(10);
  });

  it('reads a side key, a faction id and random to the look; a general\'s faction id and nonsense are not one', () => {
    expect(factionLookOf('null-directive')).toBe('null-directive');
    expect(factionLookOf('u2050.FactionNullDirective')).toBe('null-directive');
    expect(factionLookOf('u2050.FactionFray')).toBe('fray');
    expect(factionLookOf('RANDOM')).toBe('random');
    expect(factionLookOf('u2050.FactionOverwatch')).toBeNull();
    expect(factionLookOf(null)).toBeNull();
  });

  it('has a theme colour and band for each faction, and its own colour and entry on the front door strip', () => {
    const css = text('apps/game/src/ui/theme2050/theme.css');
    for (const k of FACTION_KEYS) expect(css, k).toContain(`[data-faction="${k}"] { --faction: var(--fa-${k}); --band: var(--fa-${k}-band); }`);
    expect(text('apps/game/src/frontDoor/frontDoor.css')).toContain('.fd-fac-null-directive { --fac: #e2463c; }');
    expect(text('apps/game/src/frontDoor/frontDoor.ts')).toContain("faction('null-directive', 'Null Directive', 'machine civilisation')");
  });
});
