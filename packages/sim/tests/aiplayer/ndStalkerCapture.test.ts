// The Null Directive Stalker's capture (AI roster D2 item 6). The button takes a NEUTRAL building only (`needTargetNeutralObject`), and the generated skirmish maps hold none (props, wrecks and
// supply docks are not buildings), so across 384 sides it never fired: the rule had nothing to take, not a rule that refuses. This test shows the rule of the shipped plan does fire when a
// neutral building stands in reach, and gives no order for an enemy building (the button would refuse it).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ND = 1;
const KILN = 2;
const NEUTRAL = 0;

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ND, 'normal', withDoctrine(def({ faction: 'u2050.FactionNullDirective', teams: [teamDef('Squad', { units: [{ template: 'u2050.Stalker', min: 1, max: 2 }] })] }), ['abilities']));
  const issued: Command[] = [];
  let events: SimEvent[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {}, events });
  ai.ctx = ctx();
  ai.w = view;
  return {
    ...w, ai, issued,
    team(...units: { id: number }[]): void {
      const inst = ai.teams.createInstance(0, true);
      for (const u of units) ai.teams.join(inst, u.id);
    },
    tick(n = 1): void {
      for (let i = 0; i < n; i++) {
        events = w.run(1);
        ai.update(ctx());
      }
    },
  };
}
const captures = (g: ReturnType<typeof game>) => g.issued.filter((c): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === 'u2050.Ability_StalkerCapture');

describe('the Null Directive Stalker captures what a player would capture', () => {
  it('a Stalker beside a neutral building takes it', () => {
    const g = game();
    g.team(g.make('u2050.Stalker', ND, 500, 500));
    const neutral = g.make('u2050.Depot', NEUTRAL, 360, 500);
    g.tick(1500);
    expect(captures(g).length).toBeGreaterThan(0);
    expect(captures(g).every((c) => c.target === neutral.id)).toBe(true);
    expect(g.world.get(neutral.id)?.owner).toBe(ND);
  });

  it('with only an enemy building in reach, no capture order is given (the button takes neutral buildings only)', () => {
    const g = game();
    g.team(g.make('u2050.Stalker', ND, 500, 500));
    g.make('u2050.Depot', KILN, 640, 500);
    g.tick(900);
    expect(captures(g).length).toBe(0);
  });
});
