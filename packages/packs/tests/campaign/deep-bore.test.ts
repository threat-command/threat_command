// Mission 3.5 "Deep Bore" (content/campaign/act3/deep-bore.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act3/deep-bore.json', import.meta.url), 'utf8')) as MissionDoc;

describe('deep-bore (mission 3.5)', () => {
  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(968162387);
    expect(compileMission(d, 'normal').hash).toBe(240346634);
    expect(compileMission(d, 'hard').hash).toBe(2514326721);
  });

  it('is Act 3, on Brightmesa, with a placed Fusion Silo and its four furnaces for slot 1, and three grid cores under one team', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'deep-bore', number: '3.5', act: 3, map: { core: 'brightmesa' } });
    expect(d.after).toEqual(['iron-tide', 'the-line', 'firebreak']);
    const objs = d.objects ?? [];
    expect(objs.filter((o) => o.team === 'silo')).toEqual([{ team: 'silo', owner: 1, template: 'u2050.FusionSilo', at: [1000, 2150] }]);
    expect(objs.filter((o) => o.team === 'power' && o.template === 'u2050.FusionFurnace' && o.owner === 1)).toHaveLength(4);
    const cores = objs.filter((o) => o.team === 'hub');
    expect(cores).toHaveLength(3);
    expect(cores.every((o) => o.owner === 3 && o.template === 'u2050.Core')).toBe(true);
    expect(objs.some((o) => (o as { later?: boolean }).later === true)).toBe(false);
  });

  it('wins when the grid hub is destroyed (any means), and loses when the silo falls while the hub stands or slot 1 is defeated', () => {
    const d = doc();
    const won = d.triggers.find((t) => t.do.some((a) => a.type === 'end' && a.result === 'win'));
    expect(won?.when).toEqual([{ type: 'teamDestroyed', team: 'hub' }]);
    const siloLost = d.triggers.find((t) => t.id === 'siloLost');
    expect(siloLost?.when).toEqual([{ type: 'teamDestroyed', team: 'silo' }, { type: 'not', of: { type: 'teamDestroyed', team: 'hub' } }]);
  });

  it('holds enemy power hacks off the first shot, never moves the camera, and calls the hub breached only when a core has fallen', () => {
    const d = doc();
    expect(d.setup.powerHackHold).toEqual({ from: 285, to: 345 });
    expect(d.triggers.flatMap((t) => t.do).filter((a) => a.type === 'camera')).toEqual([]);
    const line = (id: string) => d.triggers.find((t) => t.id === id)!.do.find((a) => a.type === 'say');
    expect([line('twist'), line('twistLate'), line('twistLateHard')]).toEqual([{ type: 'say', line: 'warn' }, { type: 'say', line: 'warnLate' }, { type: 'say', line: 'warnLate' }]);
  });

  it('fires the fallback strike teams at 9:00 on Easy and Normal, or 4:00 on Hard, if no hub core has fallen first', () => {
    const d = doc();
    const byId = (id: string) => d.triggers.find((t) => t.id === id);
    expect(byId('twist')?.when).toContainEqual({ type: 'not', of: { type: 'owns', player: 3, team: 'hub', count: 3 } });
    expect(byId('twistLate')?.when[0]).toEqual({ type: 'time', atLeast: 540 });
    expect(byId('twistLate')?.difficulty).toEqual(['easy', 'normal']);
    expect(byId('twistLateHard')?.when[0]).toEqual({ type: 'time', atLeast: 240 });
    expect(byId('twistLateHard')?.difficulty).toEqual(['hard']);
    expect(byId('strikeAGoes')?.do).toContainEqual({ type: 'spawnTeam', team: 'strikeA', at: 'canyonSW' });
    expect(byId('strikeBGoes')?.do).toContainEqual({ type: 'spawnTeam', team: 'strikeB', at: 'canyonNE' });
  });
});
