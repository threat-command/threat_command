// `computeShields` (vision/index.ts) visits `shieldCandidates(world)`: the objects that carry one of the component types its four lookups (`superweaponSight`, `strikeCirclesOf`, `baseShieldOf`,
// `shieldBreakerOf`) read, taken from the world's per-component lists, instead of every object. That is the same loop only while the list is exactly those objects, in id order, none twice, and while
// no component that declares a strike is missing from it. This file pins that on the committed 2050 rules, through objects being made, handed to another player and removed.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { neutronMissileOf, particleUplinkOf } from '../../src';
import { bodyOf } from '../../src/combat/slots';
import { inFlightForPower } from '../../src/power/creator';
import { baseShieldOf, shieldBreakerOf } from '../../src/vision/baseShield';
import { SHIELD_SCAN_TYPES, shieldCandidates } from '../../src/vision';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const ids = (list: readonly SimObject[]): number[] => list.map((o) => o.id);
const EYE = 'u2050.TestBreakerEye'; // no 2050 object carries a shield breaker; this is a Sabre with the part (the same copy tests/vision/baseShield.test.ts makes)
const withBreaker = (files: RulesFiles): void => {
  const objects = files['objects']!.entries as { id: string; components: unknown[] }[];
  const sabre = objects.find((o) => o.id === 'u2050.Sabre')!;
  objects.push({ ...structuredClone(sabre), id: EYE, components: [...structuredClone(sabre.components), { key: 'shieldBreaker', type: 'shieldBreaker', config: { scope: 'area' }, unmapped: [] }] });
};
const hasStrikeMethod = (o: SimObject): boolean => o.components.some((c) => typeof (c as { strikeSight?: unknown }).strikeSight === 'function');
/** Objects any of the four lookups can answer for: the shield, the breaker, a component with a `strikeSight()` method, the Particle Uplink, the Neutron Missile, a power's missile in flight. */
const answers = (o: SimObject): boolean =>
  baseShieldOf(o) !== undefined || shieldBreakerOf(o) !== undefined || hasStrikeMethod(o) || particleUplinkOf(o) !== undefined || neutronMissileOf(o) !== undefined || inFlightForPower(o);

describe('the objects computeShields visits', () => {
  it('are the objects of the table that carry one of the scanned component types, in id order, as objects are made, change hands and are removed; none the lookups answer for is left out', () => {
    const w = u2050World(1, withBreaker);
    const walked = (): number[] => ids(w.world.objects().filter((o) => o.components.some((c) => SHIELD_SCAN_TYPES.includes(c.type))));
    const listed = (): number[] => ids(shieldCandidates(w.world));
    const check = (): void => {
      expect(listed()).toEqual(walked());
      for (const o of w.world.objects()) if (answers(o)) expect(listed(), `${o.template.id} ${o.id} answers a lookup`).toContain(o.id);
    };
    expect(listed()).toEqual([]);
    expect(walked()).toEqual([]);

    const hub = w.make('u2050.CommandHub', 1, 1500, 1500); // base shield
    w.make('u2050.Longbow', 2, 60, 100); // carries none of the types, between others that do
    const eye = w.make(EYE, 2, 1500, 1700); // shield breaker
    const silo = w.make('u2050.FusionSilo', 1, 100, 100); // bore
    const swarm = w.make('u2050.DroneCloudSwarm', 2, 1500, 1300); // strikeSight and death.powerCompletion on one object: listed once
    w.make('u2050.Sabre', 3, 200, 200);
    const bunker = w.make('u2050.CommandBunker', 3, 2500, 2500); // a second base shield
    w.run(2);
    expect(listed()).toEqual([hub.id, eye.id, silo.id, swarm.id, bunker.id]);
    expect(swarm.components.filter((c) => SHIELD_SCAN_TYPES.includes(c.type)).map((c) => c.type).sort()).toEqual(['death.powerCompletion', 'strikeSight']);
    expect(silo.components.some((c) => c.type === 'bore')).toBe(true);
    check();

    expect(w.world.changeOwner(hub, 2, 'capture')).toBe(true);
    expect(w.world.changeOwner(eye, 3, 'capture')).toBe(true);
    expect(listed()).toEqual([hub.id, eye.id, silo.id, swarm.id, bunker.id]);
    check();

    bodyOf(eye)!.kill(null);
    expect(w.until(() => w.world.get(eye.id) === undefined, 600)).toBe(true);
    expect(listed()).not.toContain(eye.id);
    expect(listed()).toContain(hub.id);
    check();

    const late = w.make('u2050.CommandHub', 3, 2000, 2000); // made after another was removed: still in id order
    w.run(1);
    expect(listed()).toContain(late.id);
    expect(Math.max(...listed())).toBe(late.id);
    check();
  });

  it('are every object, in the world\'s own order, when the world keeps no lists', () => {
    const w = u2050World(1);
    w.make('u2050.CommandHub', 1, 1500, 1500);
    w.make('u2050.Longbow', 2, 60, 100);
    w.make('u2050.CommandBunker', 3, 2500, 2500);
    w.run(1);
    const all = w.world.objects();
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(shieldCandidates({ objects: () => all })).toBe(all);
    expect(shieldCandidates({})).toEqual([]);
    expect(shieldCandidates(w.world).length).toBeLessThan(all.length);
  });

  it('include the carriers of the two superweapon parts no 2050 template has (nothing above would notice their types gone from the list)', () => {
    expect(SHIELD_SCAN_TYPES).toContain('particleUplinkCannon');
    expect(SHIELD_SCAN_TYPES).toContain('neutronMissile');
  });
});

describe('a declared strike is any component with a strikeSight() method', () => {
  it('and every such component of the 2050 content, made as the real sim makes it, has a type the loop reads', () => {
    const w = u2050World(1);
    const templates = (loadU2050Files()['objects']!.entries as { id: string }[]).map((e) => e.id);
    const found = new Set<string>();
    for (const id of templates) {
      let o: SimObject;
      try { o = w.world.create(id, 3, { x: 1000, y: 1000, z: 0 }, 0); } catch { continue; } // a template the world cannot place on its own is not what is under test
      for (const c of o.components) if (typeof (c as { strikeSight?: unknown }).strikeSight === 'function') found.add(c.type);
    }
    expect([...found].sort()).toEqual(['bore', 'strikeSight']); // both exist in the content, so this is not an empty loop
    for (const t of found) expect(SHIELD_SCAN_TYPES, `component type ${t} declares a strike but the loop does not read its list`).toContain(t);
  });

  it('and every class in the sim source that has such a method sets a type the loop reads (a new one cannot be missed silently)', () => {
    const root = fileURLToPath(new URL('../../src', import.meta.url));
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const f = join(dir, name);
        if (statSync(f).isDirectory()) walk(f);
        else if (f.endsWith('.ts')) files.push(f);
      }
    };
    walk(root);
    const classes: Array<{ name: string; type: string | null }> = [];
    for (const f of files) {
      const parts = readFileSync(f, 'utf8').split(/^(?=(?:export )?(?:abstract )?class \w)/m);
      for (const part of parts) {
        const name = /^(?:export )?(?:abstract )?class (\w+)/.exec(part)?.[1];
        if (name === undefined || !/^\s+(?:readonly )?strikeSight\s*\(/m.test(part)) continue;
        classes.push({ name, type: /\btype\s*=\s*'([^']+)'/.exec(part)?.[1] ?? null });
      }
    }
    const names = classes.map((c) => c.name);
    expect(names).toContain('StrikeSight'); // the scan finds the two known classes, so it is not passing on nothing
    expect(names).toContain('Bore');
    for (const c of classes) {
      expect(c.type, `class ${c.name} has a strikeSight() method but no literal \`type = '...'\` the scan can read`).not.toBeNull();
      expect(SHIELD_SCAN_TYPES, `class ${c.name} (type ${c.type}) declares a strike but the loop does not read its list`).toContain(c.type);
    }
  });
});
