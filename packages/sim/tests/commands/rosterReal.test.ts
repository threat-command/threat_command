// The committed core roster against the real ruleset (Milestone 6 plan 4, decision M6-S2). Needs a gen.rules/2 or /3 pack from `npm run gen -- import`
// (GEN_MAPS_PACKS / GEN_PACKS); skipped without one, a failure under GEN_REAL_REQUIRED=1. Also proves the filter on real command sets and that an older (v2)
// pack compiles with the M6 defaults.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateRosterFile } from '@threat-command/packs/sim';
import { commandButtons, compileContent, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { RULES_DIR, haveRealRules } from '../fixtures/realC';

const ROSTER_FILE = new URL('../../../../content/rosters/zh-core-m6.json', import.meta.url);
const roster = JSON.parse(readFileSync(ROSTER_FILE, 'utf8')) as { objects: string[]; upgrades: string[] };

describe('the roster file', () => {
  it('validates, and lists the 35 objects and 23 upgrades of plan section 4', () => {
    expect(validateRosterFile(roster).errors).toEqual([]);
    expect(roster.objects).toHaveLength(35);
    expect(roster.upgrades).toHaveLength(23);
  });

  it('holds USA and China structures and units and nothing behind a general\'s science', () => {
    expect(roster.objects.filter((o) => o.startsWith('zh.America'))).toHaveLength(17);
    expect(roster.objects.filter((o) => o.startsWith('zh.China'))).toHaveLength(18);
    for (const out of ['zh.AmericaTankPaladin', 'zh.AmericaInfantryPathfinder', 'zh.AmericaJetStealthFighter', 'zh.ChinaVehicleNukeLauncher', 'zh.AmericaTankAvenger', 'zh.ChinaTankECM']) {
      expect(roster.objects, out).not.toContain(out);
    }
    for (const inside of ['zh.AmericaAirfield', 'zh.AmericaJetRaptor', 'zh.ChinaJetMIG', 'zh.ChinaVehicleHelix', 'zh.ChinaTankOverlord', 'zh.AmericaStrategyCenter']) {
      expect(roster.objects, inside).toContain(inside);
    }
  });
});

const real = haveRealRules && existsSync(join(RULES_DIR, 'commandSets.json'));
const maybe = real ? describe : describe.skip;

maybe('against the real ruleset', () => {
  const files: Record<string, { entries: { id: string }[] }> = {};
  for (const kind of ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions']) {
    const f = join(RULES_DIR, `${kind}.json`);
    if (existsSync(f)) files[kind] = JSON.parse(readFileSync(f, 'utf8')) as { entries: { id: string }[] };
  }
  const ids = (kind: string): Set<string> => new Set((files[kind]?.entries ?? []).map((e) => e.id));

  it('every roster id exists in the ruleset, objects among objects and upgrades among upgrades', () => {
    const objects = ids('objects');
    const upgrades = ids('upgrades');
    expect(objects.size).toBeGreaterThan(2000);
    expect(roster.objects.filter((o) => !objects.has(o))).toEqual([]);
    expect(roster.upgrades.filter((u) => !upgrades.has(u))).toEqual([]);
  });

  it('the roster hides the war factory\'s out-of-roster buttons and leaves the in-roster ones to the ordinary rules', () => {
    const content = compileContent(rulesetFromFiles(files, roster));
    const map = flat(120, 80);
    const parts = realParts(map, content);
    const world = createSim({
      seed: 1, content: parts.content ?? content, map, factories: parts.factories, services: parts.services, debugCommands: true,
      players: [{ index: 1, faction: 'zh.FactionAmerica', color: 1, money: 10000 }],
    });
    parts.bind?.(world);
    const factory = world.create('zh.AmericaWarFactory', 1, { x: 400, y: 400, z: 0 }, 0);
    world.buildComplete(factory);
    const unitButtons = commandButtons(world, 1, [factory.id]).filter((b) => b.action === 'unitBuild');
    expect(unitButtons.length).toBeGreaterThanOrEqual(6);
    const objectOf = (command: string): string => world.content.commands.get(command)?.object as string;
    const outside = unitButtons.filter((b) => !roster.objects.includes(objectOf(b.command)));
    const inside = unitButtons.filter((b) => roster.objects.includes(objectOf(b.command)));
    expect(outside.length).toBeGreaterThan(0);
    expect(inside.length).toBeGreaterThan(0);
    for (const b of outside) expect([b.command, b.state, b.reason]).toEqual([b.command, 'hidden', 'notInRoster']);
    for (const b of inside) expect(b.reason, b.command).not.toBe('notInRoster');
    expect(inside.map((b) => objectOf(b.command))).toEqual(expect.arrayContaining(['zh.AmericaTankCrusader']));
  });

  // STALE PREMISE (found when the stock import started being used by default): the test is about an OLD pack (gen.rules/2 or /3) that has no skirmish AI, no vision
  // values and no airfield parking. Today's importer writes gen.rules/6 with parking on the airfields, so the "no parking" claim cannot hold on a current import.
  // It runs only against a pack of that age (GEN_MAPS_PACKS pointing at one); the assertions are unchanged.
  const objectsFile = join(RULES_DIR, 'objects.json');
  const schemaNo = existsSync(objectsFile) ? Number(/"schema":\s*"gen\.rules\/(\d+)"/.exec(readFileSync(objectsFile, 'utf8').slice(0, 200))?.[1] ?? 99) : 99;
  it.skipIf(schemaNo > 3)('a v2 pack compiles with the M6 defaults: no skirmish AI, the stock AIData and vision values, no parking', () => {
    const content = compileContent(rulesetFromFiles(files));
    expect(content.skirmishAi.size).toBe(0);
    expect(content.roster).toBeNull();
    expect(content.gameData.ai.teamTicks).toBe(300);
    expect(content.gameData.ai.maxRecruitRadius).toBe(500);
    expect(content.gameData.vision.unlookPersistTicks).toBe(150);
    expect(content.templates.filter((t) => t.parking !== null && t.parking !== undefined)).toEqual([]);
    expect(content.template('zh.AmericaAirfield')?.shroudClearRange).toBeGreaterThan(0); // the v2 object entry already carries the shroud ranges
  });
});
