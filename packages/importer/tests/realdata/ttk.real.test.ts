// Layer-1 time-to-kill (plan 10.4, WP-C criterion 5): stationary duels in @threat-command/sim between USA and China direct-fire
// vehicles on solar.io's install, against an INDEPENDENT INI oracle (oracle/ttkOracle.ts). Shots to kill must match the
// oracle exactly; the tick of the kill within (projectile flight ticks + 2). Local only; reads the install READ ONLY.
// The ruleset comes from the importer's rules phase (gen.rules/1) through the sim's content compiler and the same
// `withEngineComponents` assembly the CLI and the browser use, so the 78 pairs also prove that unit conversion happens
// once (in the compiler): a second conversion in combat would change the fire schedule and the flight times.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { compileContent, createWorld, flat, rulesetFromFiles, withEngineComponents } from '../../../sim/src';
import type { Component, ComponentFactory, Geometry, SimContent, SimEvent, TemplateDef } from '../../../sim/src';
import { attackStep, combatDataFromContent, createCombat } from '../../../sim/src/combat';
import { fsDirectory, zlibDeflate } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { importPacks } from '../../src/pipeline/importPacks';
import { openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';
import { readTtkOracle, ttkRow } from './oracle/ttkOracle';
import type { TtkOracle } from './oracle/ttkOracle';

defineRealGuard();

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ATTACKERS = ['AmericaTankCrusader', 'AmericaTankPaladin', 'ChinaTankBattleMaster', 'ChinaTankOverlord', 'ChinaTankGattling', 'AmericaVehicleHumvee', 'ChinaVehicleInfernoCannon', 'ChinaVehicleNukeLauncher'];
const VICTIMS = ['AmericaTankCrusader', 'AmericaTankPaladin', 'ChinaTankBattleMaster', 'ChinaTankOverlord', 'AmericaVehicleHumvee', 'ChinaTankGattling', 'ChinaVehicleNukeLauncher', 'ChinaVehicleInfernoCannon', 'AmericaVehicleTomahawk', 'AmericaTankMicrowave'];
const MAX_SHOTS = 400;

const driverTargets = new Map<number, number>();
const driver: ComponentFactory = {
  type: 'test.attacker', phase: 'normal', status: 'ported',
  create(obj): Component {
    return {
      type: 'test.attacker', key: 'attacker',
      update: (ctx) => {
        const tid = driverTargets.get(obj.id);
        const v = tid === undefined ? undefined : ctx.world.get(tid);
        if (v !== undefined) attackStep(obj, { kind: 'object', id: v.id }, v.pos);
        return 1;
      },
      writeHash: () => {},
    };
  },
};

const circle = (g: Geometry): number => (g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius);

describeReal('real data: layer-1 time to kill (Milestone 4 WP-C)', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let oracle: TtkOracle;
  const files: Record<string, { entries: unknown[] }> = {};

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    const data = await openGameData(zh, base, { profile: 'stock' });
    oracle = await readTtkOracle(data.vfs);
    const dec = new TextDecoder();
    await importPacks(data, {
      profile: 'stock', deflate: zlibDeflate, rules: {},
      writer: { async write(path: string, bytes: Uint8Array) { const m = /^zh-rules\/rules\/(objects|weapons|armors|locomotors|gameData)\.json$/.exec(path); if (m) files[m[1] as string] = JSON.parse(dec.decode(bytes)) as { entries: Json[] }; } },
    } as never);
  }, 600_000);
  afterAll(async () => { await zh?.close(); await base?.close(); });

  it('GEN-C-TTK1: >= 30 attacker/victim pairs; shots to kill equal the oracle exactly, kill tick within flight + 2', () => {
    const compiled = compileContent(rulesetFromFiles(files));
    const prepared = withEngineComponents(compiled);
    const objects = new Map((files.objects?.entries as Json[]).map((o) => [o.id as string, o]));
    const weapons = files.weapons?.entries as Json[];
    const combat = combatDataFromContent(prepared);

    // Attackers get the test driver; everything else is the compiled template (bodies, weapons, shell flight configs).
    const templates = new Map<string, TemplateDef>();
    const take = (id: string): TemplateDef => prepared.template(id) as TemplateDef;
    const add = (id: string, withDriver: boolean): void => {
      const t = take(id);
      const key = id + (withDriver ? '#a' : '');
      const components = [...t.components.filter((c) => c.type.startsWith('body.') || c.type === 'weapons' || c.type === 'turrets' || c.type === 'experience'),
        ...(withDriver ? [{ type: 'test.attacker', key: 'attacker', config: {} }] : [])];
      templates.set(key, { ...t, id: key, index: templates.size, layer: 'ground', components });
    };
    for (const a of ATTACKERS) add('zh.' + a, true);
    for (const v of VICTIMS) add('zh.' + v, false);
    // the shells the attackers fire (their compiled dumbProjectile config carries the flight parameters)
    const shells = new Set<string>();
    for (const a of ATTACKERS) {
      const w = oracle.objects.get(a)?.primaryWeapon;
      const wd = weapons.find((x) => x.id === 'zh.' + w);
      if (wd?.projectile) shells.add(wd.projectile as string);
    }
    for (const s of shells) {
      const t = take(s);
      if (!t.components.some((c) => c.type === 'dumbProjectile')) continue;
      templates.set(s, { ...t, index: templates.size, layer: 'air', components: t.components.filter((c) => c.type.startsWith('body.') || c.type === 'dumbProjectile') });
    }
    const content: SimContent = { ...prepared, templates: [...templates.values()], template: (id) => templates.get(id) };
    const shellConfig = (id: string): { firstHeight?: number; secondHeight?: number } =>
      (take(id).components.find((c) => c.type === 'dumbProjectile')?.config ?? {}) as { firstHeight?: number; secondHeight?: number };

    const table: string[] = [];
    let pairs = 0;
    for (const a of ATTACKERS) {
      const att = oracle.objects.get(a);
      const wName = att?.primaryWeapon ?? '';
      const wd = weapons.find((x) => x.id === 'zh.' + wName) as Json;
      if (att === undefined || wd === undefined) continue;
      if (wd.projectile !== null && !templates.has(wd.projectile as string)) continue;
      for (const v of VICTIMS) {
        const vic = oracle.objects.get(v);
        if (vic === undefined || vic.bodyType !== 'ActiveBody') continue;
        const row = ttkRow(oracle, att, vic);
        if (row === null || row.shots > MAX_SHOTS) continue;

        const ga = (objects.get('zh.' + a) as Json).geometry as Geometry;
        const gv = (objects.get('zh.' + v) as Json).geometry as Geometry;
        const dist = circle(ga) + circle(gv) + (wd.range as number) - 5; // just inside range: only a circle-to-circle range test engages from here
        const cs = createCombat(combat);
        driverTargets.clear();
        const world = createWorld({
          seed: 1, content, map: flat(100, 100), players: [{ index: 1, faction: 'x', color: 1, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'y', color: 2 }],
          factories: [...cs.factories, driver],
          services: {
            combat: cs.service,
            partition: bruteForce(),
            terrain: { heightAt: () => 0, normalAt: () => ({ x: 0, y: 0, z: 1 }), isUnderWater: () => false },
          },
        });
        (world.services.partition as unknown as { bind(w: unknown): void }).bind(world);
        cs.service.bind(world);
        const sObj = world.create('zh.' + a + '#a', 1, { x: 100, y: 100, z: 0 }, 0);
        const tObj = world.create('zh.' + v, 2, { x: 100 + dist, y: 100, z: 0 }, Math.PI);
        driverTargets.set(sObj.id, tObj.id);

        let hits = 0;
        let firstFire = -1;
        let deathTick = -1;
        for (let i = 0; i < 6000 && deathTick < 0; i++) {
          const evs: readonly SimEvent[] = world.step().events;
          for (const e of evs) {
            if (e.type === 'weaponFired' && firstFire < 0) firstFire = e.tick;
            if (e.type === 'damaged' && e.victim === tObj.id && e.amount > 0) hits++;
          }
          if ((tObj.slots.body?.health ?? 1) <= 0) deathTick = world.tick;
        }
        pairs++;
        const speed = (wd.projectileSpeed as number) / 30;
        // flight bound from the data alone: the arc is no longer than the chord plus up-and-down by its tallest control height
        const shellCfg = wd.projectile ? shellConfig(wd.projectile as string) : {};
        const lift = Math.max(shellCfg.firstHeight ?? 0, shellCfg.secondHeight ?? 0);
        const flight = Math.ceil((dist + 2 * lift) / speed) + 1;
        const simTicks = deathTick - firstFire;
        table.push(`${a} -> ${v}: oracle ${row.shots} shots, kill shot at +${row.killShotTick}; sim ${hits} hits, dead at +${simTicks} (flight ${flight})`);
        expect(hits, `${a} -> ${v} shots`).toBe(row.shots);
        // A weapon with continuous fire (ContinuousFireOne / Two, `continuousFire.oneShots` below the "never" value) speeds up as it keeps shooting: the Mean and Fast stages are
        // rate-of-fire bonuses of 200 and 300 percent in the stock data, so the real kill comes no later than the oracle's (which fires at the base rate) and no earlier than a
        // third of it. The shots still equal the oracle exactly; the stage arithmetic itself is pinned by tests/combat/continuousFire.test.ts against EA's FiringTracker.
        const cf = wd.continuousFire as { oneShots: number } | undefined;
        if (cf !== undefined && cf.oneShots < 1_000_000) {
          expect(simTicks, `${a} -> ${v} ticks with continuous fire (${simTicks} vs ${row.killShotTick})`).toBeLessThanOrEqual(row.killShotTick + flight + 2);
          expect(simTicks, `${a} -> ${v} ticks with continuous fire (${simTicks} vs ${row.killShotTick})`).toBeGreaterThanOrEqual(Math.floor(row.killShotTick / 3) - flight - 2);
        } else {
          expect(Math.abs(simTicks - row.killShotTick), `${a} -> ${v} ticks (${simTicks} vs ${row.killShotTick})`).toBeLessThanOrEqual(flight + 2);
        }
      }
    }
    // eslint-disable-next-line no-console
    console.log(`TTK table: ${pairs} pairs\n` + table.join('\n'));
    expect(pairs).toBeGreaterThanOrEqual(30);
    expect(pairs).toBe(78); // pinned: a conversion bug that dropped pairs from the table would otherwise pass
  }, 600_000);
});

/** Brute-force partition (the real one is WP-A's; this one only has to answer radius queries for two objects). */
function bruteForce(): Record<string, unknown> {
  let w: { objects(): readonly import('../../../sim/src').SimObject[] } | null = null;
  const sphere = (p: { x: number; y: number; z: number }, o: import('../../../sim/src').SimObject): number => {
    const g = o.geometry;
    const zc = o.pos.z + (g.shape === 'sphere' ? 0 : g.height / 2);
    const r = g.shape === 'sphere' ? g.majorRadius : g.shape === 'cylinder' ? Math.max(g.height / 2, g.majorRadius) : Math.sqrt(g.majorRadius ** 2 + g.minorRadius ** 2 + (g.height / 2) ** 2);
    return Math.max(0, Math.sqrt((o.pos.x - p.x) ** 2 + (o.pos.y - p.y) ** 2 + (zc - p.z) ** 2) - r);
  };
  const inRange = (p: { x: number; y: number; z: number }, radius: number, type: string, filter?: (o: import('../../../sim/src').SimObject) => boolean) =>
    (w?.objects() ?? []).filter((o) => (filter === undefined || filter(o)) && (type === 'boundingSphere3d' ? sphere(p, o) : Math.hypot(o.pos.x - p.x, o.pos.y - p.y)) <= radius);
  return {
    bind: (x: typeof w) => { w = x; }, insert() {}, remove() {}, update() {}, step() {}, visibleTo: () => true, distance: () => 0,
    inRange, closest: (...a: Parameters<typeof inRange>) => inRange(...a)[0] ?? null,
  };
}
