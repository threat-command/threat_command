// Argent's Relay Drop (aiplayer/doctrine/relayDrop.ts, FI-7 A1, docs/plans/2050-fi7-powers.md section 4): an own wave of at least three armed units outside the Mesh, one of them engaged, gets a
// Relay Pylon and two Kites at the legal spot nearest its middle. The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the controller drives it; the units and
// powers are the 2050 rules. Every press the AI makes must be one the sim accepts (no `commandRejected`). Fixed layouts, hard-coded expected values.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const POWER = 'u2050.Power_RelayDrop';

function game(card = true) {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ARGENT, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent' }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  const g = { ...w, ai, issued, events, tick };
  g.make('u2050.CommandHub', ARGENT, 300, 300);
  if (card) {
    // the card is bought as a player buys it: the grant starts the power ready
    w.world.enqueue({ type: 'debug.addSkillPoints', player: ARGENT, to: ARGENT, amount: 4000 } as never);
    w.run(5);
    w.world.enqueue({ type: 'purchaseScience', player: ARGENT, science: 'u2050.Science_Card_Standard_R2_RelayDrop' } as never);
    w.run(2);
  }
  return g;
}
type G = ReturnType<typeof game>;

const presses = (g: G): Extract<Command, { type: 'specialPower' }>[] => g.issued.filter((c): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER);
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const count = (g: G, template: string): number => g.world.objects().filter((o) => o.template.id === template && o.owner === ARGENT).length;
/** Longbows in a tight block with their centre at (cx, cy) and a Kiln Depot in front of them, each ordered to attack it (so each is engaged). */
function fight(g: G, cx: number, cy: number, depot: [number, number], n = 4): ObjectId[] {
  const spots: [number, number][] = [[-10, -10], [10, -10], [-10, 10], [10, 10]];
  const ids = spots.slice(0, n).map(([dx, dy]) => g.make('u2050.Longbow', ARGENT, cx + dx, cy + dy).id);
  const target = g.make('u2050.Depot', KILN, depot[0], depot[1]);
  g.world.enqueue({ type: 'attackObject', player: ARGENT, objects: ids, target: target.id } as never);
  return ids;
}

describe('Relay Drop: the AI drops a forward Mesh where its wave fights outside the Mesh', () => {
  it('positive: four Longbows engaged 1200 from the Hub get a pylon and two Kites at their middle, once, and the sim takes the press', () => {
    const g = game();
    fight(g, 1500, 1500, [1950, 1500]);
    g.tick(60);
    const p = presses(g);
    expect(p.length, 'one press').toBe(1);
    expect(p[0]!.pos, 'at the middle of the block: the middle itself is legal').toEqual({ x: 1500, y: 1500 });
    expect(rejected(g)).toEqual([]);
    g.tick(5);
    expect(count(g, 'u2050.RelayPylon')).toBe(1);
    expect(count(g, 'u2050.Kite')).toBe(2);
    g.tick(600);
    expect(presses(g).length, 'the power is on its reload and the wave now has the Mesh: no second press').toBe(1);
  });

  it('the spot is the legal one nearest the middle: with an own Depot standing on the middle the pylon lands beside it, within 180', () => {
    const g = game();
    g.make('u2050.Depot', ARGENT, 1500, 1500);
    fight(g, 1500, 1500, [1950, 1500]);
    g.tick(60);
    const p = presses(g);
    expect(p.length).toBe(1);
    const at = p[0]!.pos as { x: number; y: number };
    expect(Math.hypot(at.x - 1500, at.y - 1500), 'not on the Depot').toBeGreaterThan(0);
    expect(Math.hypot(at.x - 1500, at.y - 1500), 'and still close to the middle').toBeLessThanOrEqual(180);
    expect(rejected(g)).toEqual([]);
    g.tick(5);
    expect(count(g, 'u2050.RelayPylon')).toBe(1);
  });

  it('control: the same fight 200 from the Hub, inside the Mesh, stays quiet', () => {
    const g = game();
    fight(g, 500, 300, [950, 300]);
    g.tick(120);
    expect(presses(g)).toEqual([]);
  });

  it('control: two Longbows are not a wave', () => {
    const g = game();
    fight(g, 1500, 1500, [1950, 1500], 2);
    g.tick(120);
    expect(presses(g)).toEqual([]);
  });

  it('control: no fight (the Longbows stand idle outside the Mesh) stays quiet', () => {
    const g = game();
    for (const [dx, dy] of [[-10, -10], [10, -10], [-10, 10], [10, 10]] as const) g.make('u2050.Longbow', ARGENT, 1500 + dx, 1500 + dy);
    g.tick(120);
    expect(presses(g)).toEqual([]);
  });

  it('control: without the card the rule stays quiet', () => {
    const g = game(false);
    fight(g, 1500, 1500, [1950, 1500]);
    g.tick(120);
    expect(presses(g)).toEqual([]);
  });
});
