// `bore` (FI-7 S2, docs/components/bore.md): the Fusion Silo's Deep Bore on the real 2050 rules. The power's reload is zeroed in memory so the test does not wait five minutes; nothing else
// about the content changes. Hard-coded expected values: the line runs from A (800, 700) to B (1400, 700), the drill is 3 s (90 ticks) and the charge moves 60 a second (2 units a tick).
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../src';
import { eventVisibleTo } from '../../src/ui/events';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const POWER = 'u2050.Power_DeepBore';
const TRAIL = 'u2050.DeepBoreTrail';
const KILN = 2;
const ARGENT = 1;
const A = { x: 800, y: 700 };
const B = { x: 1400, y: 700 };

const instantReload = (files: RulesFiles): void => {
  const power = (files.specialPowers!.entries as { id: string; reloadMs: number }[]).find((p) => p.id === POWER)!;
  power.reloadMs = 0;
};

/** A Kiln silo, its furnace (the power), three Argent Depots on the line, one 120 off it, an own Kiln Depot beside it and an Argent Sabre on it. Units are added by the tests that need them. */
const scene = () => {
  const w = u2050World(1, instantReload, 300);
  const silo = w.make('u2050.FusionSilo', KILN, 100, 100);
  w.make('u2050.FusionFurnace', KILN, 100, 260);
  const s1 = w.make('u2050.Depot', ARGENT, 900, 700);
  const s2 = w.make('u2050.Depot', ARGENT, 1100, 700);
  const s3 = w.make('u2050.Depot', ARGENT, 1300, 700);
  const off = w.make('u2050.Depot', ARGENT, 1100, 820);
  const own = w.make('u2050.Depot', KILN, 1000, 650);
  const sabre = w.make('u2050.Sabre', ARGENT, 1000, 700);
  return { w, silo, s1, s2, s3, off, own, sabre };
};

const press = (w: U2050World, silo: { id: number }, pos = A, to = B): void => {
  w.world.enqueue({ type: 'specialPower', player: KILN, objects: [silo.id], power: POWER, pos, to } as never);
};

const trailOf = (w: U2050World) => w.world.objects().find((o) => o.template.id === TRAIL);
const damaged = (w: U2050World): Extract<SimEvent, { type: 'damaged' }>[] => w.events.filter((e): e is Extract<SimEvent, { type: 'damaged' }> => e.type === 'damaged');
const sabreId = (w: U2050World): number => w.world.objects().find((o) => o.template.id === 'u2050.Sabre')!.id;
const rejected = (w: U2050World): number => w.events.filter((e) => e.type === 'commandRejected').length;

describe('the Deep Bore: a charge drills in at A, then bores along the line', () => {
  it('the press makes the trail at A; the charge stays put for the 3 s drill, then moves 2 units a tick until it reaches B, when the trail is gone', () => {
    const { w, silo } = scene();
    press(w, silo);
    w.run(1);
    const trail = trailOf(w)!;
    expect(trail).toBeDefined();
    expect([trail.pos.x, trail.pos.y]).toEqual([A.x, A.y]);
    expect(trail.owner).toBe(KILN);
    // the launch tells every viewer the whole line (FI-7 slice E draws the lane from it)
    const fired = w.events.filter((e) => e.type === 'specialPowerFired');
    expect(fired).toHaveLength(1);
    expect(fired[0]).toMatchObject({ pos: { x: 800, y: 700 }, to: { x: 1400, y: 700 } });
    const xs: number[] = [trail.pos.x];
    for (let i = 0; i < 420; i++) {
      w.run(1);
      const t = w.world.get(trail.id);
      if (t === undefined) break;
      xs.push(t.pos.x);
    }
    const still = xs.findIndex((x, i) => i > 0 && x !== A.x);
    // the drill holds the charge at A for 90 ticks; the first tick of travel is the one after
    expect(still).toBeGreaterThanOrEqual(90);
    expect(still).toBeLessThanOrEqual(92);
    const moving = xs.slice(still - 1);
    const steps = moving.slice(1).map((x, i) => x - moving[i]!);
    expect(steps.length).toBeGreaterThan(290);
    expect(steps.every((d) => d === 2)).toBe(true);
    expect(w.world.get(trail.id)).toBeUndefined();
    // three structures; the Sabre on the line takes its own (unit) hit, counted in the unit tests below
    expect(damaged(w).filter((e) => e.source === silo.id && e.victim !== sabreId(w))).toHaveLength(3);
  });

  it('collapses each structure under the line once and leaves the Depot 120 off it and the own Depot alone', () => {
    const { w, silo, s1, s2, s3, off, own, sabre } = scene();
    press(w, silo);
    w.run(600);
    // only the bore's own hits: the Argent Sabre also fights the Kiln buildings beside it
    const hit = damaged(w).filter((e) => e.source === silo.id).map((e) => e.victim);
    expect(hit.filter((id) => id === s1.id)).toHaveLength(1);
    expect(hit.filter((id) => id === s2.id)).toHaveLength(1);
    expect(hit.filter((id) => id === s3.id)).toHaveLength(1);
    expect(hit).not.toContain(off.id);
    expect(hit).not.toContain(own.id);
    expect(damaged(w).filter((e) => e.source === silo.id).every((e) => e.damageType === 'unresistable' && e.amount > 0)).toBe(true);
    expect(w.world.get(off.id)).toBeDefined();
    expect(w.world.get(sabre.id)).toBeDefined();
  });

  it('refuses a second press while a run is under way, and a line with no length', () => {
    const { w, silo } = scene();
    press(w, silo);
    w.run(5);
    press(w, silo);
    w.run(1);
    expect(rejected(w)).toBe(1);
    expect(trailOf(w)).toBeDefined();
    const fresh = scene();
    press(fresh.w, fresh.silo, A, A);
    fresh.w.run(1);
    expect(rejected(fresh.w)).toBe(1);
    expect(trailOf(fresh.w)).toBeUndefined();
  });

  it('a run ends with the silo: destroying the silo mid-bore takes the trail with it', () => {
    const { w, silo } = scene();
    press(w, silo);
    w.run(150);
    expect(trailOf(w)).toBeDefined();
    w.world.destroy(silo.id);
    w.run(2);
    expect(trailOf(w)).toBeUndefined();
  });
});

describe('a Deep Bore run cut by a power loss', () => {
  it('tells its owner the run was lost, once, when the silo loses power mid-bore', () => {
    const { w, silo } = scene();
    press(w, silo);
    w.run(150);
    const furnace = w.world.objects().find((o) => o.template.id === 'u2050.FusionFurnace')!;
    w.world.destroy(furnace.id);
    w.run(30);
    expect(trailOf(w)).toBeUndefined();
    const lost = w.events.filter((e) => e.type === 'specialPowerRunLost');
    expect(lost).toHaveLength(1);
    expect(lost[0]).toMatchObject({ player: KILN, power: POWER, source: silo.id });
    expect([eventVisibleTo(w.world, KILN, lost[0]!), eventVisibleTo(w.world, ARGENT, lost[0]!)]).toEqual([true, false]);
  });
});

describe('the Deep Bore takes a fifth of the health of every ground unit on the line, once per run', () => {
  const hp = (o: { slots: { body?: { health: number } } }): number => o.slots.body!.health;
  const maxHp = (o: { slots: { body?: { maxHealth: number } } }): number => o.slots.body!.maxHealth;
  const hitsOn = (w: U2050World, silo: { id: number }, victim: number) => damaged(w).filter((e) => e.source === silo.id && e.victim === victim);

  it('an enemy Sabre on the line ends with exactly 80% of its health, hit once even though it drives along the line', () => {
    const { w, silo, sabre } = scene();
    expect(maxHp(sabre)).toBe(240); // the Sabre's rule; the expected loss below is hard-coded from it
    press(w, silo);
    w.run(100);
    // drive the Sabre down the line, ahead of the head, then keep it moving for the rest of the run
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [sabre.id], to: { x: 1380, y: 700 } } as never);
    w.run(500);
    const hits = hitsOn(w, silo, sabre.id);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.amount).toBeCloseTo(48, 9);
    expect(hits[0]!.damageType).toBe('unresistable');
    // the Kiln Depots do not shoot it; whatever else hurt it, the bore's share is 48
    expect(hp(sabre)).toBeLessThanOrEqual(240 - 48);
  });

  it('the silo owner\'s own unit on the line is hit too (every unit, own included)', () => {
    const { w, silo } = scene();
    const mine = w.make('u2050.Sabre', KILN, 1200, 700);
    press(w, silo);
    w.run(600);
    expect(hitsOn(w, silo, mine.id)).toHaveLength(1);
    expect(hitsOn(w, silo, mine.id)[0]!.amount).toBeCloseTo(48, 9);
  });

  it('an enemy unit 120 off the line is not hit', () => {
    const { w, silo } = scene();
    const far = w.make('u2050.Sabre', ARGENT, 1100, 820);
    press(w, silo);
    w.run(600);
    expect(hitsOn(w, silo, far.id)).toHaveLength(0);
  });

  it('a unit that stands on the seam only after the head has passed is not hit', () => {
    const { w, silo } = scene();
    const late = w.make('u2050.Sabre', ARGENT, 1000, 400);
    press(w, silo);
    w.run(90 + 150); // head is past x = 1000 by 90 + 100 ticks
    w.world.get(late.id)!.pos.y = 700;
    w.run(400);
    expect(hitsOn(w, silo, late.id)).toHaveLength(0);
  });

  it('a soldier garrisoned in a building on the line takes no direct hit (the building takes the collapse)', () => {
    const { w, silo } = scene();
    const house = w.make('u2050.Blockhouse', ARGENT, 1200, 700);
    const levy = w.make('u2050.Levy', ARGENT, 1200, 730);
    w.world.enqueue({ type: 'enter', player: ARGENT, objects: [levy.id], target: house.id } as never);
    expect(w.until(() => levy.containedBy !== null, 600)).toBe(true);
    press(w, silo);
    w.run(700);
    expect(hitsOn(w, silo, levy.id)).toHaveLength(0);
    expect(hitsOn(w, silo, house.id)).toHaveLength(1);
  });

  it('an aircraft in the air over the line is not hit', () => {
    const { w, silo } = scene();
    const jet = w.make('u2050.Comet', ARGENT, 1100, 700, 150);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [jet.id], to: { x: 1100, y: 700 } } as never);
    w.run(5);
    expect(jet.slots.physics?.isAirborne() === true || jet.layer === 'air').toBe(true);
    press(w, silo);
    w.run(600);
    expect(hitsOn(w, silo, jet.id)).toHaveLength(0);
  });
});

describe('a silo that is disabled during a run', () => {
  it('stops the run: the trail is gone, nothing is collapsed on the line, not even after the silo is enabled again', () => {
    const { w, silo, s1 } = scene();
    press(w, silo);
    w.run(40); // still drilling in (90 ticks): nothing has been touched yet
    expect(trailOf(w)).toBeDefined();
    expect(damaged(w).filter((e) => e.source === silo.id)).toHaveLength(0);
    w.world.setDisabled(silo, 'emp', true);
    w.run(1); // a removal lands at the end of the tick
    expect(trailOf(w)).toBeUndefined();
    w.run(500);
    expect(damaged(w).filter((e) => e.source === silo.id)).toHaveLength(0);
    w.world.setDisabled(silo, 'emp', false);
    w.run(600);
    expect(damaged(w).filter((e) => e.source === silo.id)).toHaveLength(0);
    expect(s1.slots.body!.health).toBe(s1.slots.body!.maxHealth);
    expect(trailOf(w)).toBeUndefined();
  });
});
