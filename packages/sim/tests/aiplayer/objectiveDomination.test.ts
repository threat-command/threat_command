// Domination and the objectives AI (docs/plans/ways-to-win.md section 3, docs/components/skirmish-ai.md): standing still loses a domination match, so in that mode the AI retakes every objective an
// enemy holds (not only the guns that fire on it), and when an enemy side's hold is running it draws capturers from busy teams too. In any other mode nothing changes.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimObject, VictoryMode, VictoryRules } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const SOLAR = 'u2050.obj.SolarTower';
const FACTORY = 'u2050.obj.WarFactory';
const LONG: VictoryRules = { decapitation: 'anyHq', dominationHoldSeconds: 600 };

/** An Argent AI against a Kiln side, in `mode`, each with a headquarters; the AI's capturer is 1200 from (1800, 1800). */
function game(mode: VictoryMode) {
  const w = u2050World(5, undefined, 300, undefined, undefined, undefined, { victoryMode: mode, rules: LONG });
  w.make('u2050.CommandHub', ARGENT, 600, 600);
  w.make('u2050.Core', KILN, 2700, 2700);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ARGENT, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: 'u2050.Warden', min: 1, max: 8 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const tick = (n = 1): void => { for (let i = 0; i < n; i++) { w.run(1); ai.update(ctx()); } };
  const crew: SimObject[] = [w.make('u2050.Warden', ARGENT, 600, 1800), w.make('u2050.Warden', ARGENT, 600, 1806)];
  const inst = ai.teams.createInstance(0, true);
  for (const u of crew) ai.teams.join(inst, u.id);
  w.run(181);
  const mission = (): number => ai.doctrine.abilities.openMissions().filter((m) => m.pass === 'objectives').length;
  return { ...w, tick, mission, ai, issued, crew };
}

describe('an objective an enemy holds', () => {
  it('Domination: the AI sends capturers to retake a factory the enemy holds (no hold runs: another objective is unheld), and owns it', () => {
    const g = game('domination');
    g.make(SOLAR, 0, 2600, 400); // out of the AI's way and nobody's: no enemy hold is running
    const s = g.make(FACTORY, 0, 1800, 1800);
    g.world.changeOwner(s, KILN, 'capture');
    g.tick(5);
    expect(g.world.victory.domination?.() ?? null).toBeNull();
    let mine = false;
    for (let i = 0; i < 3000 && !mine; i++) { g.tick(1); mine = s.owner === ARGENT; }
    expect(mine, 'retaken').toBe(true);
  });

  it('Domination: a lone solar tower held by the enemy, whose hold is running, is retaken too', () => {
    const g = game('domination');
    const s = g.make(SOLAR, 0, 1800, 1800);
    g.world.changeOwner(s, KILN, 'capture');
    g.tick(5);
    expect(g.world.victory.domination?.()?.holder, 'the enemy side holds every objective').toBe(KILN);
    let mine = false;
    for (let i = 0; i < 3000 && !mine; i++) { g.tick(1); mine = s.owner === ARGENT; }
    expect(mine).toBe(true);
    expect(g.world.victory.domination?.()?.holder, 'the enemy hold is broken: the hold, if any, is the AI\'s').toBe(ARGENT);
  });

  it('Annihilation: the same enemy-held factory is left alone', () => {
    const g = game('annihilation');
    const s = g.make(FACTORY, 0, 1800, 1800);
    g.world.changeOwner(s, KILN, 'capture');
    g.tick(900);
    expect(g.mission()).toBe(0);
    expect(s.owner).toBe(KILN);
  });
});
