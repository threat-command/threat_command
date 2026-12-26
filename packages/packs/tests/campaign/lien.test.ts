// Mission 4.3 "Lien" (content/campaign/act4/lien.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act4/lien.json', import.meta.url), 'utf8')) as MissionDoc;

describe('lien (mission 4.3)', () => {
  it('leaves the camera alone in the opening: the person has control from the first second', () => {
    const timed = (doc().triggers ?? []).filter((t) => t.when.some((c) => c.type === 'time'));
    expect(timed.map((t) => t.id)).toEqual(['open', 'intro', 'varga']);
    expect(timed.flatMap((t) => t.do).filter((a) => a.type === 'camera')).toEqual([]);
  });

  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(1766260579);
    expect(compileMission(d, 'normal').hash).toBe(3082360718);
    expect(compileMission(d, 'hard').hash).toBe(2161534756);
  });

  it('is Act 4, on Ironvale, with the Null Directive (Grid) at start 2 and Argent and Kiln allied at starts 4 and 6', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'lien', number: '4.3', act: 4, map: { core: 'ironvale' } });
    expect(d.players.find((p) => p.slot === 1)).toMatchObject({ kind: 'human', faction: 'null-directive', general: 'grid', start: 2, team: 1 });
    expect(d.players.find((p) => p.slot === 2)).toMatchObject({ kind: 'ai', faction: 'argent', start: 4, team: 2 });
    expect(d.players.find((p) => p.slot === 3)).toMatchObject({ kind: 'ai', faction: 'kiln', start: 6, team: 2 });
  });

  it('gives the player two Reactors at the start, so the starting army does not open the mission browned out', () => {
    expect((doc().objects ?? []).filter((o) => o.owner === 1).map((o) => o.template)).toEqual(['u2050.Reactor', 'u2050.Reactor']);
  });

  it('has the two lien points, each a shown ring at a crossing, and the win is one of the two AIs defeated', () => {
    const d = doc();
    const rings = (d.areas ?? []).filter((a) => a.shown === true).map((a) => a.id).sort();
    expect(rings).toEqual(['lienA', 'lienK']);
    const win = (d.triggers ?? []).find((t) => t.id === 'won');
    expect(win?.when).toEqual([{ type: 'any', of: [{ type: 'playerDefeated', player: 2 }, { type: 'playerDefeated', player: 3 }] }]);
    expect(win?.do).toContainEqual({ type: 'end', result: 'win' });
  });
});
