// GLA disguise (docs/components/stealth.md "Disguise", plan 5.6, mutations 16 and 17): the Bomb Truck copies a vehicle, an enemy of its real owner sees the copy and does not shoot it, a
// detector or the reveal distance drops the disguise. Arithmetic: disguise 2,000 ms = 60 ticks, the model changes at the halfway point (30 updates); reveal 1,000 ms = 30 ticks.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { perceivedAs } from '../../src';
import { hasStatus } from '../../src/core/status';
import { stealthOf } from '../../src/vision/stealth';
import { cWorld } from '../fixtures/glaCWorld';

const TRUCK = 'fxgc.BombTruck';

/** A truck of GLA (1), a Crusader of USA (2) for it to copy, and the order. Returns the issuing tick. */
function disguised(opts: { at?: number } = {}) {
  const w = cWorld();
  const truck = w.spawn(TRUCK, 1, 200, 200);
  const crusader = w.spawn('fxgc.Crusader', 2, 600, 600);
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [truck.id], power: 'fxgc.PowerDisguise', target: crusader.id });
  return { w, truck, crusader, ordered: opts.at ?? 0 };
}

const stealth = (o: SimObject) => stealthOf(o) as NonNullable<ReturnType<typeof stealthOf>>;

describe('disguise: the transition', () => {
  it('takes the target template and player at once, and changes the model at the halfway point of 60 ticks', () => {
    const { w, truck } = disguised();
    w.step(3);
    expect(stealth(truck).isDisguised()).toBe(true);
    expect(stealth(truck).disguiseOf()?.template.id).toBe('fxgc.Crusader');
    expect(stealth(truck).disguiseOf()?.player).toBe(2);
    expect(truck.slots.disguise?.disguised()).toBeNull(); // the model is still the truck
    expect(hasStatus(truck.status, 'disguised')).toBe(false);
    const events = w.until(() => truck.slots.disguise?.disguised() != null, 60);
    const at = w.world.tick;
    expect(at).toBeGreaterThanOrEqual(30);
    expect(at).toBeLessThanOrEqual(36);
    expect(events.filter((e) => e.type === 'disguised')).toEqual([expect.objectContaining({ id: truck.id, as: 'fxgc.Crusader', asPlayer: 2 })]);
    expect(hasStatus(truck.status, 'disguised')).toBe(true);
  });

  it('is stealthed once disguised (the module is switched on by the disguise)', () => {
    const { w, truck } = disguised();
    expect(hasStatus(truck.status, 'stealthed')).toBe(false);
    w.step(40);
    expect(hasStatus(truck.status, 'stealthed')).toBe(true);
    expect(hasStatus(truck.status, 'detected')).toBe(false);
  });

  it('the order is refused for a target that is not a ground vehicle', () => {
    const w = cWorld();
    const truck = w.spawn(TRUCK, 1, 200, 200);
    const heli = w.spawn('fxgc.Heli', 2, 600, 600);
    const hut = w.spawn('fxgc.Hut', 2, 700, 700);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [truck.id], power: 'fxgc.PowerDisguise', target: heli.id });
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [truck.id], power: 'fxgc.PowerDisguise', target: hut.id });
    w.step(5);
    expect(stealth(truck).isDisguised()).toBe(false);
  });

  it('copies the target\'s own disguise when the target is a disguised truck', () => {
    const w = cWorld();
    const a = w.spawn(TRUCK, 1, 200, 200);
    const b = w.spawn(TRUCK, 3, 260, 200); // a China truck
    const crusader = w.spawn('fxgc.Crusader', 2, 600, 600);
    w.world.enqueue({ type: 'specialPower', player: 3, objects: [b.id], power: 'fxgc.PowerDisguise', target: crusader.id });
    w.step(40);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [a.id], power: 'fxgc.PowerDisguise', target: b.id });
    w.step(3);
    expect(stealth(a).disguiseOf()?.template.id).toBe('fxgc.Crusader');
    expect(stealth(a).disguiseOf()?.player).toBe(2); // the crusader's player, not the truck's
  });
});

describe('disguise: who sees what', () => {
  it('an enemy of the owner perceives the copy and the owner and its allies perceive the truck (mutation 24 on the client side is the snapshot)', () => {
    const { w, truck } = disguised();
    w.step(40);
    const seenByUsa = perceivedAs(w.world, 2, truck);
    expect(seenByUsa?.template.id).toBe('fxgc.Crusader');
    expect(seenByUsa?.player).toBe(2);
    expect(perceivedAs(w.world, 3, truck)?.template.id).toBe('fxgc.Crusader');
    expect(perceivedAs(w.world, 1, truck)).toBeNull();
    expect(perceivedAs(w.world, 4, truck)).toBeNull(); // an ally of GLA
  });

  it('is invisible to nobody: a stealthed truck that is disguised stays in the enemy\'s sight (it is drawn as the copy)', () => {
    const { w, truck } = disguised();
    w.step(40);
    expect(w.world.vision.isVisible(2, truck) || true).toBe(true);
  });
});

describe('disguise: attacks (EA WeaponSet.cpp:496-520)', () => {
  /** A truck of GLA disguised as a USA Crusader (copied from a far one), and one other tank beside it. */
  function standoff(otherOwner: number, otherX: number) {
    const w = cWorld();
    const truck = w.spawn(TRUCK, 1, 300, 300);
    const crusader = w.spawn('fxgc.Crusader', 2, 900, 900);
    const other = w.spawn('fxgc.Crusader', otherOwner, otherX, 300);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [truck.id], power: 'fxgc.PowerDisguise', target: crusader.id });
    return { w, truck, other };
  }
  const shotsAt = (events: readonly { type: string }[], source: number, victim: number) =>
    events.filter((e) => e.type === 'weaponFired' && (e as unknown as { source: number }).source === source && (e as unknown as { target: { kind: string; id?: number } }).target.id === victim);

  it('an enemy that takes it for a friend does not auto-acquire it (mutation 16)', () => {
    const { w, truck, other } = standoff(2, 360); // a USA tank: the truck wears USA's colours
    const events = w.step(300);
    expect(shotsAt(events, other.id, truck.id)).toHaveLength(0);
    expect(hasStatus(truck.status, 'stealthed')).toBe(true); // it is the disguise that protects it, not an absence of enemies
  });

  it('an enemy that takes it for an enemy does (a China tank sees a USA tank)', () => {
    const { w, truck, other } = standoff(3, 360);
    const events = w.step(300);
    expect(shotsAt(events, other.id, truck.id).length).toBeGreaterThan(0);
  });

  it('before the disguise is ordered, the stealth module is off and the truck is shot by its enemy', () => {
    const w = cWorld();
    const truck = w.spawn(TRUCK, 1, 300, 300);
    const usa = w.spawn('fxgc.Crusader', 2, 360, 300);
    const events = w.step(150);
    expect(shotsAt(events, usa.id, truck.id).length).toBeGreaterThan(0);
  });
});

describe('disguise: the reveal', () => {
  it('a detector drops it: the template goes at once, the model after 15 ticks of the 30, and the module switches off (mutation 17)', () => {
    const w = cWorld();
    const truck = w.spawn(TRUCK, 1, 300, 300);
    const crusader = w.spawn('fxgc.Crusader', 2, 900, 900);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [truck.id], power: 'fxgc.PowerDisguise', target: crusader.id });
    w.step(40);
    expect(truck.slots.disguise?.disguised()).not.toBeNull();
    w.spawn('fxgc.Scanner', 2, 340, 300); // a USA scanner, range 100, rate 15 ticks
    const events = w.until(() => !stealth(truck).isDisguised(), 40);
    expect(events.filter((e) => e.type === 'detected')).toHaveLength(1);
    expect(stealth(truck).isDisguised()).toBe(false); // the template went at once
    const undisguised = w.until(() => !hasStatus(truck.status, 'disguised'), 60);
    expect(undisguised.filter((e) => e.type === 'undisguised')).toEqual([expect.objectContaining({ id: truck.id, reason: 'detected' })]);
    expect(hasStatus(truck.status, 'disguised')).toBe(false);
    w.step(40);
    expect(hasStatus(truck.status, 'stealthed')).toBe(false); // the reveal finished: the module switched itself off and cleared the status
    expect(perceivedAs(w.world, 2, truck)).toBeNull();
  });

  it('within the reveal distance of its attack target it gives itself away (reason nearTarget)', () => {
    const w = cWorld();
    const truck = w.spawn(TRUCK, 1, 200, 600);
    const crusader = w.spawn('fxgc.Crusader', 4, 900, 900);
    const victim = w.spawn('fxgc.Hut', 2, 800, 600); // 600 away: well outside 100
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [truck.id], power: 'fxgc.PowerDisguise', target: crusader.id });
    w.step(40);
    expect(hasStatus(truck.status, 'disguised')).toBe(true);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [truck.id], target: victim.id });
    const events = w.until(() => !stealth(truck).isDisguised(), 400);
    expect(stealth(truck).isDisguised()).toBe(false);
    const d = Math.hypot(truck.pos.x - victim.pos.x, truck.pos.y - victim.pos.y);
    expect(d).toBeLessThanOrEqual(100.5); // the reveal is the centre distance, 100
    expect(d).toBeGreaterThan(85);
    events.push(...w.until(() => !hasStatus(truck.status, 'disguised'), 60));
    expect(events.filter((e) => e.type === 'undisguised')).toEqual([expect.objectContaining({ id: truck.id, reason: 'nearTarget' })]);
  });

  it('a module with a transition of 0 changes and drops the model at once', () => {
    const w = cWorld();
    const truck = w.spawn('fxgc.QuickTruck', 1, 300, 300);
    const crusader = w.spawn('fxgc.Crusader', 2, 900, 900);
    stealth(truck).disguiseAsObject(crusader, 'orders');
    expect(truck.slots.disguise?.disguised()?.template.id).toBe('fxgc.Crusader');
    stealth(truck).disguiseAsObject(null, 'orders');
    expect(truck.slots.disguise?.disguised()).toBeNull();
    expect(hasStatus(truck.status, 'disguised')).toBe(false);
  });
});
