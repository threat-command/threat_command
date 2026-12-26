// Mission 4.2 "Audit" (content/campaign/act4/audit.json): its compiled hash on each difficulty, pinned, and the shape the headless test and the probe rely on.
// The map, spacing and words checks run in `npm run mission -- validate` and `npm run content -- check`, which read the core map and the words this file cannot.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileMission } from '../../src/mission';
import type { MissionDoc } from '../../src/mission';

const doc = (): MissionDoc => JSON.parse(readFileSync(new URL('../../../../content/campaign/act4/audit.json', import.meta.url), 'utf8')) as MissionDoc;
const CELLS = ['A', 'B', 'C', 'D'];
type Placed = { team: string; owner: number; template: string; at: [number, number] };
type Group = { team: string; owner: number; at: string; units: { template: string; count: unknown }[] };

describe('audit (mission 4.2)', () => {
  it('leaves the camera alone in the opening: the person has control from the first second', () => {
    const timed = (doc().triggers ?? []).filter((t) => t.when.some((c) => c.type === 'time'));
    expect(timed.length).toBeGreaterThan(3);
    expect(timed.flatMap((t) => t.do).filter((a) => a.type === 'camera')).toEqual([]);
  });

  it('pins its compiled hash on each difficulty', () => {
    const d = doc();
    expect(compileMission(d, 'easy').hash).toBe(2597025106);
    expect(compileMission(d, 'normal').hash).toBe(3945263731);
    expect(compileMission(d, 'hard').hash).toBe(4176054969);
  });

  it('is Act 4, on Saltreach, as the Null Directive Swarm against the Fray: four leased Reactors of the player, and four cells of stealthed Jacks and Wires held by the Fray script player', () => {
    const d = doc();
    expect(d).toMatchObject({ id: 'audit', number: '4.2', act: 4, map: { core: 'saltreach' }, setup: { cash: 4000, superweapons: 'none' } });
    expect(d.players[0]).toMatchObject({ slot: 1, faction: 'null-directive', general: 'swarm', start: 1 });
    expect(d.players[1]).toMatchObject({ slot: 2, kind: 'ai', faction: 'fray', general: 'ghost-cell', start: 3, team: 2 });
    expect(d.players[2]).toMatchObject({ slot: 3, kind: 'script', faction: 'fray', team: 2 });
    const reactors = ((d.objects ?? []) as Placed[]).filter((o) => o.team === 'lease');
    expect(reactors).toHaveLength(4);
    expect(reactors.every((o) => o.owner === 1 && o.template === 'u2050.Reactor')).toBe(true);
    const groups = d.units as unknown as Group[];
    for (const c of CELLS) {
      const g = groups.find((u) => u.team === `cell${c}`)!;
      expect(g.owner).toBe(3);
      expect(g.units.map((u) => u.template).sort()).toEqual(['u2050.Jack', 'u2050.Wire']);
    }
    const search = groups.find((u) => u.team === 'search')!;
    expect(search.owner).toBe(1);
    expect(search.units.map((u) => u.template)).toEqual(expect.arrayContaining(['u2050.Audit', 'u2050.Mite', 'u2050.Stalker', 'u2050.Ripper']));
  });

  it('keeps every cell in a shown fault ring that scans after ten seconds with a shown timer, marks the cell on the radar, and runs the last cell home once three have fallen', () => {
    const d = doc();
    for (const c of CELLS) {
      expect(d.areas.find((a) => a.id === `fault${c}`)).toMatchObject({ shown: true });
      const scan = d.triggers.find((t) => t.id === `scan${c}`)!;
      expect(scan.when).toEqual([{ type: 'areaHas', area: `fault${c}`, player: 1, count: 1, forSeconds: 10, timer: `scan${c}` }]);
      expect(scan.do).toContainEqual({ type: 'pingStanding', team: `cell${c}` });
      expect(d.timers).toContainEqual({ id: `scan${c}`, shown: true });
      const run = d.triggers.find((t) => t.id === `run${c}`)!;
      expect(run.when[0]).toMatchObject({ type: 'atLeast', count: 3 });
      expect(run.when[1]).toEqual({ type: 'not', of: { type: 'teamDestroyed', team: `cell${c}` } });
      expect(run.do).toContainEqual({ type: 'orderTeam', team: `cell${c}`, order: 'move', to: 'home', via: ['shore'] });
      const home = d.triggers.find((t) => t.id === `home${c}`)!;
      expect(home.when).toEqual([{ type: 'flag', name: `ran${c}` }, { type: 'areaHas', area: 'home', team: `cell${c}`, count: 1 }]);
      expect(home.do).toContainEqual({ type: 'startTimer', timer: 'window', seconds: 360 });
    }
  });

  it('runs a shown window of 24:00 Easy, 22:00 Normal, 18:00 Hard, which is the mission\'s loss, and wins when all four cells are destroyed', () => {
    const d = doc();
    for (const [diff, secs] of [['easy', 1440], ['normal', 1320], ['hard', 1080]] as const) {
      const c = compileMission(d, diff);
      const start = c.triggers.find((t) => t.do.some((a) => a.type === 'startTimer' && a.timer === 'window'))!;
      expect(start.do).toContainEqual({ type: 'startTimer', timer: 'window', seconds: secs });
    }
    expect(d.timers).toContainEqual({ id: 'window', shown: true });
    expect(d.triggers.find((t) => t.id === 'windowShut')!.when).toEqual([{ type: 'timerDone', timer: 'window' }]);
    const won = d.triggers.find((t) => t.id === 'won')!;
    expect(won.when).toEqual(CELLS.map((c) => ({ type: 'teamDestroyed', team: `cell${c}` })));
    expect(won.do).toContainEqual({ type: 'end', result: 'win' });
  });
});
