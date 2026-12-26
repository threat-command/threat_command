// Reads and checks the committed campaign missions (docs/formats/mission.md): the files under content/campaign/act<n>/, their words, and the map and ruleset each one plays on.
// Node only. `npm run mission -- validate <file>` and `npm run content -- check` both come through here.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, decodeFolder } from '@threat-command/mapkit';
import { createPathProbe, fromMapPack } from '@threat-command/sim';
import { validateMission } from '@threat-command/packs';
import type { MapPaletteV0, MissionContext, MissionDoc, MissionMapInfo } from '@threat-command/packs';

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..');
export const CAMPAIGN_DIR = 'content/campaign';
const OBJECTS = 'content/packs/u2050-rules/rules/objects.json';
const WEAPONS = 'content/packs/u2050-rules/rules/weapons.json';
const FACTIONS = 'content/packs/u2050-rules/rules/factions.json';

/** The ids of a `kind: cards` words file: each `## <id>` line. */
export function cardIds(text: string): string[] {
  return [...text.matchAll(/^## (\S+)$/gm)].map((m) => m[1] as string);
}

/** The words file of a mission: its card ids, and the problems with the cards themselves (a card with no title or no text, or one listed twice). */
export function readWords(repo: string, id: string): { ids: Set<string>; problems: string[] } {
  const file = join(repo, CAMPAIGN_DIR, 'words', `${id}.md`);
  const problems: string[] = [];
  if (!existsSync(file)) return { ids: new Set(), problems: [`${relative(repo, file)}: the words file is missing`] };
  const text = readFileSync(file, 'utf8');
  if (!/^---\nkind: cards\n---\n/.test(text)) problems.push(`${relative(repo, file)}: needs the front matter "kind: cards"`);
  const ids = new Set<string>();
  for (const block of text.split(/^(?=## \S+$)/m).filter((b) => b.startsWith('## '))) {
    const lines = block.split('\n');
    const key = (lines[0] as string).slice(3).trim();
    if (ids.has(key)) problems.push(`${relative(repo, file)}: card "${key}" is listed twice`);
    ids.add(key);
    const rest = lines.slice(1).map((l) => l.trim()).filter((l) => l !== '');
    if (!rest.some((l) => /^title: \S/.test(l))) problems.push(`${relative(repo, file)}: card "${key}" has no title`);
    if (!rest.some((l) => !/^(kicker|title|topic):/.test(l))) problems.push(`${relative(repo, file)}: card "${key}" has no text`);
  }
  return { ids, problems };
}

/** The ids of the 2050 ruleset's objects, from the committed rules. */
export function templateIds(repo: string = REPO): Set<string> {
  const objects = JSON.parse(readFileSync(join(repo, OBJECTS), 'utf8')) as { entries: { id: string }[] };
  return new Set(objects.entries.map((e) => e.id));
}

/** The faction keys a mission names (`faction`, `sides`): the `baseSide` of each faction of the 2050 ruleset ("argent", "kiln", ...). */
export function factionIds(repo: string = REPO): Set<string> {
  const factions = JSON.parse(readFileSync(join(repo, FACTIONS), 'utf8')) as { entries: { baseSide: string }[] };
  return new Set(factions.entries.map((e) => e.baseSide));
}

/** What the spacing rule needs of the ruleset: each object's longest weapon range, and whether it is a structure. */
const lookupCache = new Map<string, Pick<MissionContext, 'weaponRange' | 'isStructure'>>();
export function rulesLookups(repo: string = REPO): Pick<MissionContext, 'weaponRange' | 'isStructure'> {
  const cached = lookupCache.get(repo);
  if (cached !== undefined) return cached;
  const objects = JSON.parse(readFileSync(join(repo, OBJECTS), 'utf8')) as { entries: { id: string; kinds: string[]; weaponSets?: { weapons: { ref: string }[] }[] }[] };
  const weapons = JSON.parse(readFileSync(join(repo, WEAPONS), 'utf8')) as { entries: { id: string; range: number }[] };
  const rangeOfWeapon = new Map(weapons.entries.map((w) => [w.id, w.range]));
  const byId = new Map(objects.entries.map((e) => [e.id, e]));
  const out = {
    weaponRange: (t: string): number => Math.max(0, ...(byId.get(t)?.weaponSets ?? []).flatMap((s) => s.weapons.map((w) => rangeOfWeapon.get(w.ref) ?? 0))),
    isStructure: (t: string): boolean => byId.get(t)?.kinds.includes('structure') === true,
  };
  lookupCache.set(repo, out);
  return out;
}

/** The playable bounds, start count and ground test of a core map, from the same compile and path probe the analyser uses. */
export async function mapInfoOf(slug: string): Promise<MissionMapInfo> {
  const dir = join(REPO, 'content/maps/core', slug);
  const files: Record<string, Uint8Array> = {};
  for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
  const folder = await decodeFolder(files);
  const palette = JSON.parse(readFileSync(join(REPO, 'content/maps/palettes', `${folder.doc.meta.requires.palette}.json`), 'utf8')) as MapPaletteV0;
  const compiled = await compile(folder, { palette });
  const probe = createPathProbe(fromMapPack({ map: compiled.map, heights: compiled.heights, cliffs: compiled.cliffs, roads: compiled.roads }));
  const [w, h] = compiled.map.boundaries[0] as [number, number];
  return { bounds: { minX: 0, minY: 0, maxX: w * 10, maxY: h * 10 }, starts: compiled.map.startPositions.length, startPositions: compiled.map.startPositions.map((s) => ({ x: s[0], y: s[1] })), passable: (x, y) => probe.isClear(x, y) };
}

/** Validates one mission file against the ruleset, its map and its words; a mission with `sides` is checked once for each side (the validator prefixes a fault of one side with `[side <id>]`). Returns the problems, each prefixed with the file. */
export async function checkMissionFile(repo: string, file: string, templates: ReadonlySet<string>): Promise<string[]> {
  const rel = relative(repo, file);
  let doc: unknown;
  try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return [`${rel}: not JSON (${(e as Error).message})`]; }
  const d = doc as Partial<MissionDoc>;
  const slug = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]*$/i.test(v);
  // a words id and a map slug become paths: only a plain slug (and, for the map, a real core map folder) gets that far; the validator names the fault
  const words = slug(d.words) ? readWords(repo, d.words) : { ids: new Set<string>(), problems: [] };
  const ctx: MissionContext = { templates, words: words.ids, spacing: true, factions: factionIds(repo), ...rulesLookups(repo) };
  if (slug(d.map?.core)) {
    const cores = readdirSync(join(repo, 'content/maps/core'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    if (!cores.includes(d.map.core)) return [`${rel}: $.map.core: there is no core map "${d.map.core}"`];
    ctx.map = await mapInfoOf(d.map.core);
  }
  const out = validateMission(doc, ctx);
  const problems = out.errors.map((e) => `${rel}: ${e.path}: ${e.message}`);
  if (typeof d.id === 'string' && !rel.endsWith(`/${d.id}.json`)) problems.push(`${rel}: $.id: "${d.id}" must match the file name`);
  if (typeof d.act === 'number' && !rel.includes(`/act${d.act}/`)) problems.push(`${rel}: $.act: ${d.act} does not match the folder`);
  problems.push(...checkAfter(repo, rel, d));
  return [...problems, ...words.problems];
}

/** The `after` list of one mission: each id must be a committed mission, not itself, and not of a later act. (The validator checks the list's shape; only the whole campaign knows the ids.) */
export function checkAfter(repo: string, rel: string, d: Partial<MissionDoc>): string[] {
  if (!Array.isArray(d.after)) return [];
  const known = new Map<string, number>();
  for (const f of missionFiles(repo)) {
    const m = JSON.parse(readFileSync(f, 'utf8')) as { id?: unknown; act?: unknown };
    if (typeof m.id === 'string' && typeof m.act === 'number') known.set(m.id, m.act);
  }
  const out: string[] = [];
  d.after.forEach((id, i) => {
    if (typeof id !== 'string' || id === d.id) return; // the validator names those
    const act = known.get(id);
    if (act === undefined) out.push(`${rel}: $.after[${i}]: "${id}" is not a committed mission`);
    else if (typeof d.act === 'number' && act > d.act) out.push(`${rel}: $.after[${i}]: "${id}" is in act ${act}, later than this mission's act ${d.act}`);
  });
  return out;
}

/** Every committed mission file (content/campaign/act<n>/*.json). */
export function missionFiles(repo: string = REPO): string[] {
  const root = join(repo, CAMPAIGN_DIR);
  if (!existsSync(root)) return [];
  const out: string[] = [];
  for (const a of readdirSync(root, { withFileTypes: true })) {
    if (!a.isDirectory() || !/^act\d+$/.test(a.name)) continue;
    for (const f of readdirSync(join(root, a.name)).sort()) if (f.endsWith('.json')) out.push(join(root, a.name, f));
  }
  return out;
}

/** The check step of `npm run content -- check`: every committed mission validates, and each mission id is used once. */
export async function checkMissions(repo: string = REPO, templates: ReadonlySet<string> = templateIds(repo)): Promise<string[]> {
  const problems: string[] = [];
  const seen = new Map<string, string>();
  for (const f of missionFiles(repo)) {
    problems.push(...(await checkMissionFile(repo, f, templates)));
    const id = (JSON.parse(readFileSync(f, 'utf8')) as { id?: string }).id;
    if (typeof id === 'string') {
      const prev = seen.get(id);
      if (prev !== undefined) problems.push(`${relative(repo, f)}: mission id "${id}" is also used by ${prev}`);
      seen.set(id, relative(repo, f));
    }
  }
  return problems;
}
