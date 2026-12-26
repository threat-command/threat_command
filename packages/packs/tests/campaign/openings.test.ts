// No campaign mission moves the camera on the clock in the opening: the person has control from the first second.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MissionDoc } from '../../src/mission';

const ROOT = new URL('../../../../content/campaign/', import.meta.url);
const read = (path: string): MissionDoc => JSON.parse(readFileSync(new URL(path, ROOT), 'utf8')) as MissionDoc;
const act = (n: number): string[] => readdirSync(new URL(`act${n}/`, ROOT)).filter((f) => f.endsWith('.json')).map((f) => `act${n}/${f}`);
const MISSIONS = [1, 2, 3, 4, 5].flatMap(act);

/** The camera moves a trigger makes by the clock alone inside the first two minutes. */
const openingPans = (doc: MissionDoc): string[] => doc.triggers
  .filter((t) => t.when.some((c) => c.type === 'time' && c.atLeast < 120))
  .flatMap((t) => t.do.flatMap((a) => (a.type === 'camera' ? [`${t.id} -> ${a.to}`] : [])));

describe('mission openings', () => {
  it('covers every campaign mission', () => {
    expect(MISSIONS).toHaveLength(21);
  });

  it.each(MISSIONS)('%s leaves the camera alone', (path) => {
    expect(openingPans(read(path))).toEqual([]);
  });

  const card = (mission: string, key: string): string =>
    readFileSync(new URL(`words/${mission}.md`, ROOT), 'utf8').split(/^## /m).find((c) => c.startsWith(`${key}\n`)) ?? '';

  it('3.4 says that heat from sustained fire kills your own units, in the briefing and the objective', () => {
    expect(card('firebreak', 'firebreak.brief')).toContain('overheats and burns itself');
    expect(card('firebreak', 'firebreak.objective.burn')).toContain('can destroy itself');
  });

  it('3.3 says which Rank 2 card works with no base', () => {
    expect(card('the-line', 'the-line.brief')).toContain('Smoke Line works in the field');
  });

  it('5 Fingers opens on the Jacks and Redcut calls its Solar Towers crusher heads', () => {
    expect(read('act2/five-fingers.json').startView).toBe('jackStart');
    expect(read('act3/redcut.json').names).toEqual({ 'u2050.obj.SolarTower': 'Crusher Head' });
  });
});
