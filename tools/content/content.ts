// `npm run content -- <command>`: the 2050 content toolchain (two-paths TP4: WP-4A ruleset, WP-4B AI plans, WP-4E unit bindings).
//
//   build  [--out DIR]           write the whole `u2050-rules` pack: rules/*.json (gen.rules/6), ui/strings/en.json, unit-bindings.json, draft-report.json, DRAFT.md, pack.json, and the roster
//   check                        rebuild in memory and compare with the committed files; validate the ruleset, the plans and the bindings; exit 1 on any difference or problem
//   ai-roster                    write docs/qa/2050-ai-roster.md: every buildable object, power, upgrade and science with the mechanic the AI uses it by (also part of build and check; check fails on a mechanic the AI table does not know)
//   value                        print the design value of every armed buildable unit per $1,000 of cost (docs/plans/2050-rules-pass.md section 3.5); reads the committed rules, writes nothing
//   muzzles --index FILE [--only ID,ID]  refresh tools/content/muzzles.json (where a shot leaves each armed model) from a shipped release; muzzle-overrides.json holds the hand-placed points
//   exits --index FILE          refresh the `exits` of tools/content/muzzles.json (the war factory's EXIT01, where its units leave) from a shipped release; nothing else in the file moves
//   scenarios                    write packages/sim/scenarios/u2050/*.json from the committed map sources beside them (hashes kept; record them with the scenario CLI)
//   art-index --index FILE [--only ID,ID]  refresh tools/content/art-index.json (ids, packs, groups and model sizes) from a shipped `index.json` (packs/2050-dist/index.json)
//   footprints --zh-rules DIR    refresh tools/content/footprints.json from a LOCAL rules import of the Zero Hour install (`npm run threat-command -- import ... --only rules`; never committed)
//
// The data is a DRAFT generated from docs/skins/2050/*.json and tools/content/archetypes/*.json; edit those, never the output (docs/formats/content-toolchain.md).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { validateRulesFileV6, validateSkirmishPlans, validateUiStrings } from '@threat-command/packs';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import { aiVocabulary } from '@threat-command/sim';
import { buildPlans } from './build-ai';
import { buildRules, REPO } from './build-rules';
import type { BuiltRules } from './build-rules';
import { buildStrings } from './build-strings';
import { generalManifest } from './build-generals';
import { loadGenerals } from './lib/generals';
import { buildOrderCoverageProblems } from './ai-coverage';
import { AI_ROSTER_REPORT, coverageOf, renderAiRoster, rosterProblems } from './ai-roster';
import { checkMissions } from './lib/missions';
import { artClassOf, bindUnits, checkBindings, exitPoint, extentsOfRelease, hullsOfRelease, readArtIndex, readArtScale } from './bind-units';
import { AIRFIELD_DECKS_FILE, deckConfig, deckProblems, readAirfieldDecks } from './airfield-decks';
import { fitGeometry, isFitted, readFit } from './fit-footprints';
import type { FootprintFit } from './fit-footprints';
import { loadMeshoptDecoder } from './lib/glbBounds';
import { DESIGNED, FOOTPRINTS, counterparts, footprintsFor, readFootprints, writeFootprints, zhGeometryFrom } from './zh-footprints';
import type { ArtIndex, BindObject } from './bind-units';
import { loadArchetypes } from './lib/archetypes';
import { loadModel } from './lib/model';
import { objectiveIdOf, readObjectives } from './lib/objectives';
import { renderDraft } from './draft';
import type { MuzzleFile } from './muzzles';
import { helpFactionFiles } from './lib/helpFactions';

const ART_INDEX = join(REPO, 'tools/content/art-index.json');
const ART_SCALE = join(REPO, 'tools/content/art-scale.json');
const MUZZLES = join(REPO, 'tools/content/muzzles.json');
const MUZZLE_OVERRIDES = join(REPO, 'tools/content/muzzle-overrides.json');
const PILE_PLACES = join(REPO, 'tools/content/pile-places.json');
const PACK = 'content/packs/u2050-rules';
const ROSTER = 'content/rosters/u2050-skirmish.json';
/** The factions that have a build order file and play in a skirmish. */
export const PLAYABLE = ['argent', 'kiln', 'fray', 'null-directive'] as const;

export interface Outputs { files: Map<string, string>; built: BuiltRules; problems: string[] }

const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;
/** The art index with each hull point on one line (a hull is dozens of points; one number per line would make the file four times longer). */
const jsonArtIndex = (v: unknown): string => json(v).replace(/\[\n\s+(-?[\d.]+),\n\s+(-?[\d.]+)\n\s+\]/g, '[$1, $2]');

/** What is wrong with the skirmish plans of a built ruleset, as lines: the plan validator run against the ruleset, its roster and the map palette's path labels. */
export function planProblems(built: BuiltRules, plans: readonly Record<string, unknown>[] = built.files['skirmishAi']?.entries ?? []): string[] {
  const ids = (kind: string): string[] => (built.files[kind]?.entries ?? []).map((e) => String(e['id']));
  const v = aiVocabulary();
  const issues = validateSkirmishPlans(plans as unknown as SkirmishAiEntryV3[], {
    objects: new Set(ids('objects')), upgrades: new Set(ids('upgrades')), commands: new Set(ids('commands')),
    factions: new Map((built.files['factions']?.entries ?? []).map((e) => [String(e['id']), { startingBuilding: (e['startingBuilding'] as string | null) ?? null }])),
    prerequisitesOf: new Map((built.files['objects']?.entries ?? []).map((o) => [String(o['id']), ((o['prerequisites'] as { anyOfObjects?: string[] }[]) ?? []).flatMap((p) => (p.anyOfObjects === undefined ? [] : [p.anyOfObjects]))])),
    roster: new Set(built.roster.objects), vocabulary: { conditions: new Set(v.conditions), actions: new Set(v.actions) }, labels: { center: 'Center', flank: 'Flank', backdoor: 'Backdoor' },
  });
  const problems = issues.map((i) => `plan ${i.plan} ${i.where}: ${i.message}`);
  // what the shared validator does not know (Phase J): a skill set names sciences, a script names a science or a power, and each must be one of the ruleset
  const sciences = new Set(ids('sciences'));
  const powers = new Set(ids('specialPowers'));
  for (const p of plans) {
    const plan = String(p['id']);
    ((p['sideInfo'] as { skillSets?: string[][] } | undefined)?.skillSets ?? []).forEach((set, i) => set.forEach((s) => { if (!sciences.has(s)) problems.push(`plan ${plan} sideInfo.skillSets[${i}]: "${s}" is not a science of the ruleset`); }));
    for (const s of (p['scripts'] as { name: string; when: { kind: string; args: unknown[] }[][]; then: { kind: string; args: unknown[] }[] }[]) ?? []) {
      for (const c of [...s.when.flat(), ...s.then]) {
        const named = c.kind === 'acquiredScience' ? sciences : c.kind === 'specialPowerReady' || c.kind === 'skirmishFireSpecialPowerAtMostCost' ? powers : null;
        if (named !== null && !named.has(String(c.args[0]))) problems.push(`plan ${plan} script "${s.name}": ${c.kind} names "${String(c.args[0])}", which the ruleset does not have`);
      }
    }
  }
  return problems;
}

/** Every file of the pack as text, keyed by path from the repo root, plus the problems found while building it. */
export function buildAll(repo = REPO, artPath = ART_INDEX, fitOverride?: FootprintFit): Outputs {
  const lib = loadArchetypes();
  const models = loadModel(repo);
  const plans = buildPlans(repo, models, lib, PLAYABLE);
  const built = buildRules({ repo, lib, models, plans });
  const files = new Map<string, string>();
  const problems: string[] = [];

  const ids = (kind: string): string[] => (built.files[kind]?.entries ?? []).map((e) => String(e['id']));
  problems.push(...planProblems(built));
  problems.push(...rosterProblems(built));
  problems.push(...buildOrderCoverageProblems(repo, models, built, PLAYABLE));
  files.set(AI_ROSTER_REPORT, renderAiRoster(coverageOf(built)));

  // the lobby reads `setup.generals` of the game manifest before any ruleset compiles (as it reads `setup.modes`): it is written by hand and must say what generals.json and the rules say
  const manifest = JSON.parse(readFileSync(join(repo, 'content/games/2050.json'), 'utf8')) as { setup?: { generals?: unknown } };
  const wantManifest = generalManifest(loadGenerals(repo), models);
  if (JSON.stringify(manifest.setup?.generals ?? []) !== JSON.stringify(wantManifest)) problems.push(`content/games/2050.json setup.generals disagrees with tools/content/generals.json and the rules: it must be\n${JSON.stringify(wantManifest, null, 2)}`);

  const strings = buildStrings(models, built.labels);
  const sv = validateUiStrings(strings);
  if (!sv.ok) problems.push(...sv.errors.slice(0, 5).map((e) => `ui/strings/en.json ${e.path}: ${e.message}`));
  files.set(`${PACK}/ui/strings/en.json`, json(strings));

  const art: ArtIndex = readArtIndex(artPath);
  const objectIds = ids('objects');
  // the in-game help's faction pages and their index: generated from the design files, with the costs as rules tokens (lib/helpFactions.ts)
  const helpFactions = helpFactionFiles(repo, { files: built.files, notEncodedAbilities: built.report.notEncoded.abilities });
  for (const [rel, text] of helpFactions.files) files.set(rel, text);
  problems.push(...helpFactions.problems);
  const zhSizes = (JSON.parse(readFileSync(join(REPO, 'tools/skin-art/skin2050_zh_sizes.json'), 'utf8')) as { units: Record<string, { length: number; width: number; height: number }> }).units;
  const artScale = readArtScale(ART_SCALE);
  const bindObjects = (built.files['objects']?.entries ?? []).map((o): BindObject => {
    const g = o['geometry'] as BindObject['footprint'];
    // a wall keeps filling its footprint, so its segments still meet (Zero Hour's is a 2-unit slab: capped at its bulk, the Argent Wall drew at 0.38 and left gaps)
    const wall = (o['kinds'] as string[]).includes('defensiveWall');
    const c = zhSizes[built.decoyArt[String(o['id'])] ?? artScale.artOf?.[String(o['id'])] ?? String(o['id'])]; // a decoy building is sized as the building it copies
    return { id: String(o['id']), cls: artClassOf(o['kinds'] as string[]), footprint: { majorRadius: g.majorRadius, minorRadius: g.minorRadius, height: g.height }, ...(c ? { counterpart: { length: c.length, width: c.width, height: c.height } } : {}), ...(wall ? { capExempt: true } : {}), ...(built.helperObjects.includes(String(o['id'])) ? { noModel: true } : {}), ...(built.decoyArt[String(o['id'])] !== undefined ? { artOf: built.decoyArt[String(o['id'])]! } : {}) };
  });
  // The bindings read the DESIGN footprints (Zero Hour's: they only pick how big each model is drawn); the ruleset's footprints are then fitted to the drawn models (fit-footprints.ts)
  const bindings = bindUnits(bindObjects, art, artScale, '2050', existsSync(MUZZLES) ? (JSON.parse(readFileSync(MUZZLES, 'utf8')) as MuzzleFile) : null);
  problems.push(...checkBindings(bindings, new Set(objectIds), art, { ...artScale.artOf, ...artScale.renamedArt, ...built.decoyArt }));
  files.set(`${PACK}/unit-bindings.json`, json(bindings));
  const fit = fitOverride ?? readFit(repo);
  for (const o of built.files['objects']?.entries ?? []) {
    const id = String(o['id']);
    const hull = art.hulls?.[bindings.bindings[id]?.art ?? id] ?? art.hulls?.[id]; // a decoy wears its real structure's art
    const b = bindings.bindings[id];
    if (!isFitted(id, o['kinds'] as string[], fit) || b === undefined) continue;
    if (hull === undefined) { problems.push(`${id}: a structure with art but no silhouette in art-index.json (refresh it: npm run content -- art-index)`); continue; }
    o['geometry'] = fitGeometry(o['geometry'] as never, hull, b.turnDeg ?? 0, b.scale, fit);
  }
  // a structure whose units leave by a node of its model (the war factory's EXIT01): the exit component's create point is that node drawn at the binding's scale, the natural rally point further ahead
  for (const [name, e] of Object.entries(readObjectives(repo).entries)) {
    if (e.exit === undefined) continue;
    const id = objectiveIdOf(name);
    const b = bindings.bindings[id];
    const o = (built.files['objects']?.entries ?? []).find((x) => String(x['id']) === id);
    const exit = ((o?.['components'] ?? []) as { key: string; config: Record<string, unknown> }[]).find((c) => c.key === 'exit');
    if (b?.exit === undefined || b.exit.node !== e.exit.node) { problems.push(`${id}: its units leave by the model's ${e.exit.node}, but unit-bindings.json has no such exit (read it off the release: npm run content -- exits --index <packs/2050-dist/index.json>)`); continue; }
    if (exit === undefined) { problems.push(`${id}: objectives.json gives it an exit node but the structure has no exit component`); continue; }
    const at = exitPoint(b.exit, b.scale, b.turnDeg ?? 0, fit.turnSign, b.offset);
    exit.config['unitCreatePoint'] = at;
    exit.config['naturalRallyPoint'] = { x: Math.round((at.x + e.exit.rallyAhead) * 10) / 10, y: at.y, z: 0 };
  }
  // The airfields' decks: the deck height and the pads, runways and helipad read off the drawn model (airfield-decks.ts), over the archetype's literal coordinates; the footprint is the fitted one
  for (const [id, deck] of Object.entries(readAirfieldDecks(repo).objects)) {
    const o = (built.files['objects']?.entries ?? []).find((e) => String(e['id']) === id);
    const b = bindings.bindings[id];
    if (o === undefined || b === undefined) { problems.push(`${AIRFIELD_DECKS_FILE}: ${id} is not a bound object of the ruleset`); continue; }
    const comps = o['components'] as { type: string; config: Record<string, unknown> }[];
    if (!comps.some((c) => c.type === 'parkingPlace')) { problems.push(`${AIRFIELD_DECKS_FILE}: ${id} has no parkingPlace`); continue; }
    // a component object may be shared with another object's list: replace, never edit in place
    o['components'] = comps.map((c) => (c.type === 'parkingPlace' ? { ...c, config: { ...c.config, ...deckConfig(deck, b.scale) } } : c));
    const cfg = (o['components'] as typeof comps).find((c) => c.type === 'parkingPlace')!.config;
    problems.push(...deckProblems(id, cfg, o['geometry'] as { majorRadius: number; minorRadius: number }));
  }
  for (const [kind, doc] of Object.entries(built.files)) {
    const r = validateRulesFileV6(doc);
    if (!r.ok) problems.push(...r.errors.slice(0, 5).map((e) => `rules/${kind}.json ${e.path}: ${e.message}`));
    files.set(`${PACK}/rules/${kind}.json`, json(doc));
  }

  files.set(`${PACK}/pack.json`, json({ schema: 'gen.pack/0', id: 'u2050.rules', kind: 'ruleset', version: '0.1.0-draft', dependencies: [], generator: { name: 'tools/content (DRAFT: generated from docs/skins/2050 and tools/content/archetypes)', version: '0.1.0' } }));
  files.set(`${PACK}/draft-report.json`, json(built.report));
  files.set(`${PACK}/DRAFT.md`, renderDraft(built.report, bindings));
  files.set(ROSTER, json({
    schema: 'gen.roster/0', id: 'u2050-skirmish',
    description: 'DRAFT. What a 2050 skirmish may build and research: the three base factions\' headquarters, builders, structures, units and upgrades (general variants and spawned support objects are not offered). Ids only; generated by tools/content from the u2050-rules pack.',
    objects: built.roster.objects, upgrades: built.roster.upgrades,
  }));
  return { files, built, problems };
}

function write(out: Outputs, repo: string): void {
  for (const [rel, text] of out.files) {
    const path = join(repo, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}

async function main(): Promise<void> {
  const [cmd = 'build', ...rest] = process.argv.slice(2);
  const opt = new Map<string, string>();
  for (let i = 0; i < rest.length; i++) if (rest[i]!.startsWith('--')) opt.set(rest[i]!.slice(2), rest[++i] ?? '');
  if (cmd === 'footprints') {
    const dir = opt.get('zh-rules');
    if (dir === undefined || dir === '') { console.error('usage: npm run content -- footprints --zh-rules <dir of a local `threat-command import --only rules`>'); process.exit(2); }
    const built = buildRules({ footprints: null });
    // the helper objects of the ability templates (a repair field, a mine) stand in for no Zero Hour object: they keep their archetype's footprint
    const ids = (built.files['objects']?.entries ?? []).map((o) => o['id'] as string).filter((id) => !built.helperObjects.includes(id) && !built.standInObjects.includes(id));
    const file = footprintsFor(ids, counterparts(), zhGeometryFrom(resolve(dir)));
    for (const id of DESIGNED) { const kept = readFootprints()?.objects[id]; if (kept !== undefined) file.objects[id] = kept; } // hand-written design sizes, no Zero Hour counterpart
    writeFootprints(file);
    console.log(`wrote ${Object.keys(file.objects).length} footprints to ${FOOTPRINTS}`);
    return;
  }
  if (cmd === 'art-index') {
    const from = opt.get('index');
    if (from === undefined) { console.error('usage: npm run content -- art-index --index <packs/2050-dist/index.json> [--only <id,...>]'); process.exit(2); }
    const art = readArtIndex(resolve(from));
    // a release directory (index.json beside c/) also gives the size of each model, which the bindings' scale is fitted from
    if (existsSync(join(dirname(resolve(from)), 'c'))) {
      const meshopt = await loadMeshoptDecoder();
      art.extents = extentsOfRelease(resolve(from), meshopt);
      // the structures' silhouettes, which their footprints are fitted to (fit-footprints.ts)
      // (a structure drawn with another's art, by a decoy, `artOf` or `renamedArt`, is fitted to that art's silhouette: the art ids count, so the refresh keeps them)
      const rules = buildRules();
      const artOf = { ...readArtScale(ART_SCALE).artOf, ...readArtScale(ART_SCALE).renamedArt, ...rules.decoyArt };
      const structures = new Set((rules.files['objects']?.entries ?? []).filter((o) => (o['kinds'] as string[]).includes('structure')).map((o) => artOf[o['id'] as string] ?? (o['id'] as string)));
      art.hulls = hullsOfRelease(resolve(from), structures, meshopt);
    }
    const only = opt.get('only')?.split(',');
    if (only !== undefined) { // just these units (and their wrecks), into the committed file: a scratch release of new art must not move the sizes and footprints of the rest
      const kept = readArtIndex(ART_INDEX);
      for (const id of only.flatMap((u) => [u, `${u}Wreck`])) {
        const unit = art.units[id];
        if (unit === undefined) { if (only.includes(id)) throw new Error(`${id} is not in ${from}`); continue; }
        kept.units[id] = unit;
        const extent = art.extents?.[id];
        if (extent !== undefined) kept.extents = { ...kept.extents, [id]: extent };
        const hull = art.hulls?.[id];
        if (hull !== undefined) kept.hulls = { ...kept.hulls, [id]: hull };
      }
      writeFileSync(ART_INDEX, jsonArtIndex(kept));
      console.log(`wrote ${only.join(', ')} of release ${art.version} into tools/content/art-index.json`);
      return;
    }
    writeFileSync(ART_INDEX, jsonArtIndex(art));
    console.log(`wrote ${Object.keys(art.units).length} units of release ${art.version} to tools/content/art-index.json`);
    return;
  }
  if (cmd === 'muzzles') {
    const from = opt.get('index');
    if (from === undefined) { console.error('usage: npm run content -- muzzles --index <packs/2050-dist/index.json> [--only <id,...>]'); process.exit(2); }
    const { muzzlesOfRelease, armedArt } = await import('./muzzles');
    const meshopt = await loadMeshoptDecoder();
    const bindings = JSON.parse(readFileSync(join(REPO, PACK, 'unit-bindings.json'), 'utf8')) as { bindings: Record<string, { art: string }> };
    const arts = armedArt(buildRules().files['objects']?.entries ?? [], (id) => bindings.bindings[id]?.art);
    const overrides = existsSync(MUZZLE_OVERRIDES) ? JSON.parse(readFileSync(MUZZLE_OVERRIDES, 'utf8')) : null;
    const places = existsSync(PILE_PLACES) ? JSON.parse(readFileSync(PILE_PLACES, 'utf8')) : null;
    const { file, missing } = muzzlesOfRelease(resolve(from), arts, overrides, meshopt, places);
    const kept = existsSync(MUZZLES) ? (JSON.parse(readFileSync(MUZZLES, 'utf8')) as MuzzleFile).exits : undefined; // the exits are `content -- exits`'s, a refresh of the muzzles leaves them
    if (kept !== undefined) file.exits = kept;
    const only = opt.get('only')?.split(',');
    if (only !== undefined) { // just these arts, into the committed file (a scratch release of new art)
      const old = JSON.parse(readFileSync(MUZZLES, 'utf8')) as MuzzleFile;
      for (const id of only) { const m = file.models[id]; if (m === undefined) throw new Error(`no muzzle for ${id}: it is not armed, or not in ${from}`); old.models[id] = m; }
      writeFileSync(MUZZLES, `${JSON.stringify(old, null, 1)}\n`);
      console.log(`wrote ${only.join(', ')} into tools/content/muzzles.json`);
      return;
    }
    writeFileSync(MUZZLES, `${JSON.stringify(file, null, 1)}\n`);
    console.log(`wrote ${Object.keys(file.models).length} models of ${arts.length} armed to tools/content/muzzles.json${missing.length > 0 ? `; none for ${missing.join(', ')}` : ''}`);
    return;
  }
  if (cmd === 'exits') {
    const from = opt.get('index');
    if (from === undefined) { console.error('usage: npm run content -- exits --index <packs/2050-dist/index.json>'); process.exit(2); }
    const { exitsOfRelease } = await import('./muzzles');
    const meshopt = await loadMeshoptDecoder();
    const bindings = JSON.parse(readFileSync(join(REPO, PACK, 'unit-bindings.json'), 'utf8')) as { bindings: Record<string, { art: string }> };
    const wanted = Object.entries(readObjectives(REPO).entries).flatMap(([name, e]) => (e.exit === undefined ? [] : [{ art: bindings.bindings[objectiveIdOf(name)]?.art ?? objectiveIdOf(name), node: e.exit.node }]));
    const { exits, missing } = exitsOfRelease(resolve(from), wanted, meshopt);
    if (missing.length > 0) { console.error(`the release has no exit node for ${missing.join(', ')}`); process.exit(1); }
    const file = JSON.parse(readFileSync(MUZZLES, 'utf8')) as MuzzleFile;
    file.exits = exits;
    writeFileSync(MUZZLES, `${JSON.stringify(file, null, 1)}\n`);
    console.log(`wrote ${Object.keys(exits).length} exit points to tools/content/muzzles.json: ${Object.entries(exits).map(([a, e]) => `${a} ${e.node} ${e.at.join(', ')}`).join('; ')}`);
    return;
  }
  if (cmd === 'muzzle-report') {
    const { muzzleReport } = await import('./muzzles');
    const bindings = JSON.parse(readFileSync(join(REPO, PACK, 'unit-bindings.json'), 'utf8')) as { bindings: Parameters<typeof muzzleReport>[1] };
    const text = muzzleReport(buildRules().files['objects']?.entries ?? [], bindings.bindings);
    const out = join(REPO, 'docs/qa/2050-muzzles.md');
    writeFileSync(out, text);
    console.log(`wrote docs/qa/2050-muzzles.md`);
    return;
  }
  if (cmd === 'originality') {
    const { DEFAULT_ZH_RULES, originality, repoInput, report, zhCostsFrom } = await import('./originality');
    const zhCost = zhCostsFrom(resolve(opt.get('zh-rules') || DEFAULT_ZH_RULES));
    const findings = originality(repoInput(zhCost));
    process.stdout.write(report(findings, zhCost !== null));
    process.exit(findings.length > 0 ? 1 : 0);
  }
  if (cmd === 'roster-map') {
    const { DEFAULT_ZH_RULES } = await import('./originality');
    const { formatRosterMap, repoRosterInput, rosterMap } = await import('./roster-map');
    const input = repoRosterInput(resolve(opt.get('zh-rules') || DEFAULT_ZH_RULES));
    if (input === null) { console.error('roster-map: no local Zero Hour rules import (npm run gen -- import ... --profile stock, or --zh-rules <dir>)'); process.exit(2); }
    const r = rosterMap(input);
    process.stdout.write(formatRosterMap(r));
    process.exit(r.failures.length > 0 ? 1 : 0);
  }
  if (cmd === 'value') {
    const { renderValue, repoValueTable } = await import('./value');
    process.stdout.write(renderValue(repoValueTable()));
    return;
  }
  if (cmd === 'scenarios') {
    const { writeScenarios } = await import('./make-scenarios');
    for (const f of await writeScenarios()) console.log(`wrote ${f}`);
    return;
  }
  if (cmd === 'open-pack') {
    // The 2050 ruleset with the open map and Base Stealth built in (tools/content/lib/openMap.ts), written to a scratch tree (default `.scratch/open-pack`), never to the repo's pack.
    // Scenarios: `npm run scenario -- <file|dir> --packs <dir>/content/packs`. The dev game: `npm run dev:game` with `GEN_OPEN_PACK=<dir>` and `?openmap=1`.
    process.env['GEN_OPEN_MAP'] = '1';
    const open = buildAll();
    for (const p of open.problems) console.error(`problem: ${p}`);
    if (open.problems.length > 0) process.exit(1);
    const dir = resolve(opt.get('out') || join(REPO, '.scratch/open-pack'));
    write(open, dir);
    console.log(`wrote the open-map ruleset to ${dir} (packs dir: ${join(dir, 'content/packs')})`);
    return;
  }
  const out = buildAll();
  for (const p of out.problems) console.error(`problem: ${p}`);
  if (cmd === 'ai-roster') {
    if (out.problems.length > 0) process.exit(1);
    writeFileSync(join(REPO, AI_ROSTER_REPORT), out.files.get(AI_ROSTER_REPORT) ?? '');
    console.log(`wrote ${AI_ROSTER_REPORT}`);
    return;
  }
  if (cmd === 'build') {
    if (out.problems.length > 0) process.exit(1);
    write(out, opt.has('out') ? resolve(opt.get('out')!) : REPO);
    console.log(`wrote ${out.files.size} files: ${JSON.stringify(out.built.report.totals)}`);
    return;
  }
  if (cmd === 'check') {
    let drift = 0;
    for (const [rel, text] of out.files) {
      const path = join(REPO, rel);
      if (!existsSync(path) || readFileSync(path, 'utf8') !== text) { console.error(`differs from the committed file: ${rel}`); drift++; }
    }
    // the campaign missions (content/campaign): each validates against the ruleset, its map and its words
    const missionProblems = await checkMissions(REPO, new Set((out.built.files['objects']?.entries ?? []).map((e) => String(e['id']))));
    for (const p of missionProblems) console.error(`mission: ${p}`);
    if (drift > 0 || out.problems.length > 0 || missionProblems.length > 0) process.exit(1);
    console.log(`ok: ${out.files.size} files match, ${out.built.report.totals['objects']} objects, no problems`);
    return;
  }
  console.error(`unknown command "${cmd}" (build, check, ai-roster, art-index)`);
  process.exit(2);
}

if (process.argv[1] !== undefined && /content\.ts$/.test(process.argv[1])) void main();
