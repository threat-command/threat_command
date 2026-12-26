// Garrisonable neutral buildings (docs/plans/2050-objectives-build.md section 3, slice O5; solar.io, 2026-12-12: "All four line infantry").
// Each civic prop named in tools/content/garrisons.json also gets a variant, `u2050.garrison.<Prop>`: the prop's geometry and health with Zero Hour's garrison module on it.
//   - Who goes in: the kind `garrisoner`, which the four line infantry (Warden, Partisan, Levy, Stalker) carry; no other unit has it. Kiln's Blockhouse keeps `infantry`.
//   - Whose it is: the garrison module hands an occupied building to its first occupant's player and back to the neutral owner when it empties; nothing here sets an owner.
//   - Why it can be attacked: it is not a `prop` and not `unattackable`, so once a player holds it the other side's units pick it as an enemy structure. The Needle's garrison shot works as on any garrison.
//   - How it ends: `garrisonableUntilDestroyed` keeps riders in until it falls; the module then hurts each rider by `damagePercentToUnits` (50: they come out at half health) and puts them out.
//   - `immuneToCapture`: you take it by entering it, never by the capture command.
// The picture finds the model through `propModelOf` (apps/game/src/render/propStandIns.ts), which maps `u2050.garrison.X` to `u2050.prop.X`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ArchetypeLibrary } from './archetypes';

type Rec = Record<string, unknown>;

export interface GarrisonFile {
  schema: 'gen.garrisons/0';
  note: string;
  riderKind: string;
  riders: string[];
  damagePercentToUnits: number;
  capacity: Record<string, number>;
  props: string[];
}

/** What `addGarrisons` reads and extends: the pieces of the ruleset build it works on. */
export interface GarrisonContext {
  repo: string;
  ns: string;
  lib: ArchetypeLibrary;
  /** The objects built so far: the props are in it, and the four infantry. The variants are pushed here. */
  objects: Rec[];
  commandSets: Rec[];
  /** Registers a command (the build's `cmd`) and returns its id. */
  cmd: (id: string, action: string) => string;
  /** The ids that have no model of their own and are drawn from a stand-in: each variant is added. */
  standIns: string[];
  report: { entries: { id: string; archetype: string; kind: string; fromDocs: string[]; fromArchetype: Record<string, unknown> }[] };
}

export const readGarrisons = (repo: string): GarrisonFile => JSON.parse(readFileSync(join(repo, 'tools/content/garrisons.json'), 'utf8')) as GarrisonFile;

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The id of a prop's variant. */
export const garrisonIdOf = (ns: string, prop: string): string => `${ns}.garrison.${prop}`;

/** Adds the `garrisoner` kind to the line infantry and one garrisonable variant of every listed prop. Returns the variant ids, in file order. */
export function addGarrisons(ctx: GarrisonContext): string[] {
  const g = readGarrisons(ctx.repo);
  const classes = (JSON.parse(readFileSync(join(ctx.repo, 'tools/content/props.json'), 'utf8')) as { entries: Record<string, { class: string }> }).entries;
  const byId = new Map(ctx.objects.map((o) => [String(o['id']), o]));
  for (const id of g.riders) {
    const o = byId.get(id);
    if (o === undefined) throw new Error(`garrisons.json: rider ${id} is not an object of the ruleset`);
    o['kinds'] = [...new Set([...(o['kinds'] as string[]), g.riderKind])];
  }
  const setId = `${ctx.ns}.Set_Garrison`;
  ctx.commandSets.push({ id: setId, slots: [{ slot: 1, command: ctx.cmd(`${ctx.ns}.Cmd_Evacuate`, 'evacuate') }] });
  const ids: string[] = [];
  for (const name of g.props) {
    const propId = `${ctx.ns}.prop.${name}`;
    const prop = byId.get(propId);
    const cls = classes[name]?.class;
    if (prop === undefined || cls === undefined) throw new Error(`garrisons.json: ${name} is not a prop of tools/content/props.json`);
    const max = g.capacity[cls];
    if (max === undefined) throw new Error(`garrisons.json: no capacity for class "${cls}" (${name})`);
    const id = garrisonIdOf(ctx.ns, name);
    const v = clone(prop);
    v['id'] = id;
    v['kinds'] = [...new Set([...(prop['kinds'] as string[]).filter((k) => k !== 'prop' && k !== 'unattackable'), 'selectable', 'garrisonableUntilDestroyed', 'immuneToCapture'])];
    v['commandSet'] = setId;
    const contain = clone(ctx.lib.components['container.garrison']!) as unknown as Rec;
    contain['config'] = { ...(contain['config'] as Rec), containMax: max, allowInsideKindOf: [g.riderKind], allowAlliesInside: true, allowNeutralInside: true, allowEnemiesInside: false, damagePercentToUnits: g.damagePercentToUnits };
    (v['components'] as Rec[]).push(contain);
    ctx.objects.push(v);
    ctx.standIns.push(id);
    ids.push(id);
    ctx.report.entries.push({ id, archetype: 'built-in', kind: 'map', fromDocs: [], fromArchetype: { from: propId, class: cls, containMax: max, damagePercentToUnits: g.damagePercentToUnits } });
  }
  return ids;
}
