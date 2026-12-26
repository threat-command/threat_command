// two-paths TP3: the gen.rules/6 hooks and the AI plans' command-button ids on solar.io's stock install, against an independent reading of the raw INI and SkirmishScripts.scb
// (oracle/aiOracle.ts and `parseIni`; nothing from the importer's mappers). The seven hook ids are typed by hand; the button arguments are the multiset the raw scripts
// name, resolved by an exact CommandButton name match; and `migrate-rules --to 6` of a fresh gen.rules/5 pack equals the fresh gen.rules/6 import byte for byte.
// Local only; reads the install READ ONLY. Every group asserts how many values it compared, so a loop over nothing cannot pass.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeIniText, parseIni } from '@threat-command/formats';
import type { IniBlock, Vfs } from '@threat-command/formats';
import type { GameDataHooksV6, RulesFileV5, SkirmishAiEntryV3 } from '@threat-command/packs';
import { RULES_KINDS_V5, stableJson, validateRulesFile } from '@threat-command/packs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fsDirectory, zlibDeflate } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { importPacks } from '../../src/pipeline/importPacks';
import { migrateRulesV5ToV6 } from '../../src/rules/migrateV6';
import { openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';
import { readScbOracle } from './oracle/aiOracle';
import type { OracleScb } from './oracle/aiOracle';

defineRealGuard();

/** The seven slots, typed by hand: the stock names behind them (EA `getVetUpgradeName`, `Upgrade_Nationalism`, `WorkerAIUpdate::getUpgradedSupplyBoost`, `GenericBridge`). */
const EXPECTED: GameDataHooksV6 = {
  veteranUpgrade: 'zh.Upgrade_Veterancy_VETERAN', eliteUpgrade: 'zh.Upgrade_Veterancy_ELITE', heroicUpgrade: 'zh.Upgrade_Veterancy_HEROIC',
  nationalismUpgrade: 'zh.Upgrade_Nationalism', fanaticismUpgrade: 'zh.Upgrade_Fanaticism', workerSupplyBoostUpgrade: 'zh.Upgrade_GLAWorkerShoes', bridgeTemplate: 'zh.GenericBridge',
};

/** The five EA actions that name a command button, with the index of the button among the action's parameters (second statement of the vocabulary rows). */
const BUTTON_PARAM: Readonly<Record<string, number>> = {
  TEAM_USE_COMMANDBUTTON_ABILITY: 1, TEAM_HUNT_WITH_COMMAND_BUTTON: 1, TEAM_PARTIAL_USE_COMMANDBUTTON: 2,
  TEAM_ALL_USE_COMMANDBUTTON_ON_NEAREST_OBJECTTYPE: 1, SKIRMISH_WAIT_FOR_COMMANDBUTTON_AVAILABLE_ALL: 2,
};
/** The engine kind of each, and the index of the button among the compiled args. */
const COMPILED_BUTTON_ARG: Readonly<Record<string, number>> = {
  teamUseCommandButtonAbility: 1, teamHuntWithCommandButton: 1, teamPartialUseCommandButton: 2, teamAllUseCommandButtonOnNearestObjectType: 1, skirmishWaitForCommandButtonAvailableAll: 2,
};

async function namesOf(vfs: Vfs, prefixOrFile: string, types: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const keys = vfs.list(prefixOrFile).map((f) => f.key).filter((k) => k.endsWith('.ini')).sort();
  const walk = (blocks: readonly IniBlock[]): void => {
    for (const b of blocks) if (types.includes(b.type.toLowerCase()) && b.args[0] !== undefined) out.add(b.args[0]);
  };
  for (const k of keys) walk(parseIni(decodeIniText(await vfs.read(k)), k).blocks);
  return out;
}

describeReal('real data: gen.rules/6 hooks and command-button ids against the raw install (two-paths TP3)', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let scb: OracleScb;
  let buttons = new Set<string>();
  let upgrades = new Set<string>();
  let objects = new Set<string>();
  const v6 = new Map<string, string>();
  const v5 = new Map<string, string>();
  const dec = new TextDecoder();
  const collect = (into: Map<string, string>) => ({
    async write(path: string, bytes: Uint8Array) {
      const m = /^zh-rules\/rules\/([a-zA-Z]+)\.json$/.exec(path);
      if (m) into.set(m[1]!, dec.decode(bytes));
    },
  });
  const entries = <E>(from: Map<string, string>, kind: string): E[] => (JSON.parse(from.get(kind)!) as { entries: E[] }).entries;

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    const data = await openGameData(zh, base, { profile: 'stock' });
    scb = await readScbOracle(new Uint8Array(readFileSync(join(ZH!, 'Data', 'Scripts', 'SkirmishScripts.scb'))));
    buttons = await namesOf(data.vfs, 'data/ini/commandbutton.ini', ['commandbutton']);
    upgrades = await namesOf(data.vfs, 'data/ini/upgrade.ini', ['upgrade']);
    objects = await namesOf(data.vfs, 'data/ini/object/', ['object', 'objectreskin']);
    await importPacks(data, { profile: 'stock', deflate: zlibDeflate, only: 'rules', writer: collect(v6) });
    await importPacks(data, { profile: 'stock', deflate: zlibDeflate, only: 'rules', rules: { schema: 5 }, writer: collect(v5) });
  }, 600_000);
  afterAll(async () => {
    await zh?.close();
    await base?.close();
  });

  it('the import writes fourteen valid gen.rules/6 files', () => {
    expect([...v6.keys()].sort()).toEqual([...RULES_KINDS_V5].sort());
    for (const [kind, text] of v6) {
      const file = JSON.parse(text) as { schema: string };
      expect(file.schema, kind).toBe('gen.rules/6');
      expect(validateRulesFile(file), kind).toMatchObject({ ok: true, errors: [] });
    }
  });

  it('the seven hooks are the ids typed by hand; the four that are INI blocks are defined by the raw INI, the three veterancy upgrades are built in', () => {
    const gd = entries<{ hooks: GameDataHooksV6 }>(v6, 'gameData');
    expect(gd).toHaveLength(1);
    expect(gd[0]!.hooks).toEqual(EXPECTED);
    let compared = 0;
    for (const [slot, id] of Object.entries(EXPECTED)) {
      const name = id.slice('zh.'.length);
      if (slot === 'veteranUpgrade' || slot === 'eliteUpgrade' || slot === 'heroicUpgrade') {
        // EA makes these in code (UpgradeCenter::init): no INI block, so the importer's built-in rows define them
        expect(upgrades.has(name), `${name} has no INI block`).toBe(false);
        expect(entries<{ id: string }>(v6, 'upgrades').some((u) => u.id === id), `${id} is a built-in upgrade of the pack`).toBe(true);
      } else {
        expect(slot === 'bridgeTemplate' ? objects.has(name) : upgrades.has(name), `${slot} ${name} is in the raw INI`).toBe(true);
      }
      compared++;
    }
    expect(compared).toBe(7);
  });

  it('every command-button argument of the AI plans is the id of the button the raw scripts name, or the name when the install has no such button', () => {
    const expected: string[] = [];
    for (const list of scb.lists.values()) {
      for (const s of list.scripts) {
        for (const call of [...s.then, ...s.otherwise]) {
          const at = BUTTON_PARAM[call.kind];
          if (at === undefined) continue;
          const name = call.params[at]!.string;
          expected.push(buttons.has(name) ? `zh.${name}` : name);
        }
      }
    }
    const compiled: string[] = [];
    const visit = (v: unknown): void => {
      if (Array.isArray(v)) { v.forEach(visit); return; }
      if (v === null || typeof v !== 'object') return;
      const step = v as { kind?: string; args?: unknown[] };
      const at = typeof step.kind === 'string' ? COMPILED_BUTTON_ARG[step.kind] : undefined;
      if (at !== undefined && Array.isArray(step.args)) compiled.push(step.args[at] as string);
      Object.values(v).forEach(visit);
    };
    visit(entries<SkirmishAiEntryV3>(v6, 'skirmishAi'));
    expect(expected.length).toBe(237);
    expect(expected.filter((n) => n.startsWith('zh.')).length).toBe(237); // every button the stock scripts name is in CommandButton.ini
    expect(compiled.sort()).toEqual(expected.sort());
  });

  it('the factions the page derives its twelve sides from are in the ruleset with the labels and armies the client\'s tests assume (and the Boss general is playable, so the manifest must list the sides)', () => {
    const rows = new Map(entries<{ id: string; label: string | null; baseSide: string; playable: boolean }>(v6, 'factions').map((f) => [f.id, f]));
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'content', 'games', 'zh.json'), 'utf8')) as { setup: { sides: { key: string; faction: string }[] } };
    const expected: Record<string, [string, string]> = {
      'zh.FactionAmerica': ['USA', 'usa'], 'zh.FactionAmericaAirForceGeneral': ['USA Air Force General', 'usa'], 'zh.FactionAmericaLaserGeneral': ['USA Laser General', 'usa'],
      'zh.FactionAmericaSuperWeaponGeneral': ['USA Super Weapon General', 'usa'], 'zh.FactionChina': ['China', 'china'], 'zh.FactionChinaTankGeneral': ['China Tank General', 'china'],
      'zh.FactionChinaInfantryGeneral': ['China Infantry General', 'china'], 'zh.FactionChinaNukeGeneral': ['China Nuke General', 'china'], 'zh.FactionGLA': ['GLA', 'gla'],
      'zh.FactionGLADemolitionGeneral': ['GLA Demolition General', 'gla'], 'zh.FactionGLAStealthGeneral': ['GLA Stealth General', 'gla'], 'zh.FactionGLAToxinGeneral': ['GLA Toxin General', 'gla'],
    };
    expect(manifest.setup.sides.map((s) => s.faction)).toEqual(Object.keys(expected));
    let compared = 0;
    for (const [id, [label, army]] of Object.entries(expected)) {
      expect(rows.get(id), id).toMatchObject({ label, baseSide: army, playable: true });
      compared++;
    }
    expect(compared).toBe(12);
    expect(rows.get('zh.FactionBossGeneral')?.playable).toBe(true);
  });

  it('migrate-rules --to 6 of the gen.rules/5 import equals the gen.rules/6 import byte for byte', () => {
    const rules = new Map<string, RulesFileV5>(RULES_KINDS_V5.map((k) => [k, JSON.parse(v5.get(k)!) as RulesFileV5]));
    const migrated = migrateRulesV5ToV6(rules);
    expect(migrated.buttonsResolved).toBe(237);
    expect(migrated.buttonsUnresolved).toBe(0);
    let compared = 0;
    for (const [kind, file] of migrated.files) {
      expect(stableJson(file), kind).toBe(v6.get(kind));
      compared++;
    }
    expect(compared).toBe(14);
  });
});
