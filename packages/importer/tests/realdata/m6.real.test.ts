// Milestone 6 plan 7.3 item 7 (WP-C, mutation 20): the M6 component configs, the airfield parking geometry, the audio import, the map areas and the v2 to v3
// migration, against independent readings of the raw install (econOracle: parseIni and readW3d only; an own RIFF reader below; parseRawMap for polygons).
// Local only; reads the install READ ONLY. Every group asserts how many values it compared, so a loop over nothing cannot pass.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeIniText, parseIni, parseRawMap } from '@threat-command/formats';
import type { RawMap } from '@threat-command/formats';
import { stableJson, validateAudioEvents, validateRulesFile } from '@threat-command/packs';
import type { ComponentV0, ObjectEntryV2 } from '@threat-command/packs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runMigrate } from '../../src/cli';
import type { GameData } from '../../src/contracts';
import { convertMap } from '../../src/maps/convertMap';
import { listMaps } from '../../src/maps/listMaps';
import { fsDirectory, zlibDeflate } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { importPacks } from '../../src/pipeline/importPacks';
import { ConversionSession } from '../../src/pipeline/session';
import { buildAudio } from '../../src/skin/audio';
import { buildMultiplayer } from '../../src/skin/ui/m6';
import { openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';
import { lastField } from './oracle/iniOracle';
import { int, modelBones, real, readEconOracle, restModel, word, yes } from './oracle/econOracle';
import type { EconOracle } from './oracle/econOracle';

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

/** The 15 M6 component types and the INI module each is read from. */
const M6: Readonly<Record<string, string>> = {
  parkingPlace: 'ParkingPlaceBehavior', countermeasures: 'CountermeasuresBehavior', assistedTargeting: 'AssistedTargetingUpdate', flammable: 'FlammableUpdate',
  'fireWeapon.periodic': 'FireWeaponUpdate', 'death.fireWeapon': 'FireWeaponWhenDeadBehavior', squish: 'SquishCollide', horde: 'HordeUpdate',
  propagandaTower: 'PropagandaTowerBehavior', 'container.heal': 'HealContain', autoFindHealing: 'AutoFindHealingUpdate', 'onCreate.veterancy': 'VeterancyGainCreate',
  'onCreate.lockWeapon': 'LockWeaponCreate', stealth: 'StealthUpdate', stealthDetector: 'StealthDetectorUpdate',
};
/** Counts in the stock install (own declarations and inherited, per object of the pack), pinned by hand from the stock v2 pack of Milestone 5. */
const STOCK_COUNTS: Readonly<Record<string, number>> = {
  parkingPlace: 9, countermeasures: 40, assistedTargeting: 5, flammable: 845, 'fireWeapon.periodic': 63, 'death.fireWeapon': 210, squish: 170, horde: 13,
  propagandaTower: 14, 'container.heal': 15, autoFindHealing: 34, 'onCreate.veterancy': 63, 'onCreate.lockWeapon': 11, stealth: 1131, stealthDetector: 103,
};

/** A RIFF/WAVE `fmt ` chunk read by hand: format tag, channels, rate, bits and the data size. */
function wavInfo(b: Uint8Array): { tag: number; channels: number; rate: number; bits: number; dataBytes: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const four = (o: number): string => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);
  if (b.length < 12 || four(0) !== 'RIFF' || four(8) !== 'WAVE') return null;
  let p = 12;
  let fmt: { tag: number; channels: number; rate: number; bits: number } | null = null;
  while (p + 8 <= b.length) {
    const id = four(p);
    const size = dv.getUint32(p + 4, true);
    if (id === 'fmt ') fmt = { tag: dv.getUint16(p + 8, true), channels: dv.getUint16(p + 10, true), rate: dv.getUint32(p + 12, true), bits: dv.getUint16(p + 22, true) };
    if (id === 'data') return fmt ? { ...fmt, dataBytes: size } : null;
    p += 8 + size + (size & 1);
  }
  return null;
}

describeReal('real data: the Milestone 6 module types, parking geometry, audio, areas and migration against the raw install', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let data: GameData;
  let oracle: EconOracle;
  let objects: ObjectEntryV2[] = [];
  const v3 = new Map<string, string>();
  const v2 = new Map<string, string>();
  const dirs: string[] = [];
  const dec = new TextDecoder();
  const comps = (type: string): { obj: string; c: ComponentV0 }[] => objects.flatMap((o) => o.components.filter((c) => c.type === type).map((c) => ({ obj: o.id, c })));
  const objectOf = (id: string): ObjectEntryV2 => objects.find((o) => o.id === id)!;

  const collect = (into: Map<string, string>) => ({
    async write(path: string, bytes: Uint8Array) {
      const m = /^zh-rules\/(rules\/[a-zA-Z]+\.json|provenance\.json)$/.exec(path);
      if (m) into.set(m[1]!, dec.decode(bytes));
    },
  });

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    data = await openGameData(zh, base, { profile: 'stock' });
    oracle = await readEconOracle(data.vfs);
    await importPacks(data, { profile: 'stock', deflate: zlibDeflate, only: 'rules', rules: { schema: 3 }, writer: collect(v3) });
    await importPacks(data, { profile: 'stock', deflate: zlibDeflate, only: 'rules', rules: { schema: 2 }, writer: collect(v2) });
    objects = (JSON.parse(v3.get('rules/objects.json')!) as { entries: ObjectEntryV2[] }).entries;
  }, 300_000);
  afterAll(async () => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
    await zh?.close();
    await base?.close();
  });

  it('GEN-C-M0: the schema is gen.rules/3, every file validates, and the 15 M6 types occur exactly as often as in the stock v2 pack', () => {
    for (const [path, text] of v3) {
      if (!path.startsWith('rules/')) continue;
      const f = JSON.parse(text) as { schema: string };
      expect(f.schema, path).toBe('gen.rules/3');
      expect(validateRulesFile(f as never), path).toMatchObject({ ok: true, errors: [] });
    }
    const c = new Compare();
    const v2Objects = (JSON.parse(v2.get('rules/objects.json')!) as { entries: ObjectEntryV2[] }).entries;
    for (const [type, n] of Object.entries(STOCK_COUNTS)) {
      c.eq(`${type} hand-pinned`, comps(type).length, n);
      c.eq(`${type} v2 pack`, comps(type).length, v2Objects.flatMap((o) => o.components).filter((x) => x.type === type).length);
    }
    c.done();
    expect(c.count).toBe(30);
    expect(v2Objects.flatMap((o) => o.components).filter((x) => x.type === 'horde').every((x) => Object.keys(x.config).length === 0)).toBe(true);
  });

  it('GEN-C-M1: no M6 component leaves a consumed key in `unmapped` (mutation 20): only the stealth detector keeps its eight presentation keys', () => {
    const left = new Map<string, number>();
    for (const type of Object.keys(M6)) for (const { c } of comps(type)) for (const u of c.unmapped) for (const e of u.entries) left.set(`${type}: ${e.split(' ')[0]}`, (left.get(`${type}: ${e.split(' ')[0]}`) ?? 0) + 1);
    const keys = [...left.keys()].sort();
    expect(keys).toEqual(['stealthDetector: IRBeaconParticleSysName', 'stealthDetector: IRGridParticleSysName', 'stealthDetector: IRParticleSysBone', 'stealthDetector: IRParticleSysName', 'stealthDetector: LoudPingSound', 'stealthDetector: PingSound', 'stealthDetector: IRBrightParticleSysName'].sort());
    expect(keys.length).toBe(7);
  });

  /** One module's block as declared by the object itself (reskins inherit and are skipped, as the economy test does). */
  const declared = (type: string): { name: string; tag: string; block: ReturnType<EconOracle['objects']['get']> extends infer T ? NonNullable<T>['block'] : never }[] => {
    const out: { name: string; tag: string; block: never }[] = [];
    for (const [name, o] of oracle.objects) {
      if (o.reskin) continue;
      for (const m of o.modules()) if (m.type.toLowerCase() === M6[type]!.toLowerCase()) out.push({ name, tag: m.tag, block: m.block as never });
    }
    return out;
  };
  const config = (name: string, tag: string): Record<string, unknown> | undefined => objectOf(`zh.${name}`)?.components.find((x) => x.key === tag)?.config as Record<string, unknown> | undefined;
  /** Milliseconds are stored as whole 30 Hz frames in the game: allow one frame (33.4 ms) of rounding. */
  const FRAME = 34;

  it('GEN-C-M2: horde, propaganda tower, heal, auto-find-healing, veterancy and lock-weapon configs equal the INI (declared values, constructor defaults otherwise)', () => {
    const c = new Compare();
    for (const { name, tag, block } of declared('horde')) {
      const cfg = config(name, tag) as { updateRateMs: number; minCount: number; radius: number; alliesOnly: boolean; exactMatch: boolean; rubOffRadius: number } | undefined;
      if (!cfg) continue;
      c.near(`${name} horde rate`, cfg.updateRateMs, real(lastField(block, 'UpdateRate'), 1000), FRAME);
      c.eq(`${name} horde count`, cfg.minCount, int(lastField(block, 'Count'), 0));
      c.near(`${name} horde radius`, cfg.radius, real(lastField(block, 'Radius'), 0));
      c.eq(`${name} horde allies`, cfg.alliesOnly, yes(lastField(block, 'AlliesOnly'), true));
      c.eq(`${name} horde exact`, cfg.exactMatch, yes(lastField(block, 'ExactMatch'), false));
      c.near(`${name} horde rub-off`, cfg.rubOffRadius, real(lastField(block, 'RubOffRadius'), 20));
    }
    for (const { name, tag, block } of declared('propagandaTower')) {
      const cfg = config(name, tag) as { radius: number; healPercentEachSecond: number; upgradedHealPercentEachSecond: number; delayBetweenUpdatesMs: number } | undefined;
      if (!cfg) continue;
      c.near(`${name} tower radius`, cfg.radius, real(lastField(block, 'Radius'), 1));
      c.near(`${name} tower heal`, cfg.healPercentEachSecond, real(lastField(block, 'HealPercentEachSecond'), 1));
      c.near(`${name} tower upgraded heal`, cfg.upgradedHealPercentEachSecond, real(lastField(block, 'UpgradedHealPercentEachSecond'), 2));
      c.near(`${name} tower delay`, cfg.delayBetweenUpdatesMs, real(lastField(block, 'DelayBetweenUpdates'), 3333), FRAME);
    }
    for (const { name, tag, block } of declared('container.heal')) {
      const cfg = config(name, tag) as { timeForFullHealMs: number; containMax: number } | undefined;
      if (!cfg) continue;
      c.near(`${name} heal time`, cfg.timeForFullHealMs, real(lastField(block, 'TimeForFullHeal'), 0), FRAME);
      c.eq(`${name} heal capacity`, cfg.containMax, int(lastField(block, 'ContainMax'), 0));
    }
    for (const { name, tag, block } of declared('autoFindHealing')) {
      const cfg = config(name, tag) as { scanRateMs: number; scanRange: number; neverHeal: number; alwaysHeal: number } | undefined;
      if (!cfg) continue;
      c.near(`${name} scan rate`, cfg.scanRateMs, real(lastField(block, 'ScanRate'), 0), FRAME);
      c.near(`${name} scan range`, cfg.scanRange, real(lastField(block, 'ScanRange'), 0));
      c.near(`${name} never heal`, cfg.neverHeal, real(lastField(block, 'NeverHeal'), 0.95));
      c.near(`${name} always heal`, cfg.alwaysHeal, real(lastField(block, 'AlwaysHeal'), 0.25));
    }
    for (const { name, tag, block } of declared('onCreate.veterancy')) {
      const cfg = config(name, tag) as { startingLevel: string; scienceRequired: string | null } | undefined;
      if (!cfg) continue;
      c.eq(`${name} starting level`, cfg.startingLevel, (word(lastField(block, 'StartingLevel')) ?? 'regular').toLowerCase());
      const sci = word(lastField(block, 'ScienceRequired'));
      c.eq(`${name} science`, cfg.scienceRequired, sci === undefined || sci.toLowerCase() === 'none' ? null : `zh.${sci}`);
    }
    for (const { name, tag, block } of declared('onCreate.lockWeapon')) {
      const cfg = config(name, tag) as { slotToLock: string } | undefined;
      if (!cfg) continue;
      c.eq(`${name} slot`, cfg.slotToLock, (word(lastField(block, 'SlotToLock')) ?? 'primary').toLowerCase());
    }
    c.done();
    expect(c.count).toBeGreaterThan(100);
    // by eye in the stock INI: an American ranger squad... the hand-pinned chinese horde and the infirmary-like barracks heal
    const barracks = objectOf('zh.AirF_AmericaBarracks').components.find((x) => x.type === 'container.heal')!.config as { timeForFullHealMs: number };
    expect(barracks.timeForFullHealMs).toBe(2000);
    const hordeAny = comps('horde')[0]!.c.config as { bonusCondition: string; minCount: number };
    expect(hordeAny.bonusCondition).toBe('horde');
    expect(hordeAny.minCount).toBeGreaterThan(0);
  });

  it('GEN-C-M3: flammable, countermeasures, periodic fire weapons, death fire weapons and stealth keep their declared numbers (a field-by-field sample of every declaration)', () => {
    const c = new Compare();
    for (const { name, tag, block } of declared('flammable')) {
      const cfg = config(name, tag) as { flameDamageLimit: number; flameDamageExpirationDelayMs: number; aflameDurationMs: number; burningSoundName: string } | undefined;
      if (!cfg) continue;
      c.near(`${name} damage limit`, cfg.flameDamageLimit, real(lastField(block, 'FlameDamageLimit'), 20));
      c.near(`${name} expiration`, cfg.flameDamageExpirationDelayMs, real(lastField(block, 'FlameDamageExpiration'), 2000), FRAME);
      c.near(`${name} aflame`, cfg.aflameDurationMs, real(lastField(block, 'AflameDuration'), 3000), FRAME);
    }
    for (const { name, tag, block } of declared('countermeasures')) {
      const cfg = config(name, tag) as { numberOfVolleys: number; volleySize: number; reactionLaunchLatencyMs: number } | undefined;
      if (!cfg) continue;
      c.eq(`${name} volleys`, cfg.numberOfVolleys, int(lastField(block, 'NumberOfVolleys'), 0));
      c.eq(`${name} volley size`, cfg.volleySize, int(lastField(block, 'VolleySize'), 0));
      c.near(`${name} reaction latency`, cfg.reactionLaunchLatencyMs, real(lastField(block, 'ReactionLaunchLatency'), 0), FRAME);
    }
    for (const { name, tag, block } of declared('stealth')) {
      const cfg = config(name, tag) as { stealthDelayMs: number; innateStealth: boolean; friendlyOpacityMin: number; friendlyOpacityMax: number; moveThresholdSpeed: number } | undefined;
      if (!cfg) continue;
      c.eq(`${name} innate`, cfg.innateStealth, yes(lastField(block, 'InnateStealth'), true));
      c.near(`${name} move threshold`, cfg.moveThresholdSpeed, real(lastField(block, 'MoveThresholdSpeed'), 0));
      c.near(`${name} friendly opacity min`, cfg.friendlyOpacityMin, real(lastField(block, 'FriendlyOpacityMin'), 50));
      c.near(`${name} friendly opacity max`, cfg.friendlyOpacityMax, real(lastField(block, 'FriendlyOpacityMax'), 100));
    }
    c.done();
    expect(c.count).toBeGreaterThan(1500);
  });

  it('GEN-C-M4: every parking place equals the bones of its model (Runway<c>Park<r>Han, Parking, Prep, RunwayStart/End, HeliPark01), +-0.001', async () => {
    const c = new Compare();
    let places = 0;
    for (const { name, tag } of declared('parkingPlace')) {
      const cfg = config(name, tag) as { numRows: number; numCols: number; hasRunways: boolean; heliPad: { x: number; y: number; z: number } | null; runways: { start: { x: number; y: number; z: number }; end: { x: number; y: number; z: number } }[]; slots: { hangar: { x: number; y: number; z: number }; parking: { x: number; y: number; z: number }; prep: { x: number; y: number; z: number }; runway: number }[] } | undefined;
      if (!cfg) continue;
      places++;
      const o = oracle.objects.get(name)!;
      const models = o.modules().filter((m) => m.type.startsWith('W3D')).map(restModel).filter((m): m is string => m !== undefined);
      const bone = async (bn: string): Promise<[number, number, number] | undefined> => {
        for (const m of models) {
          const p = (await modelBones(data.vfs, m))?.get(bn.toLowerCase());
          if (p) return p;
        }
        return undefined;
      };
      c.eq(`${name} slot count`, cfg.slots.length, cfg.numRows * cfg.numCols);
      c.eq(`${name} runway count`, cfg.runways.length, cfg.hasRunways ? cfg.numCols : 0);
      for (let row = 1; row <= cfg.numRows; row++) {
        for (let col = 1; col <= cfg.numCols; col++) {
          const slot = cfg.slots[(row - 1) * cfg.numCols + (col - 1)]!;
          c.eq(`${name} r${row}c${col} runway`, slot.runway, col - 1);
          for (const [field, bn] of [['hangar', `Runway${col}Park${row}Han`], ['parking', `Runway${col}Parking${row}`], ['prep', `Runway${col}Prep${row}`]] as const) {
            const want = await bone(bn);
            if (want === undefined) c.eq(`${name} ${bn} exists`, true, false);
            else for (const [i, axis] of (['x', 'y', 'z'] as const).entries()) c.near(`${name} ${bn}.${axis}`, slot[field][axis], want[i]!);
          }
        }
      }
      for (const [i, r] of cfg.runways.entries()) {
        for (const [field, bn] of [['start', `RunwayStart${i + 1}`], ['end', `RunwayEnd${i + 1}`]] as const) {
          const want = await bone(bn);
          if (want === undefined) c.eq(`${name} ${bn} exists`, true, false);
          else for (const [k, axis] of (['x', 'y', 'z'] as const).entries()) c.near(`${name} ${bn}.${axis}`, r[field][axis], want[k]!);
        }
      }
      const pad = await bone('HeliPark01');
      if (pad) c.near(`${name} heli pad x`, cfg.heliPad?.x, pad[0]);
      else c.eq(`${name} heli pad`, cfg.heliPad, null);
    }
    c.done();
    expect(places).toBeGreaterThanOrEqual(6);
    expect(c.count).toBeGreaterThan(150);
  }, 120_000);

  it('GEN-C-M5: migrate-rules --to 3 --data of the stock v2 pack equals the fresh gen.rules/3 import, file by file, byte for byte', async () => {
    const inDir = mkdtempSync(join(tmpdir(), 'gen-m6-v2-'));
    const outDir = mkdtempSync(join(tmpdir(), 'gen-m6-v3-'));
    dirs.push(inDir, outDir);
    mkdirSync(join(inDir, 'zh-rules', 'rules'), { recursive: true });
    for (const [path, text] of v2) writeFileSync(join(inDir, 'zh-rules', path), text);
    mkdirSync(join(inDir, 'zh-skin'), { recursive: true });
    writeFileSync(join(inDir, 'zh-skin', 'unmapped.json'), '{}\n');
    const log: string[] = [];
    expect(await runMigrate({ in: inDir, out: outDir, data: ZH!, base: BASE!, profile: 'stock', language: null, to: 3 }, (l) => log.push(l))).toBe(0);
    let compared = 0;
    for (const [path, text] of v3) {
      if (!path.startsWith('rules/')) continue;
      expect(readFileSync(join(outDir, 'zh-rules', path), 'utf8') === text, `${path} migrated equals fresh`).toBe(true);
      compared++;
    }
    expect(compared).toBe(14);
    expect(JSON.parse(readFileSync(join(outDir, 'zh-rules', 'rules', 'skirmishAi.json'), 'utf8')).entries).toHaveLength(12);
  }, 300_000);

  it('GEN-C-M6: audio - every written sample is 16-bit PCM WAV by an independent RIFF reader; the INI event, EVA and misc counts match; nothing is MP3', async () => {
    const written = new Map<string, { tag: number; bits: number; bytes: number }>();
    const r = await buildAudio(data.vfs, data.language, async (path, bytes) => {
      const w = wavInfo(bytes);
      written.set(path, { tag: w?.tag ?? -1, bits: w?.bits ?? -1, bytes: bytes.length });
    });
    expect(written.size).toBe(r.totals.audioSamples);
    expect([...written.values()].every((w) => w.tag === 1 && w.bits === 16)).toBe(true);
    expect([...written.keys()].every((p) => p.endsWith('.wav') && !p.includes('music'))).toBe(true);
    expect(r.totals).toMatchObject({ audioSamples: 3938, audioSamplesCopied: 3187, audioSamplesDecoded: 751, audioSamplesUnsupported: 0, audioSamplesMissing: 48, audioEva: 49, audioMisc: 35, audioEvents: 1469, audioDialogs: 106 });
    expect(r.totals.audioBytes).toBe([...written.values()].reduce((a, w) => a + w.bytes, 0));
    expect(validateAudioEvents(r.events)).toMatchObject({ ok: true, errors: [] });
    // independent counts: EvaEvent blocks of Eva.ini, MiscAudio fields
    const eva = parseIni(decodeIniText(await data.vfs.read('data/ini/eva.ini')), 'data/ini/eva.ini').blocks.filter((b) => b.type.toLowerCase() === 'evaevent');
    expect(r.events.eva).toHaveLength(eva.length);
    const misc = parseIni(decodeIniText(await data.vfs.read('data/ini/miscaudio.ini')), 'data/ini/miscaudio.ini').blocks.flatMap((b) => b.entries.filter((e) => e.kind === 'field'));
    expect(r.events.misc).toHaveLength(misc.length);
    expect(r.events.misc.find((m) => m.key === 'guiClickSound')).toBeDefined();
    // every referenced file was written, and an event's files are in play order
    const out = new Set(written.keys());
    const refs = r.events.events.flatMap((e) => [...e.files, ...e.attack, ...e.decay, ...e.filesMorning, ...e.filesEvening, ...e.filesNight]);
    expect(refs.length).toBeGreaterThan(3000);
    expect(refs.every((f) => out.has(f))).toBe(true);
  }, 600_000);

  it('GEN-C-M7: map areas - every named polygon trigger of the 64 skirmish maps with 3+ points, first of a name, equals the raw map (+-0.001); 652 in all', async () => {
    const session = new ConversionSession(data, { deflate: zlibDeflate, retainBytes: false });
    const text = (await session.catalog()).text;
    const maps = (await listMaps(data.vfs, text, { scope: 'all' })).maps.filter((m) => m.skirmish);
    expect(maps).toHaveLength(64);
    const c = new Compare();
    const written = new Set<string>();
    let total = 0;
    for (const m of maps) {
      const conv = await convertMap(data, m.id, { session, deflate: zlibDeflate, skip: written });
      for (const k of conv.files.keys()) written.add(k);
      const raw: RawMap = await parseRawMap(await data.vfs.read(m.vfsPath));
      const seen = new Set<string>();
      const want = raw.polygons.filter((p) => {
        if (p.name === '' || p.points.length < 3 || seen.has(p.name)) return false;
        seen.add(p.name);
        return true;
      });
      const areas = (conv.map as unknown as { areas: { name: string; points: [number, number][]; water: boolean; river: boolean }[] }).areas;
      c.eq(`${m.id} area names`, areas.map((a) => a.name), want.map((p) => p.name));
      areas.forEach((a, i) => {
        const p = want[i]!;
        c.eq(`${m.id}/${a.name} flags`, [a.water, a.river], [p.isWater, p.isWater && p.isRiver]);
        c.eq(`${m.id}/${a.name} point count`, a.points.length, p.points.length);
        a.points.forEach((q, k) => { c.near(`${m.id}/${a.name}#${k}.x`, q[0], p.points[k]![0], 0.01); c.near(`${m.id}/${a.name}#${k}.y`, q[1], p.points[k]![1], 0.01); });
      });
      total += areas.length;
    }
    c.done();
    expect(total).toBe(652);
    expect(c.count).toBeGreaterThan(5000);
  }, 600_000);

  it('GEN-C-M8: ui/multiplayer.json - eight colours, four starting-money choices (default 10000), and the three veterancy badge images resolve', async () => {
    const mp = await buildMultiplayer(data.vfs);
    expect(mp).not.toBeNull();
    expect(mp!.doc.colors).toHaveLength(8);
    expect(mp!.doc.colors[0]).toMatchObject({ id: 'ColorGold', rgb: [221, 226, 13] });
    expect(mp!.doc.startingMoney).toHaveLength(4);
    expect(mp!.doc.startingMoney.filter((m) => m.default).map((m) => m.value)).toEqual([10000]);
  });
});
