// `npm run content -- footprints --zh-rules <dir>`: the footprint of every 2050 object, from the Zero Hour object it stands in for (solar.io, 2026-10-21: "give every 2050 object the footprint
// of its Zero Hour counterpart"). The 2050 archetypes gave structures about half Zero Hour's footprint, and the art is fitted to the footprint, so on Zero Hour's maps and camera the whole
// game drew at half size (docs/decisions.md, "2050 footprints follow Zero Hour").
//
// Local only, like the economy reference: it reads a rules import of solar.io's own install (`npm run gen -- import --data <install> --out <dir> --only rules`, never committed) and writes
// `tools/content/footprints.json`, which holds only the rounded sizes (every radius and height to the nearest even number) and the counterpart's id. The counterparts are the ones the unit
// art was sized against (`tools/skin-art/skin2050_zh_sizes.json`), plus `EXTRA` for the objects that table does not cover.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from './build-rules';
import { pascal } from './lib/factionDocs';

export interface Footprint { shape: 'sphere' | 'cylinder' | 'box'; majorRadius: number; minorRadius: number; height: number }
export interface FootprintsFile {
  schema: 'gen.footprints/0';
  note: string;
  objects: Record<string, { counterpart: string; geometry: Footprint }>;
}

export const FOOTPRINTS = 'tools/content/footprints.json';

/** Counterparts for the objects the unit-art size table has no row for. */
export const EXTRA: Record<string, string> = {
  'u2050.SupplyDock': 'zh.SupplyDock',
  'u2050.TankTrap': 'zh.ConcreteBarricade',
  'u2050.CargoDrone': 'zh.AmericaVehicleSentryDrone',
  'u2050.SwarmDrone': 'zh.AmericaVehicleBattleDrone',
  'u2050.Cipher': 'zh.ChinaInfantryHacker',
  'u2050.Wire': 'zh.ChinaInfantryHacker',
  'u2050.Tick': 'zh.GLAVehicleRocketBuggy',
  'u2050.VenomTick': 'zh.GLAVehicleRocketBuggy',
  'u2050.Ghost': 'zh.GLAVehicleRocketBuggy', // FI-7 R2: the Ghost Army decoy is drawn on the Tick's model, so the Tick's counterpart
  'u2050.Caravan': 'zh.GLAVehicleBattleBus', // FI-6c-13a: a packed Cache, drawn on the Ark's model, so the Ark's counterpart
};

/**
 * Objects that keep their archetype's footprint. The supply dock: Zero Hour's is 100 by 124, and the map generator places docks just outside the base pad (`buildListRadius + 20`), sized
 * for a 40-unit dock, so a Zero Hour-sized one sits on the AI's build list and the factory is never placed (native2050.test). It grows when the generator places docks by their size.
 */
/** Null Directive has no Zero Hour counterpart by design (docs/plans/2050-originality.md): every entry of its document keeps the archetype's own geometry. */
function nullDirectiveIds(): string[] {
  const doc = JSON.parse(readFileSync(new URL('../../docs/skins/2050/null-directive.json', import.meta.url), 'utf8')) as Record<string, { name: string }[]>;
  return [...(doc['units'] ?? []), ...(doc['structures'] ?? []), ...(doc['support'] ?? [])].map((e) => `u2050.${pascal(e.name)}`);
}
/** 2050 entries designed without a Zero Hour counterpart (docs/plans/2050-originality.md): the Aggressive-mode assets. They keep their archetype's footprint, like Null Directive. */
// generals-fray F8 to F12: the Heap, Mirage, Gnat, Buzzard and Locust Gnat have no Zero Hour counterpart either, so they keep their archetype's footprint
const ORIGINAL = ['u2050.ForwardRelay', 'u2050.ForgeCrawler', 'u2050.WarRig', 'u2050.Talon', 'u2050.Stratos', 'u2050.Rookery', 'u2050.Canopy', 'u2050.Heap', 'u2050.Mirage', 'u2050.Gnat', 'u2050.Buzzard', 'u2050.LocustGnat'];
export const KEEP = new Set<string>(['u2050.SupplyDock', ...nullDirectiveIds(), ...ORIGINAL, ...Object.keys((JSON.parse(readFileSync(new URL('./props.json', import.meta.url), 'utf8')) as { entries: Record<string, unknown> }).entries).map((n) => `u2050.prop.${n}`)]);

/**
 * The four capturable map structures (tools/content/objectives.json) have no Zero Hour counterpart; their design footprint is hand-written in `footprints.json` (even numbers, what stands on the
 * ground: the cannon's pad, the drone tower's mast, not the drones in the air). `footprintsFor` leaves them out and the `footprints` command carries the committed entries over.
 */
export const DESIGNED = new Set<string>(['u2050.obj.MisfireCannon', 'u2050.obj.DroneTower', 'u2050.obj.WarFactory', 'u2050.obj.SolarTower']);

/** To the nearest even number, at least 2: the sizes are Zero Hour's scale, not its exact numbers. */
export const even = (v: number): number => Math.max(2, 2 * Math.round(v / 2));

/** Every 2050 object's counterpart: the art size table first, then `EXTRA`. */
export function counterparts(repo = REPO): Record<string, string> {
  const sizes = JSON.parse(readFileSync(join(repo, 'tools/skin-art/skin2050_zh_sizes.json'), 'utf8')) as { units: Record<string, { zh: string }> };
  const out: Record<string, string> = {};
  for (const [id, u] of Object.entries(sizes.units)) out[id] = u.zh;
  for (const [id, zh] of Object.entries(EXTRA)) out[id] ??= zh;
  return out;
}

/** The footprints file for `ids`, from Zero Hour's object geometry by id. Throws for an object with no counterpart or a counterpart with no geometry. */
export function footprintsFor(ids: readonly string[], pairs: Record<string, string>, zhGeometry: (zhId: string) => Footprint | undefined): FootprintsFile {
  const objects: FootprintsFile['objects'] = {};
  const missing: string[] = [];
  for (const id of [...ids].sort()) {
    if (KEEP.has(id) || DESIGNED.has(id)) continue;
    const zh = pairs[id];
    const g = zh === undefined ? undefined : zhGeometry(zh);
    if (zh === undefined || g === undefined) { missing.push(`${id} (${zh ?? 'no counterpart'})`); continue; }
    objects[id] = { counterpart: zh, geometry: { shape: g.shape, majorRadius: even(g.majorRadius), minorRadius: even(g.minorRadius), height: even(g.height) } };
  }
  if (missing.length > 0) throw new Error(`no Zero Hour footprint for: ${missing.join(', ')}`);
  return {
    schema: 'gen.footprints/0',
    note: 'The footprint of each 2050 object: its Zero Hour counterpart\'s, rounded to even numbers. Written by `npm run content -- footprints --zh-rules <local import>`; the build reads it over the archetype\'s geometry.',
    objects,
  };
}

/** Reads a local rules import (`<dir>/zh-rules/rules/objects.json`) into a geometry lookup. */
export function zhGeometryFrom(dir: string): (zhId: string) => Footprint | undefined {
  const doc = JSON.parse(readFileSync(join(dir, 'zh-rules/rules/objects.json'), 'utf8')) as { entries: { id: string; geometry?: Footprint }[] };
  const byId = new Map(doc.entries.map((e) => [e.id, e.geometry]));
  return (zhId) => byId.get(zhId);
}

/** The committed footprints, or null when there are none yet. */
export function readFootprints(repo = REPO): FootprintsFile | null {
  try {
    return JSON.parse(readFileSync(join(repo, FOOTPRINTS), 'utf8')) as FootprintsFile;
  } catch {
    return null;
  }
}

export function writeFootprints(file: FootprintsFile, repo = REPO): void {
  writeFileSync(join(repo, FOOTPRINTS), `${JSON.stringify(file, null, 2)}\n`);
}
