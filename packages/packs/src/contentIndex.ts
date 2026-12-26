// gen.content-index/0 (docs/formats/content-index.md, plan 12.1): the per-release index of shipped content. The ship step (tools/ship) writes it, the content downloader
// (packages/client/src/content) reads it. It maps every logical pack path to the SHA-256 of its bytes; the bytes live at `c/<sha256>` and never change under that name.
import { isSafePackPath } from './validate';
import type { ValidationIssue, ValidationResult } from './validate';

export const CONTENT_INDEX_SCHEMA = 'gen.content-index/0';

export interface ContentFileV0 {
  /** Lower-case hex SHA-256 of the file's bytes. */
  hash: string;
  size: number;
  /** The first group that names the file (informational: membership is `groups[g].files`). */
  group?: string;
  /** True when the ship step wrote the file (a rewritten visual state), not a byte-for-byte copy of the source. */
  derived?: boolean;
}

/** `kind`: what the group is. `core` is always fetched; `unit` is a unit's game-zoom art; `closeup` is the optional High detail set; `audio` is sounds. */
export type ContentGroupKind = 'core' | 'unit' | 'closeup' | 'audio';

export interface ContentGroupV0 {
  kind: ContentGroupKind;
  /** Total size of the group's distinct files, in bytes. */
  bytes: number;
  /** "pack:path" of every file the group needs (a file two groups need is listed in both). */
  files: string[];
  optional?: boolean;
  /** The level of detail the group's models are built for: `game` zoom or `close` up. */
  lod?: 'game' | 'close';
}

export interface ContentUnitV0 {
  /** The pack that holds the unit's `visual-states/<id>.json` and `bindings.json`. */
  pack: string;
  /** The `unit` group that holds the unit's art (a wreck unit shares the group of the unit that leaves it). */
  group: string;
  /** The optional `closeup` group, when the unit has a close-up model. */
  closeup?: string;
  /** A map prop's texture family (docs/plans/map-props-art.md 0: trees, rocks, village, vehicles, fences, bridge): its variants share one texture set, uploaded once. */
  family?: string;
}

export interface ContentIndexV0 {
  schema: typeof CONTENT_INDEX_SCHEMA;
  game: string;
  /** The release; it names the index file (`indexes/<version>.json`). */
  version: string;
  /** The oldest engine content version that reads this index (`major.minor`); the front door refuses an index newer than the engine. */
  engine: string;
  packs: Record<string, Record<string, ContentFileV0>>;
  groups: Record<string, ContentGroupV0>;
  units: Record<string, ContentUnitV0>;
  /** How the release was made (tool versions, config digest); free text, never read by the engine. */
  build?: Record<string, string>;
}

const HASH = /^[0-9a-f]{64}$/;
const VERSION = /^[A-Za-z0-9._-]{1,64}$/;
const KINDS: readonly string[] = ['core', 'unit', 'closeup', 'audio'];

/** "pack:path" -> [pack, path]; null when it is not that shape. */
export function splitRef(ref: string): [string, string] | null {
  const i = ref.indexOf(':');
  if (i <= 0) return null;
  const path = ref.slice(i + 1);
  return isSafePackPath(path) ? [ref.slice(0, i), path] : null;
}
export const makeRef = (pack: string, path: string): string => `${pack}:${path}`;

/** Compares two `major.minor` content versions: negative when a is older. */
export function compareEngineVersion(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 2; i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d !== 0) return d; }
  return 0;
}

export function validateContentIndex(v: unknown): ValidationResult<ContentIndexV0> {
  const errors: ValidationIssue[] = [];
  const bad = (path: string, message: string): void => { errors.push({ path, message }); };
  const o = v as Record<string, unknown> | null;
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return { ok: false, errors: [{ path: '', message: 'not an object' }] };
  if (o.schema !== CONTENT_INDEX_SCHEMA) bad('schema', `expected "${CONTENT_INDEX_SCHEMA}"`);
  if (typeof o.game !== 'string' || o.game === '') bad('game', 'a non-empty string');
  if (typeof o.version !== 'string' || !VERSION.test(o.version)) bad('version', 'letters, digits, ".", "_" and "-" only');
  if (typeof o.engine !== 'string' || !/^\d+\.\d+$/.test(o.engine)) bad('engine', 'a "major.minor" version');
  const packs = o.packs as Record<string, unknown> | undefined;
  const groups = o.groups as Record<string, unknown> | undefined;
  const units = o.units as Record<string, unknown> | undefined;
  if (typeof packs !== 'object' || packs === null) bad('packs', 'an object of packs');
  if (typeof groups !== 'object' || groups === null) bad('groups', 'an object of groups');
  if (typeof units !== 'object' || units === null) bad('units', 'an object of units');
  if (errors.length > 0) return { ok: false, errors };

  const have = new Set<string>();
  for (const [pack, files] of Object.entries(packs as Record<string, Record<string, unknown>>)) {
    if (!/^[A-Za-z0-9._-]+$/.test(pack)) bad(`packs.${pack}`, 'a pack name is letters, digits, ".", "_" and "-"');
    if (typeof files !== 'object' || files === null) { bad(`packs.${pack}`, 'an object of files'); continue; }
    for (const [path, f] of Object.entries(files)) {
      const at = `packs.${pack}.${path}`;
      if (!isSafePackPath(path)) { bad(at, 'not a safe pack path'); continue; }
      const e = f as Partial<ContentFileV0> | null;
      if (typeof e !== 'object' || e === null) { bad(at, 'not an object'); continue; }
      if (typeof e.hash !== 'string' || !HASH.test(e.hash)) bad(`${at}.hash`, 'a lower-case hex SHA-256');
      if (typeof e.size !== 'number' || !Number.isInteger(e.size) || e.size < 0) bad(`${at}.size`, 'a non-negative integer');
      have.add(makeRef(pack, path));
    }
  }
  for (const [id, gv] of Object.entries(groups as Record<string, unknown>)) {
    const at = `groups.${id}`;
    const g = gv as Partial<ContentGroupV0> | null;
    if (typeof g !== 'object' || g === null) { bad(at, 'not an object'); continue; }
    if (typeof g.kind !== 'string' || !KINDS.includes(g.kind)) bad(`${at}.kind`, `one of ${KINDS.join(', ')}`);
    if (typeof g.bytes !== 'number' || g.bytes < 0) bad(`${at}.bytes`, 'a non-negative number');
    if (!Array.isArray(g.files)) { bad(`${at}.files`, 'a list of "pack:path"'); continue; }
    for (const ref of g.files) if (typeof ref !== 'string' || !have.has(ref)) bad(`${at}.files`, `${String(ref)} is not a file of the index`);
  }
  for (const [id, uv] of Object.entries(units as Record<string, unknown>)) {
    const at = `units.${id}`;
    const u = uv as Partial<ContentUnitV0> | null;
    if (typeof u !== 'object' || u === null) { bad(at, 'not an object'); continue; }
    const g = groups as Record<string, unknown>;
    if (typeof u.pack !== 'string' || !(u.pack in (packs as object))) bad(`${at}.pack`, 'not a pack of the index');
    if (typeof u.group !== 'string' || !(u.group in g)) bad(`${at}.group`, 'not a group of the index');
    if (u.closeup !== undefined && (typeof u.closeup !== 'string' || !(u.closeup in g))) bad(`${at}.closeup`, 'not a group of the index');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, errors, value: o as unknown as ContentIndexV0 };
}

/** Every file of a group as [pack, path, entry]; throws on a name the index does not hold. */
export function filesOfGroup(index: ContentIndexV0, groupId: string): { pack: string; path: string; file: ContentFileV0 }[] {
  const g = index.groups[groupId];
  if (g === undefined) throw new Error(`the content index has no group "${groupId}"`);
  return g.files.map((ref) => {
    const sp = splitRef(ref);
    const file = sp === null ? undefined : index.packs[sp[0]]?.[sp[1]];
    if (sp === null || file === undefined) throw new Error(`group ${groupId} names ${ref}, which the index does not hold`);
    return { pack: sp[0], path: sp[1], file };
  });
}

/** What a release changes against the one before: the hashes a client must fetch, those it can drop. The unit is the hash: a file moved or renamed costs nothing. */
export function diffIndexes(before: ContentIndexV0 | null, after: ContentIndexV0): { fetch: { hash: string; size: number }[]; drop: string[]; keepBytes: number; fetchBytes: number } {
  const known = new Set<string>();
  if (before !== null) for (const files of Object.values(before.packs)) for (const f of Object.values(files)) known.add(f.hash);
  const next = new Map<string, number>();
  for (const files of Object.values(after.packs)) for (const f of Object.values(files)) next.set(f.hash, f.size);
  const fetch: { hash: string; size: number }[] = [];
  let keepBytes = 0;
  for (const [hash, size] of next) { if (known.has(hash)) keepBytes += size; else fetch.push({ hash, size }); }
  const drop = [...known].filter((h) => !next.has(h));
  return { fetch, drop, keepBytes, fetchBytes: fetch.reduce((a, f) => a + f.size, 0) };
}
