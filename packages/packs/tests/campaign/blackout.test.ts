// Mission 4.4 "Blackout" (content/campaign/act4/blackout.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act4/blackout.json', import.meta.url), 'utf8')) as MissionDoc;

describe('blackout (mission 4.4)', () => {
  it('leaves the camera alone in the opening: the person has control from the first second', () => {
    const timed = (doc().triggers ?? []).filter((t) => t.when.some((c) => c.type === 'time'));
    expect(timed.length).toBeGreaterThan(3);
    expect(timed.flatMap((t) => t.do).filter((a) => a.type === 'camera')).toEqual([]);
  });

  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(2954578640);
    expect(compileMission(d, 'normal').hash).toBe(1125150539);
    expect(compileMission(d, 'hard').hash).toBe(1902783237);
  });

  it('adds two Rail Batteries to the ring on Normal only', () => {
    const d = doc();
    expect(d.objects?.filter((o) => o.team === 'ringNormal').map((o) => [o.template, o.later])).toEqual([['u2050.RailBattery', true], ['u2050.RailBattery', true]]);
    const placing = (d.triggers ?? []).filter((t) => t.do.some((a) => a.type === 'placeObjects' && a.team === 'ringNormal'));
    expect(placing.map((t) => t.difficulty)).toEqual([['normal']]);
  });

  it('is Act 4, on Brightmesa, with the Null Directive at start 3 and Argent at start 6, and a script player for slot 3', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'blackout', number: '4.4', act: 4, map: { core: 'brightmesa' }, after: ['boot'] });
    expect(d.players.find((p) => p.slot === 1)).toMatchObject({ kind: 'human', faction: 'null-directive', general: 'colossus', start: 3, team: 1 });
    expect(d.players.find((p) => p.slot === 2)).toMatchObject({ kind: 'ai', faction: 'argent', general: 'hardlight', start: 6, team: 2 });
    expect(d.players.find((p) => p.slot === 3)).toMatchObject({ kind: 'script', faction: 'argent', team: 2, colorOf: 2 });
  });

  it('has the Blackout mast placed and charged from the start, and the failover fires only on the Hub falling, which completes its objective', () => {
    const d = doc();
    expect(d.objects?.find((o) => o.template === 'u2050.Blackout')).toMatchObject({ team: 'mast', owner: 1 });
    const failover = (d.triggers ?? []).filter((t) => t.do.some((a) => a.type === 'setFlag' && a.name === 'failover'));
    expect(failover.map((t) => t.when[0])).toEqual([
      { type: 'not', of: { type: 'owns', player: 2, template: 'u2050.CommandHub', count: 1 } },
    ]);
    // a Blackout browns slot 3 out too, so a brown-out must not call the failover
    expect((d.triggers ?? []).filter((t) => t.when.some((c) => c.type === 'brownout'))).toEqual([]);
    expect((d.triggers ?? []).find((t) => t.id === 'failover')?.do).toContainEqual({ type: 'objective', id: 'hub', state: 'complete' });
    const win = (d.triggers ?? []).find((t) => t.id === 'won');
    expect(win?.when).toEqual([
      { type: 'not', of: { type: 'owns', player: 2, template: 'u2050.CommandHub', count: 1 } },
      { type: 'teamDestroyed', team: 'failover' },
    ]);
    expect(win?.do).toContainEqual({ type: 'end', result: 'win' });
  });
});
