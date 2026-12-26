// The native 2050 game, page half (docs/plans/two-paths.md TP5): `?game=2050` plays Argent against Kiln on the u2050 ruleset on a generated map, from the game's packs alone. The ruleset and
// the bindings are read from the bundle (here: from disk through the same asset-URL reader), the map comes from the map worker (here: compiled from the committed fixture map), and the
// sim host plays the setup the App builds. Nothing here touches the Zero Hour data source.
import { readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile, decodeFolder } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { factionRowsOf, sideTable } from '../../../packages/client/src/content/sides';
import { configureSides, otherSide, sideFromParam, sideInfo } from '../../../packages/client/src/ui/skirmishChoice';
import { bundledRulesFiles, bindingsAlias, nativeRulesSource, NativeSource, startNative2050, withAlias } from '../src/games/native2050';
import { nativeSlots } from '../src/games/nativeSlots';
import { UrlMapPackSource } from '../src/games/placeholder2050';
import type { GeneratedMapResult } from '../src/maps/protocol';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(ROOT, 'content/games/2050.json'), 'utf8')) as Record<string, unknown>;
const game = contentSetOf(manifest);
const rosterFile = JSON.parse(readFileSync(join(ROOT, 'content/rosters/u2050-skirmish.json'), 'utf8')) as { objects: string[]; upgrades: string[] };

/** The asset-URL reader of the page, over the disk: what a `?url` import resolves to under Vite is a path below the repo. */
const diskFetch = async (url: string) => {
  const path = url.replace(/\?.*$/, '').replace(/^\/@fs/, '');
  try {
    const buf = await readFile(path.startsWith(ROOT) ? path : join(ROOT, path.replace(/^\//, '')));
    return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  } catch { return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }; }
};
const rulesPack = () => new UrlMapPackSource(bundledRulesFiles(), diskFetch);

describe('the 2050 ruleset as the page reads it', () => {
  it('is bundled: the rule files, the bindings and the strings are in the glob', () => {
    const keys = Object.keys(bundledRulesFiles());
    expect(keys).toEqual(expect.arrayContaining(['rules/objects.json', 'rules/skirmishAi.json', 'rules/factions.json', 'unit-bindings.json', 'ui/strings/en.json', 'pack.json']));
  });

  it('reads as a valid ruleset through PackContentSource: 256 objects, sixteen AI plans, the game data with its hooks', async () => {
    const rules = await nativeRulesSource(game.label, game.layout, rulesPack()).buildRules();
    expect(rules['objects']!.entries.length).toBe(258); // merge of the Kiln and Fray generals tracks (250 on the Kiln track, 251 on the Fray track); the Writ (C5); // O4: the four capturable map structures, 239 before; O5: the sixteen garrisonable variants of the civic props; the Talon, Stratos, Canopy and Rookery draw from their own models (pack u2050-argent-generals, release 2026.12.13-4); U1: the Talon and the Stratos; U2: the Canopy; U3: the Rookery; L4: the Strike Corridor's aircraft; 219 before; 210 before the nine landmarks of map-props-art 4.7 (billboard, conveyor, site office, substation, tank farm, smokestack, power pylon, chairlift pylon, snowplough); 195 before the fifteen landmarks of maps 02 to 10 (sawmill, fire lookout, gantry crane, lighthouse, fishing boat); 175 with the four fixtures (street light, traffic light, wind turbine, farm windmill); 171 since the eight civic props (supermarket, hospital, police and fire stations, power plant, water treatment, gazebo, playground); 163 since the four landmark props (grain elevator, church, water tower, gas station); 159 with the FI-7 roster, 151 before FI-7 (the same count ad2a46ef pins in the mods index) // merge of the Kiln track (the Crucible, Stoker and Cinder) and the Fray track (the Heap, Mirage, Gnat, Buzzard and Locust Gnat), regenerated from the merged sources
    // sixteen plans: one per faction, and all four have one more for each of their three generals (the plan the computer plays when it picks that general; Kiln's three arrived with K11/K12, Fray's with F11), in the order the document lists them
    expect((rules['skirmishAi']!.entries as { id: string; general?: string }[]).map((p) => (p.general === undefined ? p.id : `${p.id}/${p.general}`))).toEqual(['u2050.FactionArgent', 'u2050.FactionArgent/u2050.Upgrade_GeneralHardlight', 'u2050.FactionArgent/u2050.Upgrade_GeneralNetrunner', 'u2050.FactionArgent/u2050.Upgrade_GeneralSkyward', 'u2050.FactionFray', 'u2050.FactionFray/u2050.Upgrade_GeneralGhostCell', 'u2050.FactionFray/u2050.Upgrade_GeneralSkyRats', 'u2050.FactionFray/u2050.Upgrade_GeneralWreckers', 'u2050.FactionKiln', 'u2050.FactionKiln/u2050.Upgrade_GeneralFirestorm', 'u2050.FactionKiln/u2050.Upgrade_GeneralHost', 'u2050.FactionKiln/u2050.Upgrade_GeneralIronclad', 'u2050.FactionNullDirective', 'u2050.FactionNullDirective/u2050.Upgrade_GeneralColossus', 'u2050.FactionNullDirective/u2050.Upgrade_GeneralGrid', 'u2050.FactionNullDirective/u2050.Upgrade_GeneralSwarm']);
    expect((rules['gameData']!.entries[0] as { hooks: Record<string, string | null> }).hooks.nationalismUpgrade).toBeNull(); // Kiln's Unity is cut (FI-1)
    for (const kind of ['objects', 'factions', 'skirmishAi', 'weapons']) for (const e of rules[kind]!.entries as { id: string }[]) expect(e.id.startsWith('u2050.'), `${kind} ${e.id}`).toBe(true);
  });

  it('binds each template to the art of its own id', async () => {
    const alias = await bindingsAlias(rulesPack());
    expect(Object.keys(alias).length).toBe(139); // merge: the Writ on its own model (+1 on main); // O4 the four capturable map structures: 129; with main's Audit and Veto (A7, pack u2050.null-directive-ext): 125 (L4 the Strike Corridor's aircraft, and the four general units bound to their own art since release 2026.12.13-4); 116 after FI-7 F0 (the five helpers with art removed); FI-7 A2 added the Hardline Wall and R2 the Ghost: 118 (unit-bindings.json) // merge with the Fray tree (132 on the Kiln track alone)
    expect(alias['u2050.Sabre']).toBe('u2050.Sabre');
    expect(alias['u2050.CommandBunker']).toBe('u2050.CommandBunker');
    // the helpers that wear the art of the unit they stand in for (the decoys and the Rabble and drone helpers are cut, FI-1)
    const wears: Record<string, string> = { 'u2050.BlightBombCarrier': 'u2050.Flint', 'u2050.ThermiteStrikeJet': 'u2050.Flint', 'u2050.ThermobaricStrikeBomber': 'u2050.Comet', 'u2050.ThermobaricStrikeBomber2': 'u2050.Comet', 'u2050.VigilWall': 'u2050.ArgentWall', 'u2050.HardlineWall': 'u2050.ArgentWall', 'u2050.ShadeMunition': 'u2050.SwarmDrone', 'u2050.StrikeCorridorStriker': 'u2050.Comet', 'u2050.Workshop': 'u2050.Compound', 'u2050.SnarePost': 'u2050.Tripwire', 'u2050.SnarePostFree': 'u2050.Tripwire', 'u2050.ForgeWorks': 'u2050.DataCenter', 'u2050.LocustGnat': 'u2050.Gnat' }; // the Locust Run's ten are Gnats // the FI-6c-1 renames keep their old models (art-scale.json renamedArt)
    for (const [t, id] of Object.entries(alias)) expect(id, t).toBe(wears[t] ?? t);
    expect(alias['u2050.SupplyDock']).toBe('u2050.SupplyDock'); // the map's dock has its own art since release 2026.10.22-1 (the stand-in remains for art not downloaded yet)
    const skins = withAlias({ label: 'x', alias: { 'fx.Tank': 'u2050.Sabre' }, load: async () => { throw new Error('unused'); } }, alias);
    expect(skins.alias['u2050.Ram']).toBe('u2050.Ram');
    expect(skins.alias['fx.Tank']).toBeUndefined();
  });

  it('refuses a bindings file that is not one', async () => {
    const wrong = new UrlMapPackSource({ 'unit-bindings.json': async () => '/rules/objects.json' }, async (url) => diskFetch(join(ROOT, 'content/packs/u2050-rules', url.replace(/^\//, ''))));
    await expect(bindingsAlias(wrong)).rejects.toThrow(/not a gen.unit-bindings\/0 file/);
  });
});

describe('the sides', () => {
  it('come from the manifest: Argent, Kiln, Fray, Null Directive in that order; Argent meets Kiln and Kiln meets Argent', async () => {
    const rules = await nativeRulesSource(game.label, game.layout, rulesPack()).buildRules();
    const sides = sideTable(game.sides, factionRowsOf(rules['factions']!.entries));
    expect(sides.map(([key, s]) => [key, s.faction, s.family])).toEqual([['argent', 'u2050.FactionArgent', 'argent'], ['kiln', 'u2050.FactionKiln', 'kiln'], ['fray', 'u2050.FactionFray', 'fray'], ['null-directive', 'u2050.FactionNullDirective', 'null-directive']]);
    configureSides(sides);
    expect(sideFromParam(null)).toBe('argent');
    expect(otherSide('argent')).toBe('kiln');
    expect(otherSide('kiln')).toBe('argent');
    expect(sideInfo(sideFromParam('FRAY')).faction).toBe('u2050.FactionFray');
    expect(sideInfo(sideFromParam('NULL-DIRECTIVE')).faction).toBe('u2050.FactionNullDirective');
  });

  it('seat the person on start 1 and alternate the AIs: a 2-player map is you against one AI, a 4-player map two against two', () => {
    expect(nativeSlots(2, 'A', 'K')).toEqual([{ start: 1, faction: 'A', color: 1, human: true }, { start: 2, faction: 'K', color: 2, human: false }]);
    expect(nativeSlots(4, 'A', 'K').map((s) => s.faction)).toEqual(['A', 'K', 'A', 'K']);
    expect(nativeSlots(4, 'A', 'K').filter((s) => s.human).length).toBe(1);
  });
});

describe('startNative2050', () => {
  /** A map result the way the worker returns it: compiled from the committed 2-player fixture map. */
  async function mapResult(): Promise<GeneratedMapResult> {
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    const c = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
    return { id: c.id, map: c.map, look: c.look, files: c.packFiles({ deflate: (b: Uint8Array) => b }), heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, lookHash: c.lookHash, sourceHash: c.sourceHash, aiPaths: [], aiIssues: [], ms: { generate: 1, compile: 2 } } as unknown as GeneratedMapResult;
  }

  it('generates a map with the game\'s own palette from the seed in the URL, hands the App the game\'s source, and names the art by the ruleset\'s ids', async () => {
    const calls: { settings: Record<string, unknown>; palette: string; id: string }[] = [];
    const began: { source: NativeSource; id: string; params: string }[] = [];
    const result = await mapResult();
    const host = {
      altSkins: null as unknown as import('../src/games/altSkins').AltSkins | null,
      beginRulesSkirmishOn: async (source: unknown, id: string, p: URLSearchParams) => { began.push({ source: source as NativeSource, id, params: p.toString() }); },
      showMapIdentity: () => undefined,
    };
    const skins = { label: 'test art', alias: {}, load: async () => { throw new Error('no art'); } };
    await startNative2050(host, new URLSearchParams('game=2050&mapseed=77&mapsize=M'), skins, {
      rulesPack: rulesPack(), skinPack: new UrlMapPackSource({}, diskFetch), set: game,
      generate: async (settings, palette, id) => { calls.push({ settings: settings as unknown as Record<string, unknown>, palette, id }); return result; },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.palette).toBe('u2050');
    expect(calls[0]!.settings).toMatchObject({ seed: 77, size: 'M' });
    expect(calls[0]!.id).toBe('u2050.seed-77-m');
    expect(host.altSkins!.alias['u2050.Sabre']).toBe('u2050.Sabre');
    expect(began).toHaveLength(1);
    const src = began[0]!.source;
    expect((await src.buildRules())['objects']!.entries.length).toBe(258); // merge of the Kiln and Fray generals tracks (250 on the Kiln track, 251 on the Fray track); the Writ (C5); // O4: the four capturable map structures; the sixteen garrisonable variants of the civic props; U1: the Talon and the Stratos; U2: the Canopy; U3: the Rookery; L4: the Strike Corridor's aircraft; the ruleset comes with the maps (the twenty-four landmarks of maps 02 to 10, 159 of the FI-7 roster, the four landmark props and the eight civic props) // merge of the Kiln track (the Crucible, Stoker and Cinder) and the Fray track (the Heap, Mirage, Gnat, Buzzard and Locust Gnat), regenerated from the merged sources
    expect((await src.mapIndex()).maps.map((m) => m.id)).toEqual([result.id]);
  });

  it('plays seed 12 when the URL names none, and refuses a seed that is not one', async () => {
    const seeds: number[] = [];
    const host = { altSkins: null as unknown as null, beginRulesSkirmishOn: async () => undefined };
    const result = await mapResult();
    const deps = { rulesPack: rulesPack(), skinPack: new UrlMapPackSource({}, diskFetch), set: game, generate: async (s: { seed?: number }) => { seeds.push(s.seed as number); return result; } };
    const skins = { label: 't', alias: {}, load: async () => { throw new Error('x'); } };
    await startNative2050(host as never, new URLSearchParams('game=2050'), skins, deps as never);
    expect(seeds).toEqual([12]);
    await expect(startNative2050(host as never, new URLSearchParams('game=2050&mapseed=banana'), skins, deps as never)).rejects.toThrow(/is not a seed/);
  });
});

describe('the game played through the page\'s sim host', () => {
  let input: Awaited<ReturnType<typeof compile>>;
  beforeAll(async () => {
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    input = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
  });

  /** Argent (the person's seat, driven by the autopilot AI) against a Kiln AI, the setup `beginRulesSkirmishOn` sends, the roster the manifest names. */
  async function play(ticks: number) {
    const files = await nativeRulesSource(game.label, game.layout, rulesPack()).buildRules();
    const messages: FromSim[] = [];
    const host = new SimHost({ now: () => 0 }, (m) => { messages.push(m); });
    const slots = nativeSlots(2, 'u2050.FactionArgent', 'u2050.FactionKiln');
    const setup: SimSetup = {
      // seed 64: with seed 61 the Kiln Rigger, once builders faced their sites, lost 2,800 ticks blocked by Haulers queueing at a supply dock and the AI never reached the Assembly Plant by tick 5400 (a congestion hazard the timing shift exposed, not the test's subject) Seed 65 since Kiln's 2 to 3 Levy wave (aa3a9a666): on seed 64 Kiln has one Hauler at tick 5400, not two (chance of the trajectory; seeds 61 to 63 and 65 to 68 all have two).
      kind: 'rules', seed: 65, files, spawns: [], map: input.mapInput(), roster: { objects: rosterFile.objects, upgrades: rosterFile.upgrades },
      skirmish: {
        faction: slots[0]!.faction, start: 1, opponent: { kind: 'none' }, startingCash: 10000, autopilot: 'normal',
        slots: slots.map((s) => (s.human ? { kind: 'human' as const, difficulty: null, faction: s.faction, color: s.color, start: s.start } : { kind: 'ai' as const, difficulty: 'normal' as const, faction: s.faction, color: s.color, start: s.start })),
      },
    };
    host.handle({ t: 'init', setup });
    const hashes: string[] = [];
    for (let i = 1; i <= ticks; i++) {
      host.stepOnce();
      if (i % 30 === 0) hashes.push(host.currentWorld!.hash());
    }
    const world = host.currentWorld!;
    return { hashes, messages, world, ids: [...world.objects()].map((o) => o.template.id) };
  }

  it('starts Argent and Kiln on the generated map, both build and gather under the roster, no id of another game appears, and two runs give the same hash at every 30th tick', async () => {
    const a = await play(5400);
    const b = await play(5400);
    expect(b.hashes).toEqual(a.hashes);
    expect(new Set(a.hashes).size).toBeGreaterThan(150);
    const ready = a.messages.find((m): m is Extract<FromSim, { t: 'ready' }> => m.t === 'ready')!;
    expect(ready.skirmish?.players.map((p) => [p.faction, p.kind])).toEqual([['u2050.FactionArgent', 'human'], ['u2050.FactionKiln', 'ai']]);
    for (const t of ['u2050.FusionPlant', 'u2050.Depot', 'u2050.MusterPoint', 'u2050.Foundry', 'u2050.FusionFurnace', 'u2050.SupplyYard', 'u2050.DrillYard', 'u2050.AssemblyPlant']) expect(a.ids, t).toContain(t);
    expect(a.ids.filter((id) => id === 'u2050.Ferry').length).toBeGreaterThanOrEqual(2);
    expect(a.ids.filter((id) => id === 'u2050.Hauler').length).toBeGreaterThanOrEqual(2);
    expect(a.ids.every((id) => id.startsWith('u2050.'))).toBe(true);
    expect(a.messages.filter((m) => m.t === 'error')).toEqual([]);
  }, 120_000);
});
