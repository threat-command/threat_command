// Kiln fire fields (docs/plans/2050-generals-kiln-build.md K3, combat/kilnFire.ts) on the committed 2050 rules. The field is the Slag helper rebuilt as the library's `kilnFireField` munition builds it
// (a 4 s lifetime, a periodic burn of 6 damage in radius 40 every 0.5 s that hurts enemies only, plus `kilnFire`). Kiln is player 2; Argent (player 1) is its enemy. Every expected number is written out.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { heatOf } from '../../src/combat/heat';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FIELD = 'test.Field_KilnFire';
const UPGRADE = 'test.Upgrade_KilnFire';
type Entry = Record<string, any> & { id: string };

/** The rules with the test field and, when `factors` is given, a player upgrade that names them. */
function rules(factors?: Record<string, number>, kilnFire = true): (files: RulesFiles) => void {
  return (files) => {
    const objects = files['objects']!.entries as Entry[];
    const field = JSON.parse(JSON.stringify(objects.find((o) => o.id === 'u2050.Field_Slag'))) as Entry;
    field.id = FIELD;
    field['components'] = field['components'].filter((c: Entry) => c['key'] !== 'slowField');
    field['components'].find((c: Entry) => c['key'] === 'lifetime')!['config'] = { minLifetimeMs: 4000, maxLifetimeMs: 4000 };
    if (kilnFire) field['components'].push({ key: 'kilnFire', type: 'kilnFire', config: { durationFactor: 'fire.duration', radiusFactor: 'fire.radius', friendlyHeatFactor: 'fire.friendlyHeat' }, unmapped: [] });
    objects.push(field);
    if (factors !== undefined) {
      (files['upgrades']!.entries as Entry[]).push({ id: UPGRADE, label: UPGRADE, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, playerEffects: { factors }, unmapped: [] });
    }
  };
}

function scene(factors?: Record<string, number>, kilnFire = true) {
  const g = u2050World(1, rules(factors, kilnFire));
  if (factors !== undefined) g.world.services.economy.addPlayerUpgrade(KILN, UPGRADE);
  const field = g.make(FIELD, KILN, 150, 150);
  return { g, field };
}
const hp = (g: U2050World, o: SimObject): number => g.world.get(o.id)?.slots.body?.health ?? 0;
/** The tick the field is gone, or -1 if it still stands after `max` ticks. */
function endsAt(s: ReturnType<typeof scene>, max: number): number {
  for (let t = 1; t <= max; t++) {
    s.g.run(1);
    if (s.g.world.get(s.field.id) === undefined) return t;
  }
  return -1;
}

describe('kilnFire: fire.duration', () => {
  it('a field with no factor lives its 4 seconds (the plain field)', () => {
    expect(endsAt(scene(), 400)).toBe(120);
  });
  it('under fire.duration 2 the field lives twice as long, and a field with no kilnFire component is unchanged by it', () => {
    expect(endsAt(scene({ 'fire.duration': 2 }), 400)).toBe(240);
    expect(endsAt(scene({ 'fire.duration': 2 }, false), 400)).toBe(120);
  });
  it('fire.duration 3 gives 12 seconds from a 4 second field', () => {
    const s = scene({ 'fire.duration': 3 });
    expect(endsAt(s, 600)).toBe(360);
  });
});

describe('kilnFire: fire.radius', () => {
  const foe = (s: ReturnType<typeof scene>) => s.g.make('u2050.Depot', ARGENT, 250, 150); // 100 from the field: a Depot is hit out to 90 by the plain radius 40 (its own size counts) and out to 100 or more by radius 50
  it('an enemy just outside the plain field reach is untouched by it and hit under fire.radius 1.25', () => {
    const plain = scene();
    const f1 = foe(plain);
    const full = hp(plain.g, f1);
    expect(full).toBeGreaterThan(0);
    plain.g.run(60);
    expect(hp(plain.g, f1)).toBe(full);
    const wide = scene({ 'fire.radius': 1.25 });
    const f2 = foe(wide);
    wide.g.run(60);
    expect(hp(wide.g, f2)).toBeLessThan(full);
  });
});

describe('kilnFire: fire.friendlyHeat', () => {
  it('under fire.friendlyHeat 1 an own Ram inside gains heat (pulse damage 6 each 15 ticks) and loses no health; with no factor it gains none', () => {
    const none = scene();
    const ram0 = none.g.make('u2050.Ram', KILN, 160, 150);
    none.g.run(40);
    expect(heatOf(none.g.world.get(ram0.id)!)!.heat).toBe(0);

    const s = scene({ 'fire.friendlyHeat': 1 });
    const ram = s.g.make('u2050.Ram', KILN, 160, 150);
    const full = hp(s.g, ram);
    s.g.run(40); // pulses at ticks 0, 15, 30: three pulses of 6
    expect(heatOf(s.g.world.get(ram.id)!)!.heat).toBeCloseTo(18, 9);
    expect(hp(s.g, ram)).toBe(full);
  });
  it('feeds only the field owner: an enemy Ram inside the field gets no heat from it, and a Ram outside the radius none', () => {
    const s = scene({ 'fire.friendlyHeat': 1 });
    const foe = s.g.make('u2050.Ram', ARGENT, 160, 150);
    const far = s.g.make('u2050.Ram', KILN, 300 - 1, 150 + 100);
    s.g.run(40);
    expect(heatOf(s.g.world.get(foe.id)!)!.heat).toBe(0);
    expect(heatOf(s.g.world.get(far.id)!)!.heat).toBe(0);
  });
  it('a factor of 0 adds nothing', () => {
    const s = scene({ 'fire.friendlyHeat': 0 });
    const ram = s.g.make('u2050.Ram', KILN, 160, 150);
    s.g.run(40);
    expect(heatOf(s.g.world.get(ram.id)!)!.heat).toBe(0);
  });
});
