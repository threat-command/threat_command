// O10f of the 2050 objectives AI (doctrine/objectives.ts `ObjectivePass.stopped`): two computer players that go for the same unheld structure. Each sees the other's armed capturer come
// close to it. Before this slice that was enough for both to drop the mission and go home, and the structure stayed nobody's (in the probe matrix a third of the aborts were this).
// Now an enemy capturer is the other side of the race, not a reason to leave, unless there are more of them near than the live crew.
import { describe, expect, it } from 'vitest';
import type { ControllerCtx, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const SOLAR = 'u2050.obj.SolarTower';

/** Two real AIs (Argent and Kiln, abilities on) in one world, both ticked every tick; each with `n` capturers 1100 from (1800, 1800), on opposite sides, in a team of their own. */
function race(nArgent: number, nKiln: number) {
  const w = u2050World(5);
  const view = createReadonlyView(w.world);
  const ais: { ai: AiPlayer; ctx: () => ControllerCtx }[] = [];
  const mk = (player: number, faction: string, unit: string, n: number, x: number): SimObject[] => {
    const ai = new AiPlayer(player, 'normal', withDoctrine(def({ faction, teams: [teamDef('Squad', { units: [{ template: unit, min: 1, max: 8 }] })] }), ['abilities']));
    const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { w.world.enqueue(c, 'ai'); }, emit: () => {} });
    ai.ctx = ctx();
    ai.w = view;
    ais.push({ ai, ctx });
    const us: SimObject[] = [];
    for (let i = 0; i < n; i++) us.push(w.make(unit, player, x, 1800 + (i - n / 2) * 6));
    const inst = ai.teams.createInstance(0, true);
    for (const u of us) ai.teams.join(inst, u.id);
    return us;
  };
  const a = mk(ARGENT, 'u2050.FactionArgent', 'u2050.Warden', nArgent, 700);
  const k = mk(KILN, 'u2050.FactionKiln', 'u2050.Levy', nKiln, 2900);
  w.run(181);
  const solar = w.make(SOLAR, 0, 1800, 1800);
  const tick = (n: number): void => {
    for (let i = 0; i < n; i++) {
      w.run(1);
      for (const { ai, ctx } of ais) ai.update(ctx());
    }
  };
  const missions = (): number => ais.reduce((n, { ai }) => n + ai.doctrine.abilities.openMissions().filter((m) => m.pass === 'objectives').length, 0);
  return { ...w, a, k, solar, tick, missions };
}

describe('two players race for one unheld structure', () => {
  it('base: one capturer each from opposite sides; a mission stays open until the structure is taken, and one of them takes it', () => {
    const g = race(1, 1);
    let both = 0;
    let deserted = 0;
    for (let i = 0; i < 90 && g.solar.owner === 0; i++) {
      g.tick(30);
      if (g.missions() === 2) both++;
      // the units cross the abort distance of one another near the structure at about tick 700: before this slice both missions ended there, and the structure waited for the abilities rule's capture
      else if (both > 0 && g.missions() === 0 && g.solar.owner === 0) deserted++;
    }
    expect(both, 'both missions were open at once').toBeGreaterThan(0);
    expect(deserted, 'no tick with the structure nobody\'s and both missions gone').toBe(0);
    expect([ARGENT, KILN], 'somebody holds the solar tower').toContain(g.solar.owner);
  });
});
