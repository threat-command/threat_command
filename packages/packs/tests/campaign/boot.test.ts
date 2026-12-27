// Mission 4.1 "Boot" (content/campaign/act4/boot.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act4/boot.json', import.meta.url), 'utf8')) as MissionDoc;

describe('boot (mission 4.1)', () => {
  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(3496566755);
    expect(compileMission(d, 'normal').hash).toBe(3411816089);
    expect(compileMission(d, 'hard').hash).toBe(2181518961);
  });

  it('is Act 4, on Hollowmere, after Deep Bore: a bare start with one Assembler and a placed Reactor, the Writ denied, and no script player', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'boot', number: '4.1', act: 4, map: { core: 'hollowmere' }, setup: { cash: 5000, superweapons: 'none' } });
    expect(d.after).toEqual(['deep-bore']);
    const human = d.players[0];
    expect(human).toMatchObject({ slot: 1, kind: 'human', faction: 'null-directive', base: 'none' });
    expect((human as { deny?: string[] }).deny).toEqual(['u2050.Spindle', 'u2050.Phalanx', 'u2050.Auger', 'u2050.Mandate', 'u2050.Writ', 'u2050.Blackout']);
    expect(d.players.some((p) => p.kind === 'script')).toBe(false);
    expect(d.units).toEqual([{ team: 'boot', owner: 1, at: 'substation', units: [{ template: 'u2050.Assembler', count: 1 }] }]);
    expect(d.objects).toEqual([{ team: 'substation', owner: 1, template: 'u2050.Reactor', at: [1975, 770] }]);
  });

  it('loses on a held brown-out of 90 seconds on Easy, 60 on Normal and 45 on Hard, each with the shown fault timer', () => {
    const d = doc();
    const fault = (difficulty: string) => d.triggers.find((t) => t.difficulty?.includes(difficulty as never) && t.when.some((c) => c.type === 'brownout'));
    expect(fault('easy')?.when).toEqual([{ type: 'brownout', player: 1, forSeconds: 90, timer: 'fault' }]);
    expect(fault('normal')?.when).toEqual([{ type: 'brownout', player: 1, forSeconds: 60, timer: 'fault' }]);
    expect(fault('hard')?.when).toEqual([{ type: 'brownout', player: 1, forSeconds: 45, timer: 'fault' }]);
    for (const id of ['faultEasy', 'faultNormal', 'faultHard']) expect(d.triggers.find((t) => t.id === id)?.do).toContainEqual({ type: 'end', result: 'lose' });
    expect(d.timers).toContainEqual({ id: 'fault', shown: true });
  });

  it('lands the load of Writs when the base stands, or at 9:00 on Easy, 8:00 on Normal and 6:00 on Hard, and carries it for 5:00 on Easy and 6:00 on Normal and Hard', () => {
    const d = doc();
    const byId = (id: string) => d.triggers.find((t) => t.id === id);
    expect(byId('booted')?.when).toEqual([
      { type: 'owns', player: 1, template: 'u2050.Core', count: 1 },
      { type: 'owns', player: 1, template: 'u2050.Fabricator', count: 1 },
      { type: 'owns', player: 1, template: 'u2050.Reactor', count: 4 },
    ]);
    expect(byId('loadEasy')?.when[0]).toEqual({ type: 'time', atLeast: 540 });
    expect(byId('loadNormal')?.when[0]).toEqual({ type: 'time', atLeast: 480 });
    expect(byId('loadHard')?.when[0]).toEqual({ type: 'time', atLeast: 360 });
    expect(byId('load')?.do).toContainEqual({ type: 'spawnTeam', team: 'load', at: 'hamlet' });
    expect(d.teams?.find((t) => t.id === 'load')).toEqual({ id: 'load', owner: 1, units: [{ template: 'u2050.Writ', count: { easy: 3, normal: 5, hard: 6 } }] });
    expect(byId('carryEasy')?.do).toContainEqual({ type: 'startTimer', timer: 'carry', seconds: 300 });
    expect(byId('carryNormal')?.do).toContainEqual({ type: 'startTimer', timer: 'carry', seconds: 360 });
    expect(byId('carryHard')?.do).toContainEqual({ type: 'startTimer', timer: 'carry', seconds: 360 });
  });

  it('wins when the carry timer is done and the boot objective is complete, and loses when slot 1 is defeated', () => {
    const d = doc();
    const won = d.triggers.find((t) => t.do.some((a) => a.type === 'end' && a.result === 'win'));
    expect(won?.when).toEqual([{ type: 'timerDone', timer: 'carry' }, { type: 'objective', id: 'boot', is: 'complete' }]);
    expect(d.triggers.find((t) => t.id === 'lost')?.when).toEqual([{ type: 'playerDefeated', player: 1 }]);
  });
});
