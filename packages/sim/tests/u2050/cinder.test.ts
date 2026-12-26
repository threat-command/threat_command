// 2050 Kiln generals, slice K10 (docs/plans/2050-generals-kiln-build.md): the Cinder, a bomber whose line run lays a strip of burning ground, and Firestorm's burning ground (the Brand's flame and the
// Ember's shell leave a Kiln fire field only under `u2050.Upgrade_GeneralFirestorm`). On the committed 2050 rules; the Firestorm upgrade is added by the test (K12 builds the general), the rest is as shipped.
// Numbers written out: a field lives 8 s (240 ticks) and burns 4 every 500 ms within 25; the Cinder drops 20 bombs along a drawn line; a Brand leaves a field once in 10 shots (a shot is 4 ticks, so at
// most one in 40 ticks, never two inside a second); an Ember leaves one per shell.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FIRESTORM = 'u2050.Upgrade_GeneralFirestorm';
const FIELD = 'u2050.Field_KilnBurnField';
const RUN = 'u2050.Ability_CinderLineRun';

type Entry = Record<string, unknown> & { id: string };
type Weapon = Entry & { range: number; delayBetweenShotsMs: { min: number }; clipSize: number; damage: { type: string; primary: number }; fireOcl?: string; projectileDetonationOcl?: string; fireOclEveryShots?: number; fireOclAtVictim?: boolean };
type Obj = Entry & { buildable?: string; kinds: string[]; weaponSets: { conditions: string[]; weapons: { slot: string; ref: string }[] }[]; components: { type: string; config: Record<string, unknown> }[] };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];

/** A world whose Kiln player owns the Firestorm general's upgrade (`firestorm: false`: a Standard Kiln). */
function world(firestorm: boolean): U2050World {
  const g = u2050World(1, (files) => {
    entries(files, 'upgrades').push({ id: FIRESTORM, label: FIRESTORM, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, unmapped: [] });
  });
  if (firestorm) g.world.services.economy.addPlayerUpgrade(KILN, FIRESTORM);
  return g;
}

/** Runs `ticks`, noting the tick each fire field first appears and where. */
function watchFields(g: U2050World, ticks: number): { tick: number; x: number; y: number; owner: number }[] {
  const seen = new Set<number>();
  const out: { tick: number; x: number; y: number; owner: number }[] = [];
  for (let i = 0; i < ticks; i++) {
    g.run(1);
    for (const o of g.world.objects()) {
      if (o.template.id !== FIELD || seen.has(o.id)) continue;
      seen.add(o.id);
      out.push({ tick: g.world.tick, x: o.pos.x, y: o.pos.y, owner: o.owner });
    }
  }
  return out;
}
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const alive = (g: U2050World, o: SimObject): boolean => g.world.objects().includes(o);

describe('the Cinder and the burning ground in the rules', () => {
  it('is a Kiln aircraft (a Firestorm card unit) with a line run of 20 fire bombs, its bombs leave a Kiln fire field where they land, and a Standard Brand and Ember carry no such weapon in their base set', () => {
    const f = loadU2050Files();
    const objects = entries(f, 'objects') as Obj[];
    const weapons = entries(f, 'weapons') as Weapon[];
    const cinder = objects.find((o) => o.id === 'u2050.Cinder')!;
    expect(cinder.buildable).toBe('yes'); // K12: Firestorm's card unit, shown
    expect(cinder.kinds).toContain('aircraft');
    const run = cinder.components.filter((c) => c.type === 'lineRun');
    expect(run).toHaveLength(1);
    expect([run[0]!.config['bombs'], run[0]!.config['slot']]).toEqual([20, 'secondary']);
    const bomb = weapons.find((w) => w.id === 'u2050.Weapon_CinderLineRun')!;
    expect([bomb.clipSize, bomb.fireOcl, bomb.fireOclAtVictim, bomb.damage.type]).toEqual([20, 'u2050.OCL_KilnBurnFieldList', true, 'flame']);
    const brand = objects.find((o) => o.id === 'u2050.Brand')!;
    const base = brand.weaponSets.find((s) => s.conditions.length === 0)!;
    const burning = brand.weaponSets.find((s) => s.conditions.includes('playerUpgrade'))!;
    expect([base.weapons[0]!.ref, burning.weapons[0]!.ref]).toEqual(['u2050.Weapon_Flamer', 'u2050.Weapon_BrandBurningGround']);
    const flame = weapons.find((w) => w.id === 'u2050.Weapon_BrandBurningGround')!;
    expect([flame.fireOclEveryShots, flame.fireOclAtVictim, flame.fireOcl]).toEqual([10, true, 'u2050.OCL_KilnBurnFieldList']);
    expect(weapons.find((w) => w.id === 'u2050.Weapon_Flamer')!.fireOcl).toBeUndefined();
    const ember = objects.find((o) => o.id === 'u2050.Ember')!;
    expect(ember.weaponSets.find((s) => s.conditions.includes('playerUpgrade'))!.weapons[0]!.ref).toBe('u2050.Weapon_EmberBurningGround');
    expect(weapons.find((w) => w.id === 'u2050.Weapon_EmberBurningGround')!.projectileDetonationOcl).toBe('u2050.OCL_KilnBurnFieldList');
    expect(weapons.find((w) => w.id === 'u2050.Weapon_Artillery')!.projectileDetonationOcl).toBeUndefined();
  });
});

describe('the Cinder line run', () => {
  it('flies a 400 line and leaves 20 fire fields along it, one every 21 units; an enemy on the line burns and one 100 off it is untouched', () => {
    const g = world(false);
    const cinder = g.make('u2050.Cinder', KILN, 300, 1000);
    const on = g.make('u2050.Levy', ARGENT, 1200, 1000);
    const off = g.make('u2050.Levy', ARGENT, 1200, 1100);
    on.slots.body!.health = 1e6;
    on.slots.body!.maxHealth = 1e6;
    g.run(60);
    const before = hp(on);
    g.world.enqueue({ type: 'specialPower', player: KILN, objects: [cinder.id], power: RUN, pos: { x: 1000, y: 1000 }, to: { x: 1400, y: 1000 } } as never);
    const fields = watchFields(g, 600);
    expect(g.events.filter((e) => e.type === 'commandRejected')).toHaveLength(0);
    expect(fields).toHaveLength(20);
    fields.forEach((f, i) => {
      expect(Math.hypot(f.x - (1000 + (i * 400) / 19), f.y - 1000), `field ${i}`).toBeLessThan(10);
      expect(f.owner).toBe(KILN);
    });
    expect(hp(on)).toBeLessThan(before);
    expect(hp(off)).toBe(off.slots.body!.maxHealth);
  });

  it('a field is gone after 8 seconds', () => {
    const g = world(false);
    const cinder = g.make('u2050.Cinder', KILN, 300, 1000);
    g.run(60);
    g.world.enqueue({ type: 'specialPower', player: KILN, objects: [cinder.id], power: RUN, pos: { x: 1000, y: 1000 }, to: { x: 1100, y: 1000 } } as never);
    const fields = watchFields(g, 400);
    expect(fields).toHaveLength(20);
    const last = fields[fields.length - 1]!.tick;
    g.run(240 + 30 - (g.world.tick - last));
    expect(g.world.objects().filter((o) => o.template.id === FIELD)).toHaveLength(0);
  });
});

describe('Firestorm: the Brand and the Ember leave burning ground', () => {
  const brandRun = (firestorm: boolean) => {
    const g = world(firestorm);
    const brand = g.make('u2050.Brand', KILN, 500, 500);
    const foe = g.make('u2050.Depot', ARGENT, 540, 500);
    foe.slots.body!.health = 1e9;
    foe.slots.body!.maxHealth = 1e9;
    g.world.enqueue({ type: 'attackObject', player: KILN, objects: [brand.id], target: foe.id } as never);
    const fields = watchFields(g, 300);
    const shots = g.events.filter((e) => e.type === 'weaponFired' && (e as { source: number }).source === brand.id).length;
    return { g, fields, shots, foe, brand };
  };

  it('a Standard Brand shoots and leaves no field', () => {
    const { fields, shots } = brandRun(false);
    expect(shots).toBeGreaterThan(40);
    expect(fields).toHaveLength(0);
  });

  it('a Firestorm Brand leaves a field at its target on its first shot and then at most one a second, about one in every ten shots', () => {
    const { fields, shots } = brandRun(true);
    expect(shots).toBeGreaterThan(40);
    expect(fields.length).toBeGreaterThanOrEqual(2);
    expect(fields.length).toBeLessThanOrEqual(Math.ceil(shots / 10));
    for (const f of fields) expect([f.owner, Math.round(f.x)]).toEqual([KILN, 540]); // where the flame lands, not at the Brand (500)
    for (let i = 1; i < fields.length; i++) expect(fields[i]!.tick - fields[i - 1]!.tick, `gap ${i}`).toBeGreaterThanOrEqual(30);
  });

  const emberRun = (firestorm: boolean) => {
    const g = world(firestorm);
    const ember = g.make('u2050.Ember', KILN, 500, 500);
    const foe = g.make('u2050.Depot', ARGENT, 650, 500);
    foe.slots.body!.health = 1e9;
    foe.slots.body!.maxHealth = 1e9;
    g.world.enqueue({ type: 'attackObject', player: KILN, objects: [ember.id], target: foe.id } as never);
    const fields = watchFields(g, 500);
    const shells = g.events.filter((e) => e.type === 'weaponFired' && (e as { source: number }).source === ember.id).length;
    return { fields, shells, foe };
  };

  it('a Standard Ember leaves no field', () => {
    const { fields, shells } = emberRun(false);
    expect(shells).toBeGreaterThanOrEqual(3);
    expect(fields).toHaveLength(0);
  });

  it('a Firestorm Ember leaves one field per shell, where the shell lands', () => {
    const { fields, shells } = emberRun(true);
    expect(shells).toBeGreaterThanOrEqual(3);
    expect(fields.length).toBeGreaterThanOrEqual(shells - 1); // the last shell may still be in the air
    expect(fields.length).toBeLessThanOrEqual(shells);
    for (const f of fields) expect(Math.hypot(f.x - 650, f.y - 500)).toBeLessThan(40);
  });

  it('the burning ground hurts an enemy standing in it after the Brand is gone', () => {
    const { g, fields, brand } = brandRun(true);
    expect(fields.length).toBeGreaterThan(0);
    g.world.destroy(brand.id);
    const levy = g.make('u2050.Levy', ARGENT, fields[fields.length - 1]!.x, fields[fields.length - 1]!.y);
    levy.slots.body!.health = 1e6;
    levy.slots.body!.maxHealth = 1e6;
    expect(alive(g, levy)).toBe(true);
    const before = hp(levy);
    g.run(30);
    expect(hp(levy)).toBeLessThan(before);
  });
});
