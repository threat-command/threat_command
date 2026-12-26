// Milestone 7 WP-C: the Forge bridge against the real Zero Hour data (plan AC5.1 to AC5.3, section 10.1 and 10.3). Local only; reads the
// install READ ONLY (the stock `INIZH.big.stock.bak`, the same file Forge reads) and never writes it.
//
//   GEN_ZH_DATA     the install (required, as for every real-data test)
//   GEN_GENERALS_DATA  the base Generals install (default <GEN_ZH_DATA>/ZH_Generals); with the ZH install it is the full-install import the index is compared against
//   GEN_FORGE_DB    OPTIONAL: a COPY of Forge's SQLite database (never the live file): real profiles and attribute rows
//   GEN_FORGE_REPO  OPTIONAL: Forge's checkout (read only): its real export planner writes the INI the equivalence test compares to
//   GEN_FORGE_INIZH OPTIONAL: Forge's `source_files/INIZH.big`, which must be byte-identical to the stock file (plan F16)
//
// The two optional groups skip when their variable is unset (also under GEN_REAL_REQUIRED=1: they need Forge, which is not part of this repo).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildVfs, memorySource } from '@threat-command/formats';
import { bigBytes } from '@threat-command/formats/testing';
import { hasConfigDescriptor, stableJson } from '@threat-command/packs';
import type { RulesDocs } from '@threat-command/packs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BRIDGE_RULES_SCHEMA_MAJOR, forgeProfileToOverlay, referenceIndexFromArchive, referenceIndexFromRuleset } from '../../src/forge';
import type { ForgeChange, ForgeProfileInput, ReferenceIndex } from '../../src/forge';
import { rulesDocsFromArchive } from '../../src/forge/references';
import { moduleRow } from '../../src/rules/moduleMap';
import { buildRuleset } from '../../src/rules/buildRuleset';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';
import { fsDirectory } from '../../src/node';
import { openGameData } from '../../src/source/openGameData';
import { appliedRules, overlayProblems, resolvedObjects } from '../forge/resolve';
import { BASE, ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

const FORGE_DB = process.env.GEN_FORGE_DB;
const FORGE_REPO = process.env.GEN_FORGE_REPO;
const FORGE_INIZH = process.env.GEN_FORGE_INIZH;
const STOCK_NAME = 'INIZH.big.stock.bak';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const utf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Where two JSON values first differ, for a failure message that says what changed. */
function firstDiff(a: unknown, b: unknown, path: string): string {
  if (JSON.stringify(a) === JSON.stringify(b)) return '';
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = firstDiff((a as Obj)[k], (b as Obj)[k], `${path}.${k}`);
      if (d !== '') return d;
    }
  }
  return `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
}

let stock: Uint8Array;
let docs: RulesDocs;
let index: ReferenceIndex;
let resolvedStock: Map<string, unknown>;

describeReal('forge bridge on the stock install', () => {
  beforeAll(async () => {
    stock = new Uint8Array(readFileSync(join(ZH!, STOCK_NAME)));
    docs = await rulesDocsFromArchive(stock);
    index = referenceIndexFromRuleset(docs);
    resolvedStock = resolvedObjects(docs);
  }, 120_000);

  describe('the reference index', () => {
    it('the rules import runs on INIZH.big alone: no base archives, no error, no unresolved reference', async () => {
      const vfs = await buildVfs([{ name: 'INIZH.big', source: memorySource(stock) }]);
      const build = buildRuleset(await loadRulesSource(vfs, moduleRow), { text: null, modules: moduleRow, generator: { name: 'test', version: '0' } });
      expect(vfs.archives).toEqual(['INIZH.big']);
      expect(build.report.totals['objects']).toBe(2114);
      expect(build.report.totals['weapons']).toBe(363);
      expect(build.report.totals['locomotors']).toBe(182);
      expect(build.report.totals['armors']).toBe(53);
      expect(build.report.totals['refsUnresolved']).toBe(0);
      expect(build.report.totals['diagnosticsErrors']).toBe(0);
      expect(build.report.totals['propertiesUnaccounted']).toBe(0);
    });

    it('the index of INIZH.big alone equals the index of the full-install import, for every weapon, armour and locomotor', async () => {
      // The oracle is built here from the install (what `threat-command import --profile stock` runs: every archive, the base game under the expansion), NOT
      // read from a pack under /tmp: a pack is only as current as the importer that wrote it, and the old default (gen.rules/0, written before
      // the component mappers) differed from this index in 118 weapons, all of them a reference that was `unmapped` text then and a typed field now.
      const zh = fsDirectory(ZH!);
      const base = fsDirectory(BASE!);
      try {
        const data = await openGameData(zh, base, { profile: 'stock' });
        expect(data.vfs.archives.length, 'the full install has more archives than INIZH.big').toBeGreaterThan(1);
        const build = buildRuleset(await loadRulesSource(data.vfs, moduleRow), { text: null, modules: moduleRow, generator: { name: 'test', version: '0' } });
        const full: Record<string, { schema: string; entries: readonly unknown[] }> = {};
        for (const [kind, file] of build.files) full[kind] = { schema: file.schema, entries: file.entries };
        const oracle = referenceIndexFromRuleset(full);
        let compared = 0;
        for (const kind of ['weapons', 'armors', 'locomotors'] as const) {
          expect(Object.keys(index[kind]).length).toBe(Object.keys(oracle[kind]).length);
          for (const [id, uses] of Object.entries(oracle[kind])) {
            expect(index[kind][id], `${kind} ${id}`).toEqual(uses);
            compared++;
          }
        }
        expect(compared).toBe(363 + 53 + 182);
      } finally {
        await zh.close();
        await base.close();
      }
    }, 300_000);

    it('the stock facts the plan rests on: 218 weapons are named in sets, 141 have more than one user, the Crusader gun has 7, the Tomahawk 5', () => {
      const objectsOf = (id: string): Set<string> => new Set((index.weapons[id] ?? []).filter((u) => u.via === 'weaponSet').map((u) => (u.via === 'other' ? '' : u.object)));
      const inSets = Object.keys(index.weapons).filter((id) => objectsOf(id).size > 0);
      expect(inSets.length).toBe(218);
      expect(inSets.filter((id) => objectsOf(id).size > 1).length).toBe(141);
      for (const o of ['zh.AmericaTankCrusader', 'zh.GLALightTank', 'zh.SupW_AmericaTankCrusader']) expect(objectsOf('zh.CrusaderTankGun').has(o), o).toBe(true);
      expect(objectsOf('zh.CrusaderTankGun').size).toBe(7);
      expect(objectsOf('zh.TomahawkMissileWeapon').size).toBe(5);
      expect((index.weapons['zh.TomahawkMissileWeapon'] ?? []).some((u) => u.via === 'other')).toBe(false);
    });

    it('a weapon with a non-weapon-set reference exists and is flagged (the death, object-creation and module uses)', () => {
      const withOther = Object.entries(index.weapons).filter(([, uses]) => uses.some((u) => u.via === 'other'));
      expect(withOther.length).toBeGreaterThan(50);
      expect(index.weapons['zh.AnthraxBombWeapon']?.some((u) => u.via === 'other')).toBe(true);
    });

    it('the index is the same on a second run (deterministic bytes)', async () => {
      expect(JSON.stringify(await referenceIndexFromArchive(stock))).toBe(JSON.stringify(index));
    });
  });

  describe('Forge reads the stock file (plan F16)', () => {
    it.skipIf(!FORGE_INIZH)('Forge\'s source_files/INIZH.big is byte-identical to INIZH.big.stock.bak', () => {
      const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
      expect(sha(new Uint8Array(readFileSync(FORGE_INIZH!)))).toBe(sha(stock));
    });
  });

  // stride 1 edits every object (shared definitions are patched in place almost everywhere); 3 and 7 edit a scattering of them, so most
  // shared definitions have users that were NOT edited and the clone rule has to clone
  describe.each([1, 3, 7])('AC5.3 over the whole stock ruleset: a Forge-style edit of every kind on every %ith object', (stride) => {
    let changes: ForgeChange[];
    let overlay: ReturnType<typeof forgeProfileToOverlay>;
    let after: Map<string, unknown>;

    beforeAll(() => {
      changes = [];
      const put = (objectName: string, attribute: string, context: string, value: number): void => {
        changes.push({ objectName, attribute, iniKey: attribute, context, value: String(value), defaultValue: null });
      };
      const weapons = new Map((docs['weapons']!.entries as Obj[]).map((e) => [e['id'] as string, e]));
      const locomotors = new Map((docs['locomotors']!.entries as Obj[]).map((e) => [e['id'] as string, e]));
      (docs['objects']!.entries as Obj[]).forEach((o, n) => {
        if (n % stride !== 0) return;
        const name = (o['id'] as string).slice(3);
        if (o['cost'].money > 0) put(name, 'buildCost', 'object', o['cost'].money + 13);
        put(name, 'visionRange', 'object', o['vision'].range + 7);
        // the hive and undead bodies have no config descriptor in the engine, so the real applier refuses a patch on them: the bridge reports those (below)
        const body = (o['components'] as Obj[]).find((c) => String(c['type']).startsWith('body.') && hasConfigDescriptor(String(c['type'])) && typeof c['config']?.maxHealth === 'number');
        if (body) put(name, 'maxHealth', `body:ActiveBody:${body['key']}`, body['config'].maxHealth + 5);
        const primary = (o['weaponSets'] as Obj[]).find((s) => s['key'] === '')?.['weapons'].find((w: Obj) => w['slot'] === 'primary');
        if (primary) {
          const w = weapons.get(primary['ref'])!;
          const ctx = `weapon:${(primary['ref'] as string).slice(3)}:PRIMARY:Conditions=None`;
          put(name, 'attackRange', ctx, w['range'] + 11);
          put(name, 'primaryDamage', ctx, w['damage'].primary + 3);
          put(name, 'delayBetweenShots', ctx, w['delayBetweenShotsMs'].min + 100);
        }
        const normal = (o['locomotorSets'] as Obj[]).find((s) => s['set'] === 'normal');
        if (normal && normal['refs'].length > 0) {
          const first = normal['refs'][0] as string;
          put(name, 'speed', `locomotor:${first.slice(3)}:SET_NORMAL`, locomotors.get(first)!['speed'] + 2);
        }
      });
      overlay = forgeProfileToOverlay({ id: 'bulk', name: 'bulk stock edit', changes, exportedAt: '2026-10-19T00:00:00Z' }, index);
      after = resolvedObjects(appliedRules(docs, [overlay.overlay]));
    }, 120_000);

    it('a body with no config descriptor (hive, undead) is a reported skip, never a patch the applier would refuse', () => {
      const odd = (docs['objects']!.entries as Obj[]).find((o) => (o['components'] as Obj[]).some((c) => c['type'] === 'body.hive' && typeof c['config']?.maxHealth === 'number'));
      expect(odd).toBeDefined();
      const key = (odd!['components'] as Obj[]).find((c) => c['type'] === 'body.hive')!['key'];
      const r = forgeProfileToOverlay({ id: 'odd', name: 'hive body', exportedAt: '2026-10-19T00:00:00Z', changes: [{ objectName: (odd!['id'] as string).slice(3), attribute: 'maxHealth', iniKey: 'maxHealth', context: `body:HiveStructureBody:${key}`, value: '999', defaultValue: null }] }, index);
      expect(r.report.mapped).toBe(0);
      expect(r.report.skipped).toEqual([expect.objectContaining({ reason: expect.stringContaining('body.hive') })]);
      expect(r.overlay.patches).toEqual([]);
    });

    it('the export is a structurally valid overlay that the real applier accepts (no dangling ref)', () => {
      expect(changes.length).toBeGreaterThan(6723 / stride - 100);
      expect(overlayProblems(overlay.overlay)).toEqual([]);
      expect(overlay.overlay.targets).toEqual({ pack: 'zh-rules', schema: `^${BRIDGE_RULES_SCHEMA_MAJOR}` });
    });

    it('nothing is dropped: every change is a patch or a reported skip', () => {
      const r = overlay.report;
      expect(r.mapped + r.skipped.length).toBe(changes.length);
      // the context is built from the engine's own data, so nothing should be unplaceable
      expect(r.skipped).toEqual([]);
      expect(r.shared.length + r.cloned.length).toBeGreaterThan(100);
      if (stride > 1) expect(r.cloned.length).toBeGreaterThan(100);
    });

    it('every edited (object, attribute) resolves to Forge\'s value and every other value of every object is unchanged', () => {
      const skipped = new Set(overlay.report.skipped.map((s) => `${s.objectName}\u0000${s.attribute}`));
      const expected = new Map<string, Obj>([...resolvedStock].map(([id, v]) => [id, structuredClone(v) as Obj]));
      let checked = 0;
      for (const c of changes) {
        if (skipped.has(`${c.objectName}\u0000${c.attribute}`)) continue;
        const o = expected.get(`zh.${c.objectName}`)!;
        const value = Number(c.value);
        switch (c.attribute) {
          case 'buildCost': o['cost'].money = value; break;
          case 'visionRange': o['vision'].range = value; break;
          case 'maxHealth': o['components'].find((x: Obj) => c.context.endsWith(`:${x['key']}`)).config.maxHealth = value; break;
          case 'attackRange': o['weaponSets'].find((s: Obj) => s.key === '').weapons.find((w: Obj) => w.slot === 'primary').ref.range = value; break;
          case 'primaryDamage': o['weaponSets'].find((s: Obj) => s.key === '').weapons.find((w: Obj) => w.slot === 'primary').ref.damage.primary = value; break;
          case 'delayBetweenShots': {
            const ref = o['weaponSets'].find((s: Obj) => s.key === '').weapons.find((w: Obj) => w.slot === 'primary').ref;
            ref.delayBetweenShotsMs.min = value; ref.delayBetweenShotsMs.max = value;
            break;
          }
          case 'speed': for (const r of o['locomotorSets'].find((s: Obj) => s.set === 'normal').refs) r.speed = value; break;
          default: throw new Error(`unplanned attribute ${c.attribute}`);
        }
        checked++;
      }
      expect(checked).toBe(overlay.report.mapped);
      const different = [...after].filter(([id, v]) => JSON.stringify(v) !== JSON.stringify(expected.get(id))).map(([id, v]) => `${id}: ${firstDiff(v, expected.get(id), '')}`);
      expect(different.slice(0, 8)).toEqual([]);
      expect(different).toEqual([]);
      expect(after.size).toBe(2114);
    });

    it('a weapon changed on every user of one profile is patched once when nothing else references it, and cloned when something does', () => {
      const tomahawk = Object.fromEntries(['zh.AirF_AmericaVehicleTomahawk', 'zh.AmericaVehicleTomahawk', 'zh.Boss_VehicleTomahawk', 'zh.Lazr_AmericaVehicleTomahawk', 'zh.SupW_AmericaVehicleTomahawk']
        .map((id) => [id, id.slice(3)]));
      const make = (weapon: string, users: string[]): ForgeChange[] => users.map((o) => ({
        objectName: o, attribute: 'attackRange', iniKey: 'AttackRange', context: `weapon:${weapon}:PRIMARY:Conditions=None`, value: '402.5', defaultValue: null,
      }));
      const shared = forgeProfileToOverlay({ id: 't', name: 'tomahawk', changes: make('TomahawkMissileWeapon', Object.values(tomahawk)), exportedAt: '2026-10-19T00:00:00Z' }, index);
      expect(shared.overlay.patches).toEqual([{ op: 'set', kind: 'weapons', entry: 'zh.TomahawkMissileWeapon', path: 'range', value: 402.5 }]);
      const one = forgeProfileToOverlay({ id: 't', name: 'tomahawk', changes: make('TomahawkMissileWeapon', ['AmericaVehicleTomahawk']), exportedAt: '2026-10-19T00:00:00Z' }, index);
      expect(one.report.cloned).toEqual(['ov.TomahawkMissileWeapon_MOD_AmericaVehicleTomahawk']);
      expect(one.overlay.patches[0]).toEqual({ op: 'clone', kind: 'weapons', entry: 'ov.TomahawkMissileWeapon_MOD_AmericaVehicleTomahawk', from: 'zh.TomahawkMissileWeapon' });
      const crusader = forgeProfileToOverlay({ id: 'c', name: 'crusader', changes: make('CrusaderTankGun', ['AmericaTankCrusader']), exportedAt: '2026-10-19T00:00:00Z' }, index);
      expect(crusader.report.cloned).toEqual(['ov.CrusaderTankGun_MOD_AmericaTankCrusader']);
      const afterCrusader = resolvedObjects(appliedRules(docs, [crusader.overlay]));
      expect(JSON.stringify(afterCrusader.get('zh.GLALightTank'))).toBe(JSON.stringify(resolvedStock.get('zh.GLALightTank')));
    });
  });

  describe('the committed Forge sample overlay', () => {
    // three Forge edits of the Crusader: its cost (an object change), its health (a body change) and its gun's rate of fire (a shared weapon, so a clone)
    const SAMPLE: ForgeProfileInput = {
      id: 'm7-sample', name: 'M7 Forge sample', description: 'Crusader: cost 675, health 600, gun fires every 1500 ms', exportedAt: '2026-10-19T21:00:00Z',
      changes: [
        { objectName: 'AmericaTankCrusader', attribute: 'buildCost', iniKey: 'BuildCost', context: 'object', value: '675', defaultValue: '900' },
        { objectName: 'AmericaTankCrusader', attribute: 'maxHealth', iniKey: 'MaxHealth', context: 'body:ActiveBody:ModuleTag_02', value: '600', defaultValue: '480' },
        { objectName: 'AmericaTankCrusader', attribute: 'delayBetweenShots', iniKey: 'DelayBetweenShots', context: 'weapon:CrusaderTankGun:PRIMARY:Conditions=None', value: '1500', defaultValue: '2000' },
      ],
    };
    const SAMPLE_FILE = join(__dirname, '../../../../content/overlays/m7-forge-sample.json');

    it('content/overlays/m7-forge-sample.json is what the bridge writes for its three sample edits (UPDATE_FORGE_SAMPLE=1 rewrites it)', () => {
      const { overlay } = forgeProfileToOverlay(SAMPLE, index);
      if (process.env['UPDATE_FORGE_SAMPLE'] === '1') writeFileSync(SAMPLE_FILE, stableJson(overlay));
      expect(readFileSync(SAMPLE_FILE, 'utf8')).toBe(stableJson(overlay));
      expect(overlayProblems(overlay)).toEqual([]);
    });

    it('applied, the sample sets the Crusader\'s cost, health and gun interval and leaves the GLA Light Tank\'s gun alone', () => {
      const { overlay } = forgeProfileToOverlay(SAMPLE, index);
      const after = resolvedObjects(appliedRules(docs, [overlay]));
      const crusader = after.get('zh.AmericaTankCrusader') as Obj;
      expect(crusader['cost'].money).toBe(675);
      expect(crusader['components'].find((c: Obj) => c.key === 'ModuleTag_02').config.maxHealth).toBe(600);
      expect(crusader['weaponSets'].find((s: Obj) => s.key === '').weapons[0].ref.delayBetweenShotsMs).toEqual({ min: 1500, max: 1500 });
      expect(JSON.stringify(after.get('zh.GLALightTank'))).toBe(JSON.stringify(resolvedStock.get('zh.GLALightTank')));
    });
  });
});

// ── Forge's own data and Forge's own export planner ───────────────────────────────────────────────────────────────────────────
interface Row {
  unitId: string; objectName: string; unitObjectFile: string; attribute: string; value: string; defaultValue: string | null;
  sourceFile: string; sourceLine: number | null; sourceContext: string; createdAt: string;
}
const camelToPascal = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const DEPENDENTS = ['shroudClearingRange', 'speedDamaged', 'turnRateDamaged', 'accelerationDamaged'];

async function openForgeDb() {
  const { DatabaseSync } = await import('node:sqlite');
  return new DatabaseSync(FORGE_DB!, { readOnly: true });
}

/** One profile's changes joined to Forge's attribute rows, the latest edit of each (unit, attribute) last. */
function profileRows(db: Awaited<ReturnType<typeof openForgeDb>>, profileId: string): Row[] {
  const rows = db.prepare(`
    SELECT pc.unit_id AS unitId, u.object_name AS objectName, u.source_file AS unitObjectFile, pc.attribute AS attribute, pc.value AS value,
           ua.default_value AS defaultValue, ua.source_file AS sourceFile, ua.source_line AS sourceLine, ua.source_context AS sourceContext, pc.created_at AS createdAt
      FROM profile_changes pc JOIN units u ON u.id = pc.unit_id
      JOIN unit_attributes ua ON ua.unit_id = pc.unit_id AND ua.attribute = pc.attribute
     WHERE pc.profile_id = ? AND ua.source_context IS NOT NULL ORDER BY pc.created_at, pc.rowid`).all(profileId) as unknown as Row[];
  const latest = new Map<string, Row>();
  for (const r of rows) latest.set(`${r.unitId}\u0000${r.attribute}`, r);
  return [...latest.values()];
}

const toChange = (r: Row): ForgeChange => ({
  objectName: r.objectName, attribute: r.attribute, iniKey: camelToPascal(r.attribute), context: r.sourceContext, value: r.value, defaultValue: r.defaultValue,
});

describe.skipIf(!FORGE_DB)('Forge\'s real database (a copy: GEN_FORGE_DB)', () => {
  let profiles: { id: string; name: string; description: string | null }[];
  let db: Awaited<ReturnType<typeof openForgeDb>>;
  let stockDocs: RulesDocs;
  let stockIndex: ReferenceIndex;
  beforeAll(async () => {
    db = await openForgeDb();
    profiles = db.prepare('SELECT id, name, description FROM profiles ORDER BY id').all() as typeof profiles;
    const bytes = new Uint8Array(readFileSync(join(ZH!, STOCK_NAME)));
    stockDocs = await rulesDocsFromArchive(bytes);
    stockIndex = referenceIndexFromRuleset(stockDocs);
  }, 120_000);
  afterAll(() => db?.close());

  const unsetFor = (rows: Row[]): { objectName: string; attribute: string }[] => {
    const have = new Set((db.prepare('SELECT unit_id, attribute FROM unit_attributes WHERE attribute IN (?, ?, ?, ?)').all(...DEPENDENTS) as { unit_id: string; attribute: string }[]).map((r) => `${r.unit_id}\u0000${r.attribute}`));
    const out: { objectName: string; attribute: string }[] = [];
    for (const r of rows) {
      const dependent = ({ visionRange: 'shroudClearingRange', speed: 'speedDamaged', turnRate: 'turnRateDamaged', acceleration: 'accelerationDamaged' } as Record<string, string>)[r.attribute];
      if (dependent !== undefined && !have.has(`${r.unitId}\u0000${dependent}`)) out.push({ objectName: r.objectName, attribute: dependent });
    }
    return out;
  };
  const profileInput = (p: { id: string; name: string; description: string | null }, rows: Row[]): ForgeProfileInput => ({
    id: p.id, name: p.name, description: p.description, changes: rows.map(toChange), unset: unsetFor(rows), exportedAt: '2026-10-19T00:00:00Z',
  });

  it('every real profile exports a structurally valid overlay that applies, and nothing it changes is lost or invented', () => {
    let exported = 0;
    for (const p of profiles) {
      const rows = profileRows(db, p.id);
      const { overlay, report } = forgeProfileToOverlay(profileInput(p, rows), stockIndex);
      expect(overlayProblems(overlay), p.name).toEqual([]);
      appliedRules(stockDocs, [overlay]);          // throws on an unknown entry, field, item or a dangling reference
      expect(report.mapped + report.skipped.length, p.name).toBe(rows.length);
      exported++;
    }
    expect(exported).toBe(profiles.length);
    expect(exported).toBeGreaterThanOrEqual(3);
  });

  describe.skipIf(!FORGE_REPO || !existsSync(join(FORGE_REPO ?? '', 'packages/extractor/dist/index.js')))('equivalence with the INI Forge\'s own planner writes (GEN_FORGE_REPO)', () => {
    type Planner = {
      buildExportPlanV2(changes: unknown[], ctx: unknown): { objectFilePatches: unknown[]; locomotorClones: unknown[]; locomotorEdits: unknown[]; skipped: unknown[] };
      findReskinChildren(texts: Iterable<string>): Map<string, string[]>;
      executePlanV2(input: { plan: unknown; fileLoader(path: string): string | null; onWarn?(m: string): void }): { fileContents: Map<string, string> };
    };
    let planner: Planner;
    let files: Map<string, Uint8Array>;      // archive path -> bytes
    beforeAll(async () => {
      planner = await import(pathToFileURL(join(FORGE_REPO!, 'packages/extractor/dist/index.js')).href) as Planner;
      const vfs = await buildVfs([{ name: 'INIZH.big', source: memorySource(new Uint8Array(readFileSync(join(ZH!, STOCK_NAME)))) }]);
      files = new Map();
      for (const f of vfs.list('')) files.set(f.path, await vfs.read(f.key));
    }, 120_000);

    /** Forge writes `Data/INI/...` and bare `Weapon.ini` / `Locomotor.ini`; the VFS lists `Data/INI/...`. */
    const archivePath = (rel: string): string => (rel.includes('/') ? rel : `Data/INI/${rel}`);
    const lookup = (rel: string): string | null => {
      const want = archivePath(rel).toLowerCase();
      for (const [p, bytes] of files) if (p.toLowerCase() === want) return new TextDecoder().decode(bytes);
      return null;
    };

    for (const name of ['pre-multi-locomotor-fix-restored', 'a_america_fix_attempt1', 'diag-pre-minimal-test']) {
      it(`profile "${name}": overlay and Forge's INI give the same data for every object the profile edits, and the overlay touches nothing else`, async () => {
        const p = profiles.find((x) => x.name === name);
        if (!p) return;                            // another Forge database: nothing to compare
        const all = profileRows(db, p.id);
        // Forge's planner covers the default weapon set and SET_NORMAL, and (since the locomotor mirror) every locomotor of the set. It leaves a unit's
        // locomotor edit out when other objects reskin the unit (they would inherit it), so those rows are compared on neither side.
        const reskinChildren = planner.findReskinChildren([...files].filter(([path]) => /^Data\/INI\/Object\//i.test(path)).map(([, bytes]) => new TextDecoder().decode(bytes)));
        const covered = all.filter((r) => {
          if (r.sourceContext.startsWith('weapon:')) return r.sourceContext.endsWith('Conditions=None');
          if (r.sourceContext.startsWith('locomotor:')) return r.sourceContext.endsWith(':SET_NORMAL') && !reskinChildren.has(r.objectName);
          return true;
        });
        // Rows the bridge reports as having no engine field (a real database holds a `speed` row in the object context for structures, and the hive and undead
        // bodies have no editable config) are compared on neither side; the bridge's report names every one of them.
        const refused = new Set(forgeProfileToOverlay(profileInput(p, covered), stockIndex).report.skipped.map((x) => `${x.objectName}\u0000${x.attribute}`));
        const toChanges = (list: Row[]): unknown[] => list.map((r) => ({
          unitId: r.unitId, unitObjectName: r.objectName, unitObjectFile: r.unitObjectFile, attribute: r.attribute, iniKey: camelToPascal(r.attribute),
          currentValue: r.value, defaultValue: r.defaultValue, sourceFile: r.sourceFile, sourceLine: r.sourceLine, sourceContext: r.sourceContext,
        }));
        // ... and so are the rows Forge's planner reports as having no source line (a value the unit inherits: there is no line to rewrite)
        const noLine = new Set(planner.buildExportPlanV2(toChanges(covered), {}).skipped.map((x) => `${(x as { unitId: string }).unitId}\u0000${(x as { attribute: string }).attribute}`));
        const rows = covered.filter((r) => !refused.has(`${r.objectName}\u0000${r.attribute}`) && !noLine.has(`${r.unitId}\u0000${r.attribute}`));
        const heldRows = db.prepare('SELECT unit_id AS unitId, condition, locomotor_name AS locomotorName FROM unit_locomotors ORDER BY locomotor_name, unit_id, condition').all() as { unitId: string; condition: string; locomotorName: string }[];
        const locomotorUsers = new Map<string, { unitId: string; condition: string }[]>();
        const unitLocomotors = new Map<string, { condition: string; locomotorName: string }[]>();
        for (const h of heldRows) {
          locomotorUsers.set(h.locomotorName, [...(locomotorUsers.get(h.locomotorName) ?? []), { unitId: h.unitId, condition: h.condition }]);
          unitLocomotors.set(h.unitId, [...(unitLocomotors.get(h.unitId) ?? []), { condition: h.condition, locomotorName: h.locomotorName }]);
        }
        const input = profileInput(p, rows);
        const { overlay } = forgeProfileToOverlay(input, stockIndex);
        const viaOverlay = resolvedObjects(appliedRules(stockDocs, [overlay]));

        const plan = planner.buildExportPlanV2(rows.map((r) => ({
          unitId: r.unitId, unitObjectName: r.objectName, unitObjectFile: r.unitObjectFile, attribute: r.attribute, iniKey: camelToPascal(r.attribute),
          currentValue: r.value, defaultValue: r.defaultValue, sourceFile: r.sourceFile, sourceLine: r.sourceLine, sourceContext: r.sourceContext,
        })), { unitLocomotors, locomotorUsers, reskinChildren, maxLocomotorClones: Number.MAX_SAFE_INTEGER });   // no budget: the budget is a safety for the game, not part of the data
        const warnings: string[] = [];
        const { fileContents } = planner.executePlanV2({ plan, fileLoader: lookup, onWarn: (m) => warnings.push(m) });
        // both sides must have taken every compared row: Forge's planner skipped and warned about nothing, and so did the bridge
        expect({ plannerSkipped: plan.skipped, warnings, bridgeSkipped: forgeProfileToOverlay(input, stockIndex).report.skipped }).toEqual({ plannerSkipped: [], warnings: [], bridgeSkipped: [] });
        expect(all.length - rows.length, 'rows left out because Forge\'s planner does not cover them').toBeLessThan(all.length / 10);
        const patched = new Map(files);
        for (const [rel, text] of fileContents) {
          const want = archivePath(rel).toLowerCase();
          const existing = [...files.keys()].find((p) => p.toLowerCase() === want);
          expect(existing, `Forge wrote ${rel}, which the archive does not hold`).toBeDefined();
          patched.set(existing!, new TextEncoder().encode(text));
        }
        const viaIni = resolvedObjects(await rulesDocsFromArchive(bigBytes(Object.fromEntries([...patched].map(([path, bytes]) => [path, bytes])))));

        const edited = new Set(rows.map((r) => `zh.${r.objectName}`));
        const base = resolvedObjects(stockDocs);
        const differs = (a: Map<string, unknown>, b: Map<string, unknown>, ids: Iterable<string>): string[] => [...ids].filter((id) => JSON.stringify(a.get(id)) !== JSON.stringify(b.get(id))).sort(utf16);
        // (1) the edited objects: overlay equals Forge's INI
        const editedDiff = differs(viaOverlay, viaIni, edited).map((id) => `${id}: ${firstDiff(viaOverlay.get(id), viaIni.get(id), '')}`);
        // (2) the overlay changes nothing outside the edited objects
        const overlayCollateral = differs(viaOverlay, base, [...base.keys()].filter((id) => !edited.has(id)));
        expect({ profile: name, rows: rows.length, mapped: forgeProfileToOverlay(input, stockIndex).report.mapped, editedDiff, overlayCollateral, warnings: warnings.length }).toMatchObject({ editedDiff: [], overlayCollateral: [] });
        expect(edited.size).toBeGreaterThan(10);
        if (name === 'pre-multi-locomotor-fix-restored') {
          // Colonel Burton holds a ground and a cliff locomotor at SET_NORMAL. The profile sets his speed to 9000: both locomotors, in the overlay and in Forge's INI.
          const burtons = [...edited].filter((id) => id.endsWith('InfantryColonelBurton') && !id.startsWith('zh.CINE_'));
          expect(burtons.length).toBeGreaterThanOrEqual(4);
          const speeds = (m: Map<string, unknown>, id: string): number[] => ((m.get(id) as Obj)['locomotorSets'] as Obj[]).find((s) => s['set'] === 'normal')!['refs'].map((r: Obj) => r['speed']);
          for (const id of burtons) {
            expect(speeds(viaIni, id), `${id} via Forge's INI`).toEqual([9000, 9000]);
            expect(speeds(viaOverlay, id), `${id} via the overlay`).toEqual([9000, 9000]);
          }
          // and a Burton nobody edited keeps both stock speeds
          expect(speeds(viaIni, 'zh.CINE_AmericaInfantryColonelBurton')).toEqual(speeds(base, 'zh.CINE_AmericaInfantryColonelBurton'));
        }
      }, 180_000);
    }
  });
});
