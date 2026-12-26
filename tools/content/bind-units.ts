// `npm run content -- bind`: the shipped 2050 unit packs (DS-1, `gen.content-index/0`) bound to the ids of the `u2050` ruleset.
//
// The shipped index names every unit's art by an id (`u2050.Sabre`), its wreck (`u2050.SabreWreck`) and the groups the downloader fetches: the game-zoom art (`unit:`, LOD1) and the optional
// close-up (`closeup:`, LOD0). A ruleset object is bound to the art with its own id; nothing is guessed, so an object without art is reported (it keeps the engine's stand-in) and so is art
// no object uses. The result, `unit-bindings.json` (`gen.unit-bindings/0`), is what the page reads to know which template wears which model, and what the tests read to hold the two sets apart.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { validateContentIndex } from '@threat-command/packs';
import type { ContentIndexV0 } from '@threat-command/packs';
import { glbExtent, glbHull } from './lib/glbBounds';
import type { MeshoptDecoderLike } from './lib/glbBounds';
import type { MuzzleFile } from './muzzles';
import type { MuzzlePoint as MuzzlePointData } from './lib/glbMuzzle';

export interface UnitBinding {
  /** The unit id the downloader asks for: always the ruleset id. */
  art: string;
  pack: string;
  /** The group of the game-zoom art (LOD1 models, textures, animations), and of the optional close-up (LOD0). */
  group: string;
  closeup: string | null;
  /** The wreck unit's id, or null when the unit leaves none (infantry, drones that are not shipped). */
  wreck: string | null;
  /** Engine world units per model unit: the art (and its wreck) is drawn at this scale on the object's footprint (`art-scale.json`, `scaleOf`). */
  scale: number;
  /** Degrees about the up axis the art is turned on its footprint, when the model came out turned (`art-scale.json` `turnDeg`); absent for none. */
  turnDeg?: number;
  /**
   * Where the art's own origin sits relative to the object's, model units in the model's frame (x forward, y up, z to the right; `art-scale.json` `offset`): a model centred on its
   * bounding box whose blocking part (the war factory's hall) is off centre is drawn this far forward, so the footprint stays on the part that blocks; absent for a model drawn on its origin.
   */
  offset?: [number, number, number];
  /** Per-axis multipliers on `scale`, in the model's own axes (x, up, z), for art drawn at a different shape from the one it was made in (`art-scale.json` `stretchTo`); absent for none. */
  stretch?: [number, number, number];
  /** A colour multiplier (linear RGB) the client puts on this template's art, per mesh, so two templates can wear one art in different colours (`art-scale.json` `tint`); absent for none. */
  tint?: [number, number, number];
  /** Where a shot leaves the model, for an armed object (`muzzles.json`, `npm run content -- muzzles`): the model's size and one point per barrel, model units (`MuzzleFile`). */
  muzzle?: { bounds: { min: [number, number, number]; max: [number, number, number] }; points: MuzzlePointData[]; fire?: { clip: string; from: number; to: number } };
  /** Where a supply source's crate pile stands on its deck (`pile-places.json`): model frame `at`, and `local` in the rest frame of the node `follow` that carries it. */
  pile?: { at: [number, number, number]; follow: string; local: [number, number, number] };
  /** Where units leave a structure (the war factory's door): the model's exit node and its rest position, model frame, model units (`muzzles.json` `exits`, `npm run content -- exits`). */
  exit?: { node: string; at: [number, number, number] };
}
export interface UnitBindingsFile {
  schema: 'gen.unit-bindings/0';
  game: string;
  /** The version of the content index the bindings were made from. */
  index: string;
  /** What `scale` means, so the file explains itself to whoever reads it. */
  scaleUnit: 'engine world units per model unit';
  bindings: Record<string, UnitBinding>;
  /** Ruleset objects (buildable or placed by the game) with no art in the index: they draw as stand-ins. */
  unbound: string[];
  /** Helper objects (a repair field, an eye, a charge) that deliberately have no model: the client draws nothing for them, not the stand-in (G10). */
  noModel: string[];
  /** Art ids no object of the ruleset uses, wrecks excluded. */
  unused: string[];
}

export class BindError extends Error {}

/** The slice of a content index the binding needs, as it is committed (`art-index.json`): ids, packs and groups only, no hashes. */
export interface ArtIndex {
  schema: 'gen.art-index/0'; version: string; units: Record<string, { pack: string; group: string; closeup: string | null }>;
  /** The game-zoom model's size in model units, [x, y, z] in glTF space (x the length, y the height, z the width), of each unit id and wreck id (`npm run content -- art-index`). */
  extents?: Record<string, [number, number, number]>;
  /** The convex hull of the model's top-down silhouette, [x, z] in model units, of each structure (`npm run content -- art-index`): what the footprints are fitted to (`fit-footprints.ts`). */
  hulls?: Record<string, [number, number][]>;
}

export function artIndexOf(index: ContentIndexV0): ArtIndex {
  const units: ArtIndex['units'] = {};
  // map props (`prop:<Name>` groups) are drawn by the prop layer straight from the release index, at world scale: they are not bound, scaled or footprint-fitted here (docs/tools/map-props.md)
  for (const [id, u] of Object.entries(index.units).sort(([a], [b]) => (a < b ? -1 : 1))) if (!u.group.startsWith('prop:')) units[id] = { pack: u.pack, group: u.group, closeup: u.closeup ?? null };
  return { schema: 'gen.art-index/0', version: index.version, units };
}

export function readArtIndex(path: string): ArtIndex {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  if ((raw as { schema?: string }).schema === 'gen.art-index/0') return raw as ArtIndex;
  const v = validateContentIndex(raw);
  if (!v.ok || v.value === undefined) throw new BindError(`${path}: not a content index: ${v.errors.slice(0, 3).map((e) => `${e.path} ${e.message}`).join('; ')}`);
  return artIndexOf(v.value);
}

export type ArtClass = 'infantry' | 'vehicle' | 'aircraft' | 'structure';
/** What the scale of an object's art is fitted to: its class and footprint (the ruleset's geometry). */
/** `counterpart`: the bounding box of the Zero Hour model the object replaces (`tools/skin-art/skin2050_zh_sizes.json`, world units), for `bulkCap`. */
export interface BindObject { id: string; cls: ArtClass; footprint: { majorRadius: number; minorRadius: number; height: number }; counterpart?: { length: number; width: number; height: number }; capExempt?: boolean;
  /** A helper object that draws nothing: bound to no art, and not reported as unbound. */
  noModel?: boolean;
  /** An object that wears another object's art (a decoy building wears the real one's): the id whose art, wreck and scale it takes. */
  artOf?: string }
export interface ArtScaleConfig {
  schema: 'gen.art-scale/0';
  ratios: Record<ArtClass, number>;
  heightRatios: Partial<Record<ArtClass, number>>;
  packs: Record<string, number>;
  overrides: Record<string, number>;
  fallback: number;
  /** Per object: a multiplier on the fitted factor, drawing the art larger (or smaller) than the class ratios put it. Visual only: a unit's ruleset footprint does not follow its art. */
  grow?: Record<string, number>;
  /** Per class: a multiplier on every object of it, on top of its own `grow`. Visual only, like `grow`. */
  growClass?: Partial<Record<ArtClass, number>>;
  /** Per object: degrees about the up axis that bring a model generated turned back square to its heading (seen from above, counter-clockwise positive). */
  turnDeg?: Record<string, number>;
  /** Per object: model units the art is shifted in its own frame (x forward, y up, z right) before it is drawn, for a model centred on its bounding box whose blocking part is off centre (the war factory's hall in front of its apron). */
  offset?: Record<string, [number, number, number]>;
  /** Classes drawn no bulkier than their Zero Hour counterpart: the geometric mean of the length, width and height ratios at most `bulkOf` (shrinks only). */
  bulkCap?: ArtClass[];
  /** The size `bulkCap` holds a model to, as a fraction of its counterpart's (default 1). */
  bulkOf?: number;
  /** Per object: drawn at exactly this fraction of its Zero Hour counterpart's size (grown or shrunk), where fitting to the footprint went wrong (2026-10-23 review: the Bandit drew 6 long against the Technical's 45). */
  bulkTo?: Record<string, number>;
  /** Per object: drawn this tall (world units), for a model whose proportions fight its footprint (the Kiln Wall, 6.6 tall against Zero Hour's 12). */
  heightTo?: Record<string, number>;
  /** Per object: the size (world units) the art is drawn at: `length` along the heading, `height`, `thickness` across it. The model's longer ground axis is taken as its length (the model is turned square by `turnDeg`), so the art is stretched to this shape, not scaled evenly (the Hardline wall: a 60 by 8 by 20 barrier from a model 4.5 long, 1.9 wide, 3.7 tall). */
  stretchTo?: Record<string, { length: number; height: number; thickness: number }>;
  /** Per object: wears the art of this other object (like a decoy building wears the real one's), for an object the ruleset builds as a plain stand-in (the Venom trap wears the Partisan Trap's). */
  artOf?: Record<string, string>;
  /** Per object: a colour multiplier (linear RGB) on its art, so it reads apart from the object whose art it wears. */
  tint?: Record<string, [number, number, number]>;
  /** Per object: the release's unit id its art ships under, where the ruleset renamed the object and the art kept its old name (the FI-6c-1 Fray renames: the Workshop's art is `u2050.Compound`). Unlike `artOf` it is not a decoy: the object keeps its own Zero Hour counterpart for sizing. Empty once the release ships under the new ids. */
  renamedArt?: Record<string, string>;
}

export function readArtScale(path: string): ArtScaleConfig {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as ArtScaleConfig;
  if (raw.schema !== 'gen.art-scale/0') throw new BindError(`${path}: not a gen.art-scale/0 file`);
  return raw;
}

/** The class of a ruleset object from its kinds (infantry before aircraft before structure; everything else drives or crawls like a vehicle). */
export function artClassOf(kinds: readonly string[]): ArtClass {
  if (kinds.includes('infantry')) return 'infantry';
  if (kinds.includes('aircraft')) return 'aircraft';
  if (kinds.includes('structure')) return 'structure';
  return 'vehicle';
}

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/** The `stretch` field of a binding: the per-axis multipliers on `scale` that draw the model at the `stretchTo` size of the object (model axes x, up, z; the longer ground axis is the length). Empty for an object with none. */
export function stretchOf(cfg: ArtScaleConfig, id: string, extent: readonly [number, number, number] | undefined, scale: number): { stretch?: [number, number, number] } {
  const to = cfg.stretchTo?.[id];
  if (to === undefined || extent === undefined) return {};
  const [x, y, z] = extent;
  const zLong = z >= x;
  const sx = (zLong ? to.thickness : to.length) / (x * scale);
  const sz = (zLong ? to.length : to.thickness) / (z * scale);
  return { stretch: [round3(sx), round3(to.height / (y * scale)), round3(sz)] };
}

/**
 * Engine world units per model unit for one object. Infantry are fitted by height (the model's height is `ratios.infantry` times the geometry's, Zero Hour's median); everything
 * else by length (the model's longer horizontal side is `ratios[class]` times the footprint's full length) and no taller than `heightRatios[class]` times the geometry's height.
 */
export function scaleOf(o: BindObject, pack: string, extent: readonly [number, number, number] | undefined, cfg: ArtScaleConfig): number {
  const fitted = fittedScaleOf(o, pack, extent, cfg);
  const grow = (cfg.grow?.[o.id] ?? 1) * (cfg.growClass?.[o.cls] ?? 1);
  return grow === 1 ? fitted : round3(fitted * grow);
}

/** `scaleOf` before the object's own `grow` and its class's `growClass`. */
function fittedScaleOf(o: BindObject, pack: string, extent: readonly [number, number, number] | undefined, cfg: ArtScaleConfig): number {
  const override = cfg.overrides[o.id];
  if (override !== undefined) return override;
  if (extent === undefined) return cfg.fallback * (cfg.packs[pack] ?? 1);
  const [x, y, z] = extent;
  const g = o.footprint;
  let s: number;
  if (o.cls === 'infantry') s = (cfg.ratios.infantry * g.height) / y;
  else {
    const byLength = (cfg.ratios[o.cls] * 2 * Math.max(g.majorRadius, g.minorRadius)) / Math.max(x, z);
    const cap = cfg.heightRatios[o.cls];
    s = cap === undefined ? byLength : Math.min(byLength, (cap * g.height) / y);
    s *= bulkFactor(o, extent, s, cfg);
    const h = cfg.heightTo?.[o.id];
    if (h !== undefined) s = h / y;
  }
  return round3(s * (cfg.packs[pack] ?? 1));
}

/**
 * How much to shrink a model drawn at `s` so it is no bigger than `bulkOf` of its Zero Hour counterpart (1 when it is not, or has none). Fitted to the footprint by length, a 2050 building
 * came out as long as Zero Hour's but up to twice as tall and solid to its edges (the Data Center 85 tall against 43): the cube root of the volume ratio of the two bounding boxes.
 */
export function bulkFactor(o: BindObject, extent: readonly [number, number, number], s: number, cfg: ArtScaleConfig): number {
  const c = o.counterpart;
  if (c === undefined) return 1;
  const [x, y, z] = extent;
  const size = Math.cbrt(((Math.max(x, z) * s) / Math.max(c.length, c.width)) * ((Math.min(x, z) * s) / Math.min(c.length, c.width)) * ((y * s) / c.height));
  const to = cfg.bulkTo?.[o.id];
  if (to !== undefined) return to / size;
  if (o.capExempt || !(cfg.bulkCap ?? []).includes(o.cls)) return 1;
  const target = cfg.bulkOf ?? 1;
  return size > target ? target / size : 1;
}

/**
 * An exit node as a point of the object's own frame (x along its heading, y to its left, z up from the ground, world units): the node's rest position turned the way the client turns the art onto
 * its footprint (`turnDeg`, `turnSign` as `fit-footprints.ts` reads them) and drawn at the binding's scale. The model's z is to the right, the sim's y to the left. Ground level: units leave on the ground.
 * `offset` is the model's own shift (`UnitBinding.offset`): the node moves with the drawn model, so its point in the object's frame moves too.
 */
export function exitPoint(exit: { at: readonly [number, number, number] }, scale: number, turnDeg = 0, turnSign: 1 | -1 = 1, offset?: readonly [number, number, number]): { x: number; y: number; z: number } {
  const t = (turnSign * turnDeg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const [mx0, , mz0] = exit.at;
  const mx = mx0 + (offset?.[0] ?? 0);
  const mz = mz0 + (offset?.[2] ?? 0);
  const x = mx * c + mz * s;
  const z = -mx * s + mz * c;
  const r1 = (v: number): number => Math.round(v * 10) / 10 + 0; // +0 turns -0 into 0
  return { x: r1(x * scale), y: r1(-z * scale), z: 0 };
}

/** `objects` are the ruleset's objects that should have art. */
export function bindUnits(objects: readonly BindObject[], art: ArtIndex, cfg: ArtScaleConfig, game = '2050', muzzles: MuzzleFile | null = null): UnitBindingsFile {
  const bindings: Record<string, UnitBinding> = {};
  const unbound: string[] = [];
  const noModel: string[] = [];
  const used = new Set<string>();
  for (const o of [...objects].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const id = o.id;
    if (o.noModel === true) { noModel.push(id); continue; }
    const artId = o.artOf ?? cfg.artOf?.[id] ?? cfg.renamedArt?.[id] ?? id;
    const u = art.units[artId];
    if (u === undefined) { unbound.push(id); continue; }
    const wreck = `${artId}Wreck`;
    // an object drawn on another's model (`artOf`) is sized as that model, then by its own `grow`
    const ownGrow = artId === id ? undefined : cfg.grow?.[id];
    const fittedScale = scaleOf({ ...o, id: artId }, u.pack, art.extents?.[artId], cfg);
    const bindingScale = ownGrow === undefined ? fittedScale : round3(fittedScale * ownGrow);
    bindings[id] = { art: artId, pack: u.pack, group: u.group, closeup: u.closeup, wreck: art.units[wreck] === undefined ? null : wreck, scale: bindingScale, ...(cfg.turnDeg?.[artId] ? { turnDeg: cfg.turnDeg[artId] } : {}), ...(cfg.offset?.[artId] === undefined ? {} : { offset: cfg.offset[artId] }), ...stretchOf(cfg, id, art.extents?.[artId], bindingScale), ...(cfg.tint?.[id] === undefined ? {} : { tint: cfg.tint[id] }), ...(muzzles?.models[artId] === undefined ? {} : { muzzle: { bounds: muzzles.models[artId]!.bounds, points: muzzles.models[artId]!.muzzles, ...(muzzles.models[artId]!.fire === undefined ? {} : { fire: muzzles.models[artId]!.fire }) } }), ...(muzzles?.piles?.[artId] === undefined ? {} : { pile: { at: muzzles.piles[artId]!.at, follow: muzzles.piles[artId]!.follow, local: muzzles.piles[artId]!.local } }), ...(muzzles?.exits?.[artId] === undefined ? {} : { exit: { node: muzzles.exits[artId]!.node, at: muzzles.exits[artId]!.at } }) };
    used.add(artId);
    if (art.units[wreck] !== undefined) used.add(wreck);
  }
  const unused = Object.keys(art.units).filter((id) => !used.has(id)).sort();
  return { schema: 'gen.unit-bindings/0', game, index: art.version, scaleUnit: 'engine world units per model unit', bindings, unbound, noModel, unused };
}

/** The game-zoom model file of every unit (and wreck) in a release directory, as a path; a unit whose default state shows no model is left out. */
function modelFilesOfRelease(indexPath: string): Map<string, string> {
  const dir = dirname(indexPath);
  const index = JSON.parse(readFileSync(indexPath, 'utf8')) as ContentIndexV0;
  const out = new Map<string, string>();
  for (const [id, u] of Object.entries(index.units).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const pack = index.packs[u.pack] as unknown as Record<string, { hash: string }>;
    const vs = pack[`visual-states/${id}.json`];
    if (vs === undefined) continue;
    const doc = JSON.parse(readFileSync(join(dir, 'c', vs.hash), 'utf8')) as { parts: { defaultState: number; states: { model: string | null }[] }[] };
    const part = doc.parts[0];
    const model = part?.states[part.defaultState]?.model;
    const file = model === null || model === undefined ? undefined : pack[model];
    if (file !== undefined && existsSync(join(dir, 'c', file.hash))) out.set(id, join(dir, 'c', file.hash));
  }
  return out;
}

/** The top-down silhouette hull of the game-zoom model of each of `ids` in a release directory, [x, z] in model units to 3 decimals; an id with no model, or a skinned one, is left out. */
export function hullsOfRelease(indexPath: string, ids: ReadonlySet<string>, meshopt?: MeshoptDecoderLike): Record<string, [number, number][]> {
  const out: Record<string, [number, number][]> = {};
  for (const [id, path] of modelFilesOfRelease(indexPath)) {
    if (!ids.has(id)) continue;
    try { out[id] = glbHull(new Uint8Array(readFileSync(path)), meshopt).map(([x, z]) => [round3(x), round3(z)] as [number, number]); } catch { /* skinned or empty: no hull */ }
  }
  return out;
}

/** The sizes of every unit's game-zoom model (and wreck) in a shipped release directory (`packs/2050-dist`): the default state of each unit's visual states names the model. */
export function extentsOfRelease(indexPath: string, meshopt?: MeshoptDecoderLike): Record<string, [number, number, number]> {
  const dir = dirname(indexPath);
  const index = JSON.parse(readFileSync(indexPath, 'utf8')) as ContentIndexV0;
  const out: Record<string, [number, number, number]> = {};
  for (const [id, u] of Object.entries(index.units).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const pack = index.packs[u.pack] as unknown as Record<string, { hash: string }>;
    const vs = pack[`visual-states/${id}.json`];
    if (vs === undefined) continue;
    const doc = JSON.parse(readFileSync(join(dir, 'c', vs.hash), 'utf8')) as { parts: { defaultState: number; states: { model: string | null }[] }[] };
    const part = doc.parts[0];
    const model = part?.states[part.defaultState]?.model;
    const file = model === null || model === undefined ? undefined : pack[model];
    const path = file === undefined ? '' : join(dir, 'c', file.hash);
    if (path === '' || !existsSync(path)) continue;
    const e = glbExtent(new Uint8Array(readFileSync(path)), meshopt);
    out[id] = [round3(e[0]), round3(e[1]), round3(e[2])];
  }
  return out;
}

/** Problems of a bindings file against the ruleset's objects and the art index: a binding for an object the ruleset lacks, art the index lacks, a wreck link that points nowhere. */
export function checkBindings(file: UnitBindingsFile, objectIds: ReadonlySet<string>, art: ArtIndex, aliases: Readonly<Record<string, string>> = {}): string[] {
  const out: string[] = [];
  for (const [id, b] of Object.entries(file.bindings)) {
    if (!objectIds.has(id)) out.push(`${id}: bound, but the ruleset has no such object`);
    if (art.units[b.art] === undefined) out.push(`${id}: art "${b.art}" is not in the index`);
    if (b.wreck !== null && art.units[b.wreck] === undefined) out.push(`${id}: wreck "${b.wreck}" is not in the index`);
    if (b.art !== (aliases[id] ?? id)) out.push(`${id}: bound to "${b.art}" (an object wears the art of its own id${aliases[id] === undefined ? '' : `, or of "${aliases[id]}" for a decoy`})`);
    if (!(b.scale > 0) || !Number.isFinite(b.scale)) out.push(`${id}: scale ${String(b.scale)} is not a positive number`);
  }
  for (const id of file.unbound) if (file.bindings[id] !== undefined) out.push(`${id}: both bound and unbound`);
  for (const id of file.noModel) {
    if (!objectIds.has(id)) out.push(`${id}: listed as having no model, but the ruleset has no such object`);
    if (file.bindings[id] !== undefined || file.unbound.includes(id)) out.push(`${id}: both has no model and is bound or unbound`);
  }
  return out;
}
