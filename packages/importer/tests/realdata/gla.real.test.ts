// GLA milestone plan section 6 and WP-D acceptance 1 (mutations 22 and 23): the gen.rules/5 import against an independent reading of the raw install (glaOracle.ts and econOracle.ts:
// parseIni, parseScb and readW3d only, never the importer's own mappers). The configs of the 26 GLA module types, the weapon flag `allowAttackGarrisonedBldgs` (the M6b seam bug), the
// tunnel capacity, the nine GLA script kinds, the property ledger (0 unaccounted, 0 unresolved), no empty config on the closure, and `migrate-rules --to 5 --data` of the stock v4 pack equal
// to the fresh gen.rules/5 import byte for byte. Local only; reads the install READ ONLY. Every group asserts how many values it compared, so a loop over nothing cannot pass.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateRulesFile } from '@threat-command/packs';
import type { ComponentV0, FactionEntryV4, ObjectEntryV4, SkirmishAiEntryV3, WeaponEntryV0 } from '@threat-command/packs';
import { SIM_COMPONENT_TYPES_V5 } from '@threat-command/packs/sim';
import { compileContent, isV5Content, rulesetFromFiles } from '@threat-command/sim';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runMigrate } from '../../src/cli';
import type { GameData } from '../../src/contracts';
import { fsDirectory, zlibDeflate } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { importPacks } from '../../src/pipeline/importPacks';
import { openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';
import { readEconOracle, restModel } from './oracle/econOracle';
import type { EconOracle } from './oracle/econOracle';
import { lastField } from './oracle/iniOracle';
import { GLA_AI_KINDS, GLA_FIELDS, declared, framesAsMs, payloadOf, readGlaOracle, ridersOf, spawnPointsOf, wantOf } from './oracle/glaOracle';
import type { GlaOracle } from './oracle/glaOracle';

defineRealGuard();

class Compare {
  count = 0;
  readonly bad: string[] = [];
  eq(what: string, actual: unknown, expected: unknown): void {
    this.count++;
    if (JSON.stringify(actual) !== JSON.stringify(expected)) this.bad.push(`${what}: pack ${JSON.stringify(actual)}, oracle ${JSON.stringify(expected)}`);
  }
  near(what: string, actual: number | undefined, expected: number, tol = 0.001): void {
    this.count++;
    if (actual === undefined || Math.abs(actual - expected) > tol) this.bad.push(`${what}: pack ${actual}, oracle ${expected}`);
  }
  done(): void {
    expect(this.bad.slice(0, 12)).toEqual([]);
  }
}

const lc = (s: string): string => s.toLowerCase();

/** The keys a GLA component leaves in `unmapped` after the v5 mappers: presentation only (sounds, FX lists, voice lines, particle systems), per engine type. */
const PRESENTATION_LEFT: Readonly<Record<string, readonly string[]>> = {
  // `DelayExitInAir` appears once: the Demo battle bus states it twice and the first, superseded line stays verbatim
  'container.transport': ['DelayExitInAir', 'EnterSound', 'ExitSound'],
  'ai.worker': ['SuppliesDepletedVoice'],
  'infiltrate.carBomb': ['FXList'],
  'slowDeath.battleBus': ['FX', 'FXHitGround', 'FXStartUndeath'],
  'grantStealth': ['RadiusParticleSystemName'],
};

describeReal('real data: the gen.rules/5 import against the raw install (GLA milestone WP-D)', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let data: GameData;
  let econ: EconOracle;
  let gla: GlaOracle;
  let objects: ObjectEntryV4[] = [];
  let report: { totals: Record<string, number> } = { totals: {} };
  const v5 = new Map<string, string>();
  const v4 = new Map<string, string>();
  const dirs: string[] = [];
  const dec = new TextDecoder();
  const comps = (type: string): { obj: string; c: ComponentV0 }[] => objects.flatMap((o) => o.components.filter((c) => c.type === type).map((c) => ({ obj: o.id, c })));
  const entries = <E>(kind: string, from = v5): E[] => (JSON.parse(from.get(`rules/${kind}.json`)!) as { entries: E[] }).entries;

  const collect = (into: Map<string, string>) => ({
    async write(path: string, bytes: Uint8Array) {
      if (/^zh-rules\/(rules\/[a-zA-Z]+\.json|provenance\.json)$/.test(path) || path === 'rules-report.json') into.set(path.replace(/^zh-rules\//, ''), dec.decode(bytes));
      else if (path === 'zh-skin/unmapped.json') into.set(path, dec.decode(bytes));
    },
  });

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    data = await openGameData(zh, base, { profile: 'stock' });
    econ = await readEconOracle(data.vfs);
    gla = await readGlaOracle(data.vfs, econ, ZH!);
    const res = await importPacks(data, { profile: 'stock', deflate: zlibDeflate, only: 'rules', rules: { schema: 5 }, writer: collect(v5) });
    report = res.rules!.report as unknown as { totals: Record<string, number> };
    await importPacks(data, { profile: 'stock', deflate: zlibDeflate, only: 'rules', rules: { schema: 4 }, writer: collect(v4) });
    objects = entries<ObjectEntryV4>('objects');
  }, 400_000);
  afterAll(async () => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
    await zh?.close();
    await base?.close();
  });

  const config = (name: string, tag: string): Record<string, unknown> | undefined => objects.find((o) => o.id === `zh.${name}`)?.components.find((x) => x.key === tag)?.config as Record<string, unknown> | undefined;

  it('GEN-D-GLA1: the schema-5 import writes gen.rules/5 (fourteen files, all valid) with 0 unaccounted entries and 0 unresolved references', () => {
    for (const [path, text] of v5) {
      if (!path.startsWith('rules/')) continue;
      const f = JSON.parse(text) as { schema: string };
      expect(f.schema, path).toBe('gen.rules/5');
      expect(validateRulesFile(f as never), path).toMatchObject({ ok: true, errors: [] });
    }
    expect([...v5.keys()].filter((p) => p.startsWith('rules/'))).toHaveLength(14);
    expect(report.totals.propertiesUnaccounted).toBe(0);
    expect(report.totals.refsUnresolved).toBe(0);
    expect(report.totals.moduleTypesWithoutRow).toBe(0);
    expect(report.totals.diagnosticsErrors).toBe(0);
    // the stock v4 import is unchanged by the new mappers: still gen.rules/4
    expect((JSON.parse(v4.get('rules/objects.json')!) as { schema: string }).schema).toBe('gen.rules/4');
  });

  it('GEN-D-GLA2: none of the 26 GLA types has an empty config on the closure, and each occurs in the stock objects (the declared modules are all there)', () => {
    let types = 0;
    let modules = 0;
    for (const type of SIM_COMPONENT_TYPES_V5) {
      const list = comps(type);
      expect(list.length, `${type} occurs in the stock objects`).toBeGreaterThan(0);
      expect(list.filter(({ c }) => Object.keys(c.config).length === 0), `${type} has no empty config`).toEqual([]);
      const spec = GLA_FIELDS[type]!;
      const want = declared(econ, spec.zh).length;
      expect(want, `${type}: the INI declares ${spec.zh}`).toBeGreaterThan(0);
      expect(list.length, `${type}: every declared module is a component (reskins add more)`).toBeGreaterThanOrEqual(want);
      types++;
      modules += list.length;
    }
    expect(types).toBe(26);
    expect(modules).toBe(374);
  });

  it('GEN-D-GLA3: no GLA component leaves a consumed key in `unmapped` (mutation 22): only the presentation keys listed here remain', () => {
    const left = new Map<string, Map<string, number>>();
    const walk = (type: string, items: readonly unknown[], prefix: string): void => {
      for (const e of items) {
        if (typeof e === 'string') {
          const m = left.get(type) ?? new Map<string, number>();
          const k = prefix + e.split(' ')[0];
          m.set(k, (m.get(k) ?? 0) + 1);
          left.set(type, m);
        } else walk(type, (e as { entries: unknown[] }).entries, `${prefix}${(e as { block: string }).block.split(' ')[0]}/`);
      }
    };
    for (const type of SIM_COMPONENT_TYPES_V5) for (const { c } of comps(type)) for (const u of c.unmapped) walk(type, (u as { entries: unknown[] }).entries, '');
    const found = Object.fromEntries([...left].map(([t, m]) => [t, [...m.keys()].sort()]).sort(([a], [b]) => (a! < b! ? -1 : 1)));
    expect(found).toEqual(Object.fromEntries(Object.entries(PRESENTATION_LEFT).sort(([a], [b]) => (a < b ? -1 : 1)).map(([t, k]) => [t, [...k].sort()])));
    // the duplicate `DelayExitInAir` is the one non-presentation line, and it is a superseded duplicate, once
    expect(left.get('container.transport')!.get('DelayExitInAir')).toBe(1);
    expect(left.get('container.transport')!.get('EnterSound')).toBe(6);
  });

  it('GEN-D-GLA4: every single-key field of the 26 types equals the INI value the object declares, and the INI default for a key it does not state', () => {
    const c = new Compare();
    const typesChecked = new Set<string>();
    for (const [type, spec] of Object.entries(GLA_FIELDS)) {
      for (const { name, tag, block } of declared(econ, spec.zh)) {
        const cfg = config(name, tag);
        if (!cfg) continue;
        typesChecked.add(type);
        for (const field of spec.fields) {
          const [key] = field;
          const want = wantOf(block, field);
          const actual = cfg[key];
          // the transport's eight keys are written only when not false / 0 (an absent key reads as false / 0)
          const optional = type === 'container.transport';
          if (optional && (want === false || want === 0)) { c.eq(`${name}/${tag} ${type}.${key} absent`, actual === undefined || actual === want, true); continue; }
          if (typeof want === 'number') c.near(`${name}/${tag} ${type}.${key}`, actual as number | undefined, want, 1e-6);
          else c.eq(`${name}/${tag} ${type}.${key}`, actual, want);
        }
      }
    }
    c.done();
    expect(c.count).toBeGreaterThan(900);
    expect([...typesChecked].sort()).toEqual(Object.keys(GLA_FIELDS).sort());
  });

  it('GEN-D-GLA5: the structured fields - riders, payloads, spawn points, the mob\'s bail time, the kind lists, the die filter - equal the INI', async () => {
    const c = new Compare();
    for (const { name, tag, block } of declared(econ, 'RiderChangeContain')) {
      const cfg = config(name, tag) as { riders: { index: number; template: string; modelCondition: string; weaponSetFlag: string; status: string; commandSet: string | null; locomotorSet: string }[]; initialPayload: unknown; scuttleStatus: string } | undefined;
      if (!cfg) continue;
      const want = ridersOf(block);
      c.eq(`${name} rider count`, cfg.riders.length, want.length);
      expect(want.length, `${name} has riders`).toBeGreaterThan(0);
      cfg.riders.forEach((r, i) => {
        const w = want[i]!;
        c.eq(`${name} rider${w.index}`, [r.index, r.template, lc(r.modelCondition), lc(r.weaponSetFlag), lc(r.status), r.locomotorSet],
          [w.index, `zh.${w.template}`, lc(w.modelCondition), lc(w.weaponSet.replace(/_/g, '')), lc(w.status.replace(/^STATUS_/i, '').replace(/_/g, '')), lc(w.locomotorSet.replace(/^SET_/i, ''))]);
        // a command set that exists is an id, one that does not (the cinematic bike) is no override
        c.eq(`${name} rider${w.index} commandSet`, r.commandSet === null || r.commandSet === `zh.${w.commandSet}`, true);
      });
      const payload = payloadOf(block);
      c.eq(`${name} InitialPayload`, cfg.initialPayload, payload === null ? null : { object: `zh.${payload.object}`, count: payload.count });
      c.eq(`${name} ScuttleStatus`, cfg.scuttleStatus, lc(lastField(block, 'ScuttleStatus')?.values[0] ?? 'TOPPLED'));
    }
    for (const { name, tag, block } of declared(econ, 'MobMemberSlavedUpdate')) {
      const cfg = config(name, tag) as { catchUpCrisisBailTimeMs: number } | undefined;
      if (!cfg) continue;
      c.eq(`${name} CatchUpCrisisBailTime frames as ms`, cfg.catchUpCrisisBailTimeMs, framesAsMs(parseInt(lastField(block, 'CatchUpCrisisBailTime')?.values[0] ?? '999999', 10)));
    }
    for (const { name, tag, block } of declared(econ, 'GrantStealthBehavior')) {
      const cfg = config(name, tag) as { kindOf: string[] } | undefined;
      if (!cfg) continue;
      c.eq(`${name} GrantStealth KindOf`, [...cfg.kindOf].sort(), (lastField(block, 'KindOf')?.values ?? []).map(lc).sort());
    }
    for (const { name, tag, block } of declared(econ, 'DemoTrapUpdate')) {
      const cfg = config(name, tag) as { detonationWeaponSlot: string; proximityModeWeaponSlot: string; manualModeWeaponSlot: string; ignoreTargetTypes: string[] } | undefined;
      if (!cfg) continue;
      const slot = (k: string): string => lc(lastField(block, k)?.values[0] ?? 'PRIMARY');
      c.eq(`${name} DemoTrap slots`, [cfg.detonationWeaponSlot, cfg.proximityModeWeaponSlot, cfg.manualModeWeaponSlot], [slot('DetonationWeaponSlot'), slot('ProximityModeWeaponSlot'), slot('ManualModeWeaponSlot')]);
      c.eq(`${name} DemoTrap IgnoreTargetTypes`, [...cfg.ignoreTargetTypes].sort(), (lastField(block, 'IgnoreTargetTypes')?.values ?? []).map(lc).sort());
    }
    // the stash's and the Stinger Site's spawn points: SpawnPoint01.. in the model the object draws at rest
    let spawn = 0;
    for (const [name, o] of econ.objects) {
      if (o.reskin) continue;
      const mods = o.modules();
      const exit = mods.find((m) => lc(m.type) === 'spawnpointproductionexitupdate');
      if (!exit) continue;
      const cfg = config(name, exit.tag) as { spawnPoints: { x: number; y: number; z: number }[]; spawnPointBoneName: string } | undefined;
      if (!cfg) continue;
      const draw = mods.find((m) => lc(m.type) === 'w3dmodeldraw' || lc(m.type) === 'w3dtruckdraw' || lc(m.type) === 'w3dscriptdraw');
      const model = draw && restModel(draw);
      const want = model ? await spawnPointsOf(data.vfs, model, cfg.spawnPointBoneName) : [];
      c.eq(`${name} spawn point count`, cfg.spawnPoints.length, want.length);
      want.forEach((p, i) => { c.near(`${name} spawn ${i} x`, cfg.spawnPoints[i]?.x, p[0], 1e-3); c.near(`${name} spawn ${i} y`, cfg.spawnPoints[i]?.y, p[1], 1e-3); c.near(`${name} spawn ${i} z`, cfg.spawnPoints[i]?.z, p[2], 1e-3); });
      expect(want.length, `${name} has SpawnPoint bones`).toBeGreaterThan(0);
      spawn++;
    }
    expect(spawn).toBeGreaterThanOrEqual(3);
    c.done();
    expect(c.count).toBeGreaterThan(200);
  });

  it('GEN-D-GLA6: the weapons that state AllowAttackGarrisonedBldgs carry it as a native boolean and keep nothing in `unmapped` (mutation 23); no other weapon has the key', () => {
    const weapons = entries<WeaponEntryV0>('weapons');
    const want = gla.garrisonAttack;
    expect(want.size).toBe(17);
    const c = new Compare();
    for (const [name, value] of want) c.eq(`${name} allowAttackGarrisonedBldgs`, weapons.find((w) => w.id === `zh.${name}`)?.allowAttackGarrisonedBldgs, value);
    c.done();
    const have = weapons.filter((w) => 'allowAttackGarrisonedBldgs' in w).map((w) => w.id.slice(3)).sort();
    expect(have).toEqual([...want.keys()].sort());
    expect(weapons.filter((w) => JSON.stringify(w.unmapped).includes('AllowAttackGarrisonedBldgs'))).toEqual([]);
    // the stock v4 pack kept all 17 in `unmapped`, which is the bug
    expect(entries<WeaponEntryV0>('weapons', v4).filter((w) => JSON.stringify(w.unmapped).includes('AllowAttackGarrisonedBldgs'))).toHaveLength(17);
    // the five weapons the plan names are in the set, true
    for (const n of ['ToxinTruckGun', 'DragonTankFlameWeapon', 'RangerFlashBangGrenadeWeapon', 'Chem_TunnelNetworkGunBeta', 'GC_Slth_GLAJarmenKellRifle']) expect(want.get(n), n).toBe(true);
  });

  it('GEN-D-GLA7: gameData.maxTunnelCapacity is the INI value (10) and the row left `unmapped`', () => {
    const gd = entries<{ maxTunnelCapacity: number; unmapped: unknown[] }>('gameData')[0]!;
    expect(gla.maxTunnelCapacity).toBe(10);
    expect(gd.maxTunnelCapacity).toBe(gla.maxTunnelCapacity);
    expect(JSON.stringify(gd.unmapped)).not.toMatch(/MaxTunnelCapacity/);
    expect(JSON.stringify(entries<{ unmapped: unknown[] }>('gameData', v4)[0]!.unmapped)).toMatch(/MaxTunnelCapacity/);
  });

  it('GEN-D-GLA8: the 12 skirmish AI plans compile every GLA script kind: the unsupported ledger is empty, and each of the nine kinds occurs as often as the scripts call it', () => {
    const ai = entries<SkirmishAiEntryV3>('skirmishAi');
    expect(ai).toHaveLength(12);
    for (const e of ai) expect(e.unsupported, `${e.id} unsupported ledger`).toEqual([]);
    // the v4 compile did not know them: every GLA plan listed all nine
    for (const e of entries<SkirmishAiEntryV3>('skirmishAi', v4).filter((x) => /GLA/.test(x.id))) expect(e.unsupported.length, `${e.id} at v4`).toBe(9);
    const engineOf: Record<string, string> = {
      AI_PLAYER_BUILD_TYPE_NEAREST_TEAM: 'aiBuildTypeNearestTeam', PLAYER_COMPLETED_SPECIAL_POWER: 'playerCompletedSpecialPower', PLAYER_TRIGGERED_SPECIAL_POWER: 'playerTriggeredSpecialPower',
      SET_RANDOM_MSEC_TIMER: 'setRandomMsecTimer', SET_RANDOM_TIMER: 'setRandomTimer', TEAM_ENTERED_AREA_ENTIRELY: 'teamEnteredAreaEntirely', TEAM_GUARD_IN_TUNNEL_NETWORK: 'teamGuardInTunnelNetwork',
      TEAM_INCREASE_PRIORITY: 'teamIncreasePriority', TEAM_SOME_HAVE_OBJECT_STATUS: 'teamSomeHaveObjectStatus',
    };
    const got = new Map<string, number>();
    const glaIds = new Set(entries<FactionEntryV4>('factions').filter((f) => /GLA/.test(f.id)).map((f) => f.id));
    expect(glaIds.size).toBe(4);
    for (const e of ai.filter((x) => glaIds.has(x.id))) {
      for (const s of e.scripts) for (const step of [...s.when.flat(), ...s.then, ...s.otherwise]) got.set(step.kind, (got.get(step.kind) ?? 0) + 1);
    }
    expect(gla.glaLists).toHaveLength(4);
    let compared = 0;
    for (const kind of GLA_AI_KINDS) {
      const want = gla.glaCalls.get(kind) ?? 0;
      expect(want, `${kind} is called by the GLA scripts`).toBeGreaterThan(0);
      expect(got.get(engineOf[kind]!) ?? 0, kind).toBe(want);
      compared++;
    }
    expect(compared).toBe(9);
    // no step of any plan is `unsupported`
    expect(got.get('unsupported') ?? 0).toBe(0);
  });

  it('GEN-D-GLA10: the sim compiles the pack as gen.rules/5 content (so the GLA factories switch on) and the 17 weapons reach it with `native.allowAttackGarrisonedBldgs`, the tunnel capacity with the game data', () => {
    const files: Record<string, { entries: unknown[] }> = {};
    for (const [path, text] of v5) if (path.startsWith('rules/')) files[path.slice(6, -5)] = JSON.parse(text) as { entries: unknown[] };
    const content = compileContent(rulesetFromFiles(files));
    expect(isV5Content(content)).toBe(true);
    const want = gla.garrisonAttack;
    let compared = 0;
    for (const [name, value] of want) {
      expect((content.weapons!.get(`zh.${name}`)!.native as { allowAttackGarrisonedBldgs?: boolean }).allowAttackGarrisonedBldgs, name).toBe(value);
      compared++;
    }
    expect(compared).toBe(17);
    // a weapon that does not state the key has none (the Ranger's rifle is not one of the 17)
    expect((content.weapons!.get('zh.RangerAdvancedCombatRifle')!.native as { allowAttackGarrisonedBldgs?: boolean }).allowAttackGarrisonedBldgs).toBeUndefined();
    expect(content.gameData.maxTunnelCapacity).toBe(10);
  });

  it('GEN-D-GLA9: migrate-rules --to 5 --data of the stock v4 pack equals the fresh gen.rules/5 import, file by file, byte for byte (rules, provenance and the skin leftovers)', async () => {
    const inDir = mkdtempSync(join(tmpdir(), 'gen-gla-v4-'));
    const outDir = mkdtempSync(join(tmpdir(), 'gen-gla-v5-'));
    dirs.push(inDir, outDir);
    mkdirSync(join(inDir, 'zh-rules', 'rules'), { recursive: true });
    mkdirSync(join(inDir, 'zh-skin'), { recursive: true });
    for (const [path, text] of v4) {
      if (path.startsWith('rules/') || path === 'provenance.json') writeFileSync(join(inDir, 'zh-rules', path), text);
      else if (path === 'zh-skin/unmapped.json') writeFileSync(join(inDir, path), text);
    }
    const log: string[] = [];
    expect(await runMigrate({ in: inDir, out: outDir, data: ZH!, base: BASE!, profile: 'stock', language: null, to: 5 }, (l) => log.push(l))).toBe(0);
    let compared = 0;
    for (const [path, text] of v5) {
      if (!path.startsWith('rules/') && path !== 'provenance.json') continue;
      expect(readFileSync(join(outDir, 'zh-rules', path), 'utf8') === text, `${path} migrated equals fresh`).toBe(true);
      compared++;
    }
    expect(compared).toBe(15);
    expect(readFileSync(join(outDir, 'zh-skin', 'unmapped.json'), 'utf8') === v5.get('zh-skin/unmapped.json'), 'skin leftovers migrated equals fresh').toBe(true);
    expect(log.join('\n')).not.toMatch(/no --data/);

    // without --data the migration still runs, writes valid gen.rules/5 and says what it lacks; only the spawn points and the AI differ from the fresh import
    const bareDir = mkdtempSync(join(tmpdir(), 'gen-gla-v5-bare-'));
    dirs.push(bareDir);
    const bareLog: string[] = [];
    expect(await runMigrate({ in: inDir, out: bareDir, data: null, base: null, profile: 'stock', language: null, to: 5 }, (l) => bareLog.push(l))).toBe(0);
    expect(bareLog.join('\n')).toMatch(/no --data/);
    const differing: string[] = [];
    for (const [path, text] of v5) {
      if (!path.startsWith('rules/')) continue;
      if (readFileSync(join(bareDir, 'zh-rules', path), 'utf8') !== text) differing.push(path);
    }
    expect(differing.sort()).toEqual(['rules/objects.json', 'rules/skirmishAi.json']);
  }, 400_000);
});
