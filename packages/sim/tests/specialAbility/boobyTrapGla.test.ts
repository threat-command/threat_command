// Booby traps (docs/components/booby-trap.md, plan 5.8, mutation 18): a Rebel traps a neutral building; the trap goes off on an enemy entering, on a capture, on the car bomb and when the
// building dies; a friend of the trap's owner sets nothing off. Arithmetic (fixture): the blast is 100 damage within host radius + 10 (the hut is a 25 x 25 box, radius 35.36, so 45.36)
// and 40 out to host radius + 30 (65.36).
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { BOOBY_TRAP_SCAN_RANGE, boobyTrapOn, checkAndDetonateBoobyTrap } from '../../src/specialAbility/boobyTrap';
import { cWorld } from '../fixtures/glaCWorld';

/** A Rebel of GLA traps a neutral hut; returns once the trap is set. */
function trapped() {
  const w = cWorld();
  const hut = w.spawn('fxgc.Hut', 0, 600, 600);
  const rebel = w.spawn('fxgc.Rebel', 1, 520, 600);
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [rebel.id], power: 'fxgc.PowerBoobyTrap', target: hut.id });
  w.until(() => hasStatus(hut.status, 'boobyTrapped'), 400);
  return { w, hut, rebel };
}
const alive = (o: SimObject): boolean => !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying');

describe('setting the trap', () => {
  it('the Rebel walks up to the building and leaves a sticky bomb on it: the status boobyTrapped, the bomb\'s producer is the host', () => {
    const { w, hut } = trapped();
    expect(hasStatus(hut.status, 'boobyTrapped')).toBe(true);
    const bomb = boobyTrapOn(w.world, hut);
    expect(bomb).not.toBeNull();
    expect(bomb?.template.id).toBe('fxgc.BoobyTrap');
    expect(bomb?.producer).toBe(hut.id);
    expect(bomb?.owner).toBe(1);
    expect(BOOBY_TRAP_SCAN_RANGE).toBe(25);
  });

  it('the trap is not found from afar: the scan range is 25 + the host\'s radius', () => {
    const { w, hut } = trapped();
    const bomb = boobyTrapOn(w.world, hut) as SimObject;
    bomb.pos.x = hut.pos.x + 25 + 35.5 + 0.5;
    w.world.services.partition.update(bomb);
    expect(boobyTrapOn(w.world, hut)).toBeNull();
    bomb.pos.x = hut.pos.x + 25 + 35;
    w.world.services.partition.update(bomb);
    expect(boobyTrapOn(w.world, hut)?.id).toBe(bomb.id);
  });

  it('a building that is not trapped has nothing to detonate', () => {
    const w = cWorld();
    const hut = w.spawn('fxgc.Hut', 0, 600, 600);
    const ranger = w.spawn('fx.Ranger', 2, 520, 600);
    expect(checkAndDetonateBoobyTrap(w.world, hut, ranger)).toBe(false);
  });
});

describe('the trap goes off', () => {
  it('on an enemy entering the building (mutation 18: with the check removed from garrison add nothing happens)', () => {
    const { w, hut } = trapped();
    const ranger = w.spawn('fx.Ranger', 2, 540, 600);
    w.world.enqueue({ type: 'enter', player: 2, objects: [ranger.id], target: hut.id });
    const events = w.until(() => !hasStatus(hut.status, 'boobyTrapped'), 200);
    expect(events.filter((e) => e.type === 'boobyTrapDetonated')).toEqual([expect.objectContaining({ target: hut.id, victim: ranger.id })]);
    expect(hasStatus(hut.status, 'boobyTrapped')).toBe(false); // "cleared by the sticky bomb"
    expect(boobyTrapOn(w.world, hut)).toBeNull(); // the bomb is gone
    const hurt = events.filter((e) => e.type === 'damaged' && (e as unknown as { victim: number }).victim === ranger.id);
    expect(hurt.length).toBeGreaterThan(0);
  });

  it('on an ally of the trap\'s owner entering: friends do not touch friends\' booby traps', () => {
    const { w, hut } = trapped();
    const friend = w.spawn('fx.Ranger', 4, 540, 600); // player 4 is an ally of GLA
    const owner = w.spawn('fx.Ranger', 1, 540, 620);
    expect(checkAndDetonateBoobyTrap(w.world, hut, friend)).toBe(false);
    expect(checkAndDetonateBoobyTrap(w.world, hut, owner)).toBe(false);
    expect(hasStatus(hut.status, 'boobyTrapped')).toBe(true);
  });

  it('on a capture reaching the building: the capturer is blown up and the building is not taken', () => {
    const { w, hut } = trapped();
    const capturer = w.spawn('fx.Ranger', 2, 520, 640); // a USA unit with the capture ability would be the real case; the fixture Rebel of USA\'s side stands in
    void capturer;
    const usaRebel = w.spawn('fxgc.Rebel', 2, 520, 600);
    w.world.enqueue({ type: 'specialPower', player: 2, objects: [usaRebel.id], power: 'fxgc.PowerCapture', target: hut.id });
    const events = w.until(() => !alive(usaRebel) || hut.owner !== 0, 600);
    expect(events.filter((e) => e.type === 'boobyTrapDetonated')).toHaveLength(1);
    expect(hut.owner).toBe(0);
    expect(hasStatus(hut.status, 'boobyTrapped')).toBe(false);
  });

  it('when the building dies the trap blows up where the building stood, hurting what is near', () => {
    const { w, hut } = trapped();
    const near = w.spawn('fx.Ranger', 2, 600, 600 + 60);
    const far = w.spawn('fx.Ranger', 2, 600, 600 + 300);
    const nearHp = near.slots.body?.health ?? 0;
    w.world.enqueue({ type: 'debug.kill', player: 2, objects: [hut.id] });
    const events = w.step(10);
    expect(events.filter((e) => e.type === 'boobyTrapDetonated')).toEqual([expect.objectContaining({ target: hut.id, victim: null })]);
    expect((near.slots.body?.health ?? 0)).toBeLessThan(nearHp);
    expect(far.slots.body?.health).toBe(far.slots.body?.maxHealth);
  });

  it('the blast is geometry based: 100 inside the host\'s radius + 10, 40 out to radius + 30, nothing beyond', () => {
    const { w, hut } = trapped();
    const inner = w.spawn('fx.Tank', 2, 600 + 40, 600); // 40 from the middle: inside 45.36
    const outer = w.spawn('fx.Tank', 2, 600, 600 - 60); // 60 from the middle: between 45.36 and 65.36
    const beyond = w.spawn('fx.Tank', 2, 600 + 120, 600);
    const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
    const before = [inner, outer, beyond].map(hp);
    const ranger = w.spawn('fx.Ranger', 2, 600 + 38, 600 + 20);
    checkAndDetonateBoobyTrap(w.world, hut, ranger);
    w.step(2);
    const lost = [inner, outer, beyond].map((o, i) => (before[i] as number) - hp(o));
    expect(lost[0]).toBeGreaterThanOrEqual(100 - 1);
    expect(lost[1]).toBeGreaterThanOrEqual(40 - 1);
    expect(lost[1]).toBeLessThan(100);
    expect(lost[2]).toBe(0);
  });
});
