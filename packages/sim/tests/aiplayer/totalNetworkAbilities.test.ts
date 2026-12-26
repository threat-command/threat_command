// Total Network as an attack (aiplayer/doctrine/totalNetwork.ts, A1c). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the controller drives it; the units and powers
// are the 2050 rules. An own wave of real size fighting outside the Mesh gets the press and the sim accepts it; a small wave, a wave inside the Mesh, a missing card and a quiet army press nothing.
// Fixed layouts, hard-coded expected values.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1;
const FOE = 2;
const POWER = 'u2050.Power_TotalNetwork';
const CARD = 'u2050.Science_TotalNetwork';

function game(card = true) {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent' }), ['abilities']));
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
  const hub = w.make('u2050.CommandHub', ME, 300, 300);
  const g = { ...w, ai, view, issued, events, tick, hub };
  if (card) w.world.services.economy.addScience(ME, CARD);
  return g;
}
type G = ReturnType<typeof game>;

const presses = (g: G): Extract<Command, { type: 'specialPower' }>[] => g.issued.filter((c): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER);
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const SPOTS: [number, number][] = [[-10, -10], [10, -10], [-10, 10], [10, 10], [0, 0]];
/** `n` Longbows in a tight block at (cx, cy) with a Kiln Depot in front of them, each ordered to attack it (so each is engaged). */
function fight(g: G, n: number, cx = 1500, cy = 1500): ObjectId[] {
  const ids = SPOTS.slice(0, n).map(([dx, dy]) => g.make('u2050.Longbow', ME, cx + dx, cy + dy).id);
  const target = g.make('u2050.Depot', FOE, cx + 450, cy);
  g.world.enqueue({ type: 'attackObject', player: ME, objects: ids, target: target.id } as never);
  return ids;
}

describe('Total Network: the AI links its army when five or more units fight outside the Mesh', () => {
  it('five Longbows engaged 1200 from the Hub: pressed once, the sim accepts it, and the timer runs', () => {
    const g = game();
    fight(g, 5);
    g.tick(60);
    const p = presses(g);
    expect(p.length, 'one press').toBe(1);
    expect(p[0]!.objects.length).toBe(1);
    expect(rejected(g)).toEqual([]);
    expect(g.world.players[ME]?.totalNetworkUntil, 'the timer runs').toBeGreaterThan(g.world.tick);
    g.tick(600);
    expect(presses(g).length, 'reloading: no second press').toBe(1);
  });

  it('a disabled Command Hub is not pressed; the press comes once the disable ends', () => {
    const g = game();
    const ready = (): boolean => [...g.view.powers.modulesOf(ME, POWER)].some((s) => s.isReady());
    for (let i = 0; i < 6000 && !ready(); i++) g.tick(1);
    expect(ready(), 'the power is ready before the disable').toBe(true);
    g.world.setDisabled(g.world.get(g.hub.id)!, 'held', true);
    fight(g, 5);
    g.tick(60);
    expect(presses(g), 'the hub is disabled: no order').toEqual([]);
    g.world.setDisabled(g.world.get(g.hub.id)!, 'held', false);
    g.tick(60);
    expect(presses(g).length, 'pressed once the disable ends').toBe(1);
  });

  it('four Longbows (a wave under the size) press nothing', () => {
    const g = game();
    fight(g, 4);
    g.tick(90);
    expect(presses(g)).toEqual([]);
  });

  it('five Longbows that nobody ordered to fight press nothing, and neither does a missing card', () => {
    const idle = game();
    SPOTS.forEach(([dx, dy]) => idle.make('u2050.Longbow', ME, 1500 + dx, 1500 + dy));
    idle.tick(90);
    expect(presses(idle)).toEqual([]);
    const none = game(false);
    fight(none, 5);
    none.tick(90);
    expect(presses(none)).toEqual([]);
  });

  it('five cheap Wardens engaged (worth 1250, under 3000) press nothing', () => {
    const cheap = game();
    const ids = SPOTS.map(([dx, dy]) => cheap.make('u2050.Warden', ME, 1500 + dx, 1500 + dy).id);
    const depot = cheap.make('u2050.Depot', FOE, 1900, 1500);
    cheap.world.enqueue({ type: 'attackObject', player: ME, objects: ids, target: depot.id } as never);
    cheap.tick(90);
    expect(presses(cheap)).toEqual([]);
  });
});
