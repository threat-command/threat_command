// solar.io, playing Argent: an enemy hacker Tap sat in his Depot, he selected his Cipher (no upgrade is needed to flush) and clicked his own Depot, and nothing happened. The flush only fires
// while a free hacker of the owner stands within `flushRange` of the structure's edge, and an own structure with nothing to do was selected instead of being a destination. Now the
// command click on an own structure sends the hackers to its edge. Driven end to end: the click rules on the real 2050 kinds, then the commands into the real sim.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '@threat-command/sim';
import { evaluateContext } from '../../src/input/context';
import type { ContextEnv, ContextTarget, ContextUnit } from '../../src/input/context';
import { cursorFor, NO_KEYS } from '../../src/input/mouse';
import { u2050World } from '../../../sim/tests/fixtures/u2050';

type W = ReturnType<typeof u2050World>;
const ARGENT = 1;
const KILN = 2;
const env = (w: W): ContextEnv => ({ player: ARGENT, relation: (a, b) => w.world.relationship(a, b), canRally: false });
const kindsOf = (w: W, o: SimObject): string[] => [...o.template.kinds];
const reachOf = (o: SimObject): number => (o.geometry.shape === 'box' ? Math.hypot(o.geometry.majorRadius, o.geometry.minorRadius) : o.geometry.majorRadius);
const unit = (w: W, o: SimObject): ContextUnit => ({ id: o.id, x: o.pos.x, y: o.pos.y, owner: o.owner, kinds: kindsOf(w, o), health: 1, construction: -1 });
const target = (w: W, o: SimObject): ContextTarget => ({ id: o.id, x: o.pos.x, y: o.pos.y, owner: o.owner, kinds: kindsOf(w, o), health: 1, construction: -1, reach: reachOf(o) });

function scene() {
  const w = u2050World(1, undefined, 800);
  const depot = w.make('u2050.Depot', ARGENT, 400, 400);
  const mite = w.make('u2050.Splicer', KILN, 560, 400);
  const cipher = w.make('u2050.Cipher', ARGENT, 400, 700);
  w.run(2);
  w.world.enqueue({ type: 'enterAndCollide', player: KILN, objects: [mite.id], target: depot.id, kind: 'tap' });
  expect(w.until(() => w.events.some((e) => e.type === 'tapPlaced'), 900)).toBe(true);
  return { w, depot, mite, cipher };
}
const flushed = (w: W): boolean => w.events.some((e) => e.type === 'tapEnded' && (e as { reason?: string }).reason === 'flushed');

describe('a hacker command-clicked on its own structure walks to its edge and flushes it', () => {
  it('FC1: the Cipher ends within flush range of the Depot and the enemy Tap is flushed', () => {
    const { w, depot, cipher } = scene();
    w.run(300);
    expect(flushed(w)).toBe(false); // the Cipher stands far off: nothing flushes by itself
    const v = evaluateContext([unit(w, cipher)], { x: 400, y: 400 }, target(w, depot), env(w));
    expect(v.kind).toBe('flush');
    expect(v.commands.map((c) => c.type)).toEqual(['move']);
    for (const c of v.commands) w.world.enqueue(c);
    expect(w.until(() => flushed(w), 900)).toBe(true);
    expect(Math.hypot(cipher.pos.x - depot.pos.x, cipher.pos.y - depot.pos.y)).toBeLessThanOrEqual(reachOf(depot) + 60);
  });

  it('FC2: the alternate model flushes too, and a non-hacker on its own structure still selects it', () => {
    const { w, depot, cipher } = scene();
    expect(evaluateContext([unit(w, cipher)], { x: 400, y: 400 }, target(w, depot), env(w), { legacy: true }).kind).toBe('flush');
    const warden = w.make('u2050.Warden', ARGENT, 400, 700);
    expect(evaluateContext([unit(w, warden)], { x: 400, y: 400 }, target(w, depot), env(w)).kind).toBe('select');
  });

  it('FC3: the hacker bay still wins on its own Command Hub: an enter order, not a flush', () => {
    const { w, cipher } = scene();
    const hub = w.make('u2050.CommandHub', ARGENT, 200, 200);
    const v = evaluateContext([unit(w, cipher)], { x: 200, y: 200 }, { ...target(w, hub), hackerBay: true }, env(w));
    expect(v.kind).toBe('enter');
    expect(v.commands).toEqual([{ type: 'enter', player: ARGENT, objects: [cipher.id], target: hub.id }]);
  });

  it('FC4: the cursor over the structure is the move cursor in both models, and the destination does not depend on where in the building the click lands', () => {
    const { w, depot, cipher } = scene();
    const q = { armed: 'none' as const, selection: [unit(w, cipher)], ground: { x: 400, y: 400 }, target: target(w, depot), env: env(w), keys: NO_KEYS };
    expect(cursorFor({ ...q, model: 'default' })).toBe('move');
    expect(cursorFor({ ...q, model: 'alternate' })).toBe('move');
    const a = evaluateContext([unit(w, cipher)], { x: 400, y: 400 }, target(w, depot), env(w));
    const b = evaluateContext([unit(w, cipher)], { x: 410, y: 390 }, target(w, depot), env(w));
    expect(a.commands).toEqual(b.commands);
  });
});
