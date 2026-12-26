// solar.io's report "units walk away under fire", rules half (art track: no vehicle carried a `turrets` config): twelve 2050 vehicles and the Stratos — the one aircraft, intended (solar.io's ruling 3) —
// carry a `main` turret slot, so the turret, not the hull, aims the gun. The list, turn rates, controlled slots and pitch are written out here (assignments.json `turret`); `allowsPitch` is true
// exactly where the shipped model has a BARREL node under its TURRET (muzzles.json `follow: BARREL`: the Dart, Rattler and Skitter have a TURRET only). Reads the COMMITTED pack and the
// toolchain's own output: both must say it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO, entriesOf, toolchain } from './helpers';

type Any = Record<string, any>;

const committed = (JSON.parse(readFileSync(join(REPO, 'content/packs/u2050-rules/rules/objects.json'), 'utf8')) as { entries: Any[] }).entries;
/** A unit drawn on another's model (art-scale.json `artOf`: the Crucible on the Anvil's) takes that model's muzzles. */
const artOf = (JSON.parse(readFileSync(join(REPO, 'tools/content/art-scale.json'), 'utf8')) as { artOf: Record<string, string> }).artOf;
const muzzles = (JSON.parse(readFileSync(join(REPO, 'tools/content/muzzles.json'), 'utf8')) as { models: Record<string, { muzzles: { follow: string }[] }> }).models;

/** The AI component that holds an object's turret list (the Pyre's is its deploy module, which replaces `ai`). */
const aiOf = (o: Any): Any | undefined => (o['components'] as Any[]).find((c) => String(c['type']).startsWith('ai.') && Array.isArray(c['config']?.turrets));
const turretsOf = (o: Any): Any[] => aiOf(o)?.config.turrets ?? [];

/** id: [turn rate deg/s, controlled slots, allowsPitch] */
const VEHICLES: Record<string, [number, string[], boolean]> = {
  'u2050.Sabre': [180, ['primary'], true],
  'u2050.Anvil': [120, ['primary'], true],
  'u2050.Crucible': [120, ['primary'], true],
  'u2050.Vigil': [120, ['primary'], true],
  'u2050.Dart': [240, ['primary'], false],
  'u2050.Rattler': [240, ['primary'], false],
  'u2050.Ram': [180, ['primary'], true],
  'u2050.Ember': [180, ['primary'], true],
  'u2050.Lumen': [180, ['primary'], true],
  'u2050.Magpie': [180, ['primary'], true],
  'u2050.Skitter': [240, ['primary'], false],
  'u2050.Brand': [180, ['primary'], true],
  'u2050.Thresher': [180, ['primary', 'secondary'], true],
  'u2050.Heap': [120, ['primary'], true], // generals-fray F8: the Heap's scrap cannon turret (a heavy tank, like the Anvil), the thirteenth
};
/** The Stratos is the one aircraft with a turret, intended (solar.io's ruling 3): its `ai.jet` main slot turns at 240 deg/s, controls its one primary gun, and pitches on the model's BARREL. */
const AIRCRAFT: Record<string, [number, string[], boolean]> = {
  'u2050.Stratos': [240, ['primary'], true],
};
const TURRETED = { ...VEHICLES, ...AIRCRAFT };
const STRUCTURES = ['u2050.Interceptor', 'u2050.RailBattery', 'u2050.RotaryTurret', 'u2050.Sentinel'];
/** O4: the two armed capturable map structures aim their gun on a `main` turret at their own rates and sweep (assignments.json `turret`). */
const OBJECTIVES: Record<string, [number, string[], boolean]> = {
  'u2050.obj.MisfireCannon': [60, ['primary'], false],
  'u2050.obj.DroneTower': [180, ['primary'], false],
};

describe.each([
  ['the committed pack', () => committed],
  ['the toolchain output', () => entriesOf(toolchain().built, 'objects') as Any[]],
])('%s', (_name, entries) => {
  it('exactly the thirteen vehicles, the Stratos (the one aircraft), the four defence structures and the two armed map structures carry a turret, and nothing else does', () => {
    const withTurret = entries().filter((o) => turretsOf(o).length > 0).map((o) => String(o['id'])).sort();
    expect(withTurret).toEqual([...Object.keys(TURRETED), ...STRUCTURES, ...Object.keys(OBJECTIVES)].sort());
    expect(Object.keys(VEHICLES)).toHaveLength(14);
    expect(Object.keys(AIRCRAFT)).toHaveLength(1);
    expect(Object.keys(OBJECTIVES)).toHaveLength(2);
  });

  it('each turreted vehicle, and the Stratos, has one `main` slot with its weight class turn rate, the slots its muzzle rides, the default recentre delay and no sweep', () => {
    for (const [id, [rate, slots, pitch]] of Object.entries(TURRETED)) {
      const turrets = turretsOf(entries().find((o) => o['id'] === id)!);
      expect(turrets, id).toHaveLength(1);
      expect(turrets[0], id).toMatchObject({
        slot: 'main', turnRateDegPerSec: rate, controlledSlots: slots, allowsPitch: pitch, recenterMs: 2000, naturalYawDeg: 0,
        fireAngleSweepDeg: { primary: 0, secondary: 0, tertiary: 0 }, idleScan: { minAngleDeg: 0, maxAngleDeg: 0, minIntervalMs: 0, maxIntervalMs: 0 }, firesWhileTurning: false,
      });
    }
  });

  it('the two armed map structures have one `main` turret at their own rate and an 8-degree sweep', () => {
    for (const [id, [rate, slots, pitch]] of Object.entries(OBJECTIVES)) {
      const turrets = turretsOf(entries().find((o) => o['id'] === id)!);
      expect(turrets, id).toHaveLength(1);
      expect(turrets[0], id).toMatchObject({
        slot: 'main', turnRateDegPerSec: rate, controlledSlots: slots, allowsPitch: pitch, recenterMs: 0, naturalYawDeg: 0,
        fireAngleSweepDeg: { primary: 8, secondary: 0, tertiary: 0 }, idleScan: { minAngleDeg: 0, maxAngleDeg: 0, minIntervalMs: 0, maxIntervalMs: 0 }, firesWhileTurning: false,
      });
      const o = entries().find((x) => x['id'] === id)!;
      const armed = new Set((o['weaponSets'] as Any[]).flatMap((s) => (s['weapons'] as Any[]).map((w) => String(w['slot']))));
      for (const s of slots) expect(armed.has(s), `${id} ${s}`).toBe(true);
    }
  });

  it('allowsPitch is true exactly where the model\'s muzzle rides a BARREL node, and every controlled slot is a slot the unit arms', () => {
    for (const [id, [, slots, pitch]] of Object.entries(TURRETED)) {
      const follows = muzzles[artOf[id] ?? id]!.muzzles.map((m) => m.follow);
      expect(pitch, id).toBe(follows.every((f) => f === 'BARREL'));
      expect(follows.every((f) => f === 'BARREL' || f === 'TURRET'), id).toBe(true);
      const o = entries().find((x) => x['id'] === id)!;
      const armed = new Set((o['weaponSets'] as Any[]).flatMap((s) => (s['weapons'] as Any[]).map((w) => String(w['slot']))));
      for (const s of slots) expect(armed.has(s), `${id} ${s}`).toBe(true);
    }
  });

  it('the Hail, the Pyre and the other hull-fixed guns have no turret slot; the Stratos is the one aircraft that does', () => {
    for (const id of ['u2050.Hail', 'u2050.Pyre', 'u2050.Longbow', 'u2050.Sling', 'u2050.Mire', 'u2050.Mandate', 'u2050.Hush', 'u2050.Static', 'u2050.Shrike', 'u2050.Mantis']) {
      const o = entries().find((x) => x['id'] === id);
      expect(o, id).toBeDefined();
      expect(turretsOf(o!), id).toEqual([]);
    }
  });
});
