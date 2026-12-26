// 2050 retaliation (solar.io, 2026-11-07, "By default units should retaliate if they are under attack"; report 20261023-220423): a unit that is shot while on a move or an attack-move
// fights back where it stands and then goes on with its order; a human's own move order is the exception, so a retreat still retreats. Committed ruleset, real engine parts, flat map.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

/** Three Kiln Levies ordered across the map past an Argent Warden that shoots them (as `ai` when Kiln is a skirmish AI's player). */
function pass(opts: { kilnAi: boolean; order?: 'move' | 'attackMove'; retaliation?: boolean; ticks?: number; wardenHurt?: number }) {
  const w = u2050World(1);
  if (opts.kilnAi) w.world.players[KILN]!.type = 'computer';
  if (opts.retaliation === true) w.world.enqueue({ type: 'setRetaliation', player: KILN, on: true });
  const levies = [0, 1, 2].map((i) => w.make('u2050.Levy', KILN, 300, 480 + i * 20));
  const warden = w.make('u2050.Warden', ARGENT, 560, 520);
  if (opts.wardenHurt !== undefined) warden.slots.body!.changeHealth(-opts.wardenHurt);
  w.world.enqueue({ type: opts.order ?? 'move', player: KILN, objects: levies.map((l) => l.id), to: { x: 1100, y: 500 } }, opts.kilnAi ? 'ai' : 'player');
  const ev = w.run(opts.ticks ?? 300);
  const shots = ev.filter((e) => e.type === 'weaponFired' && levies.some((l) => l.id === e.source)).length;
  return { shots, w, levies, warden, x: Math.max(...levies.map((l) => l.pos.x)) };
}

describe('2050 retaliation', () => {
  it('a unit the skirmish AI moves past a shooter stops and fires at it', () => {
    const r = pass({ kilnAi: true, ticks: 200 });
    expect(r.shots).toBeGreaterThan(2);
    expect(r.levies.map((l) => l.slots.ai!.stateName() === 'attackObject' && l.pos.x < 560)).toEqual([true, true, true]); // all three stopped short of the Warden, not walking on
    const fired = new Set(r.w.events.filter((e) => e.type === 'weaponFired' && r.levies.some((l) => l.id === e.source)).map((e) => e.source));
    expect(fired.size).toBe(3);
  });

  it('and once the shooter is down it goes on to its destination', () => {
    const r = pass({ kilnAi: true, ticks: 900, wardenHurt: 100 }); // the Warden has 20 hit points left
    expect(r.warden.slots.body!.health).toBeLessThanOrEqual(0);
    expect(r.levies.map((l) => l.pos.x > 1050)).toEqual([true, true, true]);
    expect(r.levies.every((l) => l.slots.ai!.stateName() === 'idle')).toBe(true);
  });

  it('a human player\'s move order is obeyed under fire, with Retaliation on or off', () => {
    expect(pass({ kilnAi: false }).shots).toBe(0);
    const on = pass({ kilnAi: false, retaliation: true });
    expect(on.shots).toBe(0);
    expect(on.x).toBeGreaterThan(450);
  });

  it('units on attack-move fight back, a human\'s and the AI\'s', () => {
    expect(pass({ kilnAi: false, order: 'attackMove' }).shots).toBeGreaterThan(5);
    expect(pass({ kilnAi: true, order: 'attackMove' }).shots).toBeGreaterThan(5);
  });
});
