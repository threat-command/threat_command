// `npm run content -- value`: the design value of every buildable armed unit, for the person tuning prices (docs/plans/2050-rules-pass.md section 3.5). It reports from the committed rules and writes nothing.
//
//   value = sqrt(dps against the intended target x health) x sqrt(range / 150)      per $1,000 of cost
//
// Under Lanchester's square law that is the quantity cost has to track for two units to trade evenly; area damage and range make a short-range unit beat it, which is intended. The intended
// target of a unit is the armour class (infantry, vehicle, structure, aircraft, defence) its best weapon does the most damage per second to, among the classes the weapon can hit.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from './build-rules';

export interface ValueRow { id: string; faction: string; cost: number; hp: number; weapon: string; target: string; dps: number; range: number; value: number; perThousand: number }

type Rec = Record<string, any>;

/** Targets of a weapon (`ground`, `airborneVehicle` ...) that make an armour class a legal intended target. */
const CLASSES: { armor: string; needs: (targets: string[]) => boolean }[] = [
  { armor: 'Infantry', needs: (t) => t.includes('ground') },
  { armor: 'Vehicle', needs: (t) => t.includes('ground') },
  { armor: 'Structure', needs: (t) => t.includes('ground') },
  { armor: 'Defense', needs: (t) => t.includes('ground') },
  { armor: 'Aircraft', needs: (t) => t.includes('airborneVehicle') },
];

/** Damage per second of a weapon at 100% armour: shots of `damage.primary` every `delay`, with a clip that reloads in `clipReloadMs` after `clipSize` shots (0: no clip). */
export function dpsOf(w: Rec): number {
  const shot = w['damage']['primary'] as number;
  const delay = Math.max(1, (w['delayBetweenShotsMs']['min'] + w['delayBetweenShotsMs']['max']) / 2);
  const clip = w['clipSize'] as number;
  const cycle = clip > 0 ? Math.max(delay, (clip - 1) * delay + (w['clipReloadMs'] as number)) : delay;
  return (shot * (clip > 0 ? clip : 1) * 1000) / cycle;
}

export function valueTable(objects: readonly Rec[], weapons: readonly Rec[], armors: readonly Rec[]): ValueRow[] {
  const weaponById = new Map(weapons.map((w) => [w['id'] as string, w]));
  const armorById = new Map(armors.map((a) => [a['id'] as string, a['damagePercent'] as Record<string, number>]));
  const rows: ValueRow[] = [];
  for (const o of objects) {
    if (o['category'] !== 'unit' || o['buildable'] !== 'yes' || !(o['cost']?.['money'] > 0)) continue;
    const refs = ((o['weaponSets'] as Rec[])[0]?.['weapons'] as Rec[] | undefined) ?? [];
    const hp = ((o['components'] as Rec[]).find((c) => c['key'] === 'body')?.['config']?.['maxHealth'] as number | undefined) ?? 0;
    let best: ValueRow | null = null;
    for (const ref of refs) {
      const w = weaponById.get(ref['ref'] as string);
      if (w === undefined || !(w['damage']['primary'] > 0)) continue;
      const dps = dpsOf(w);
      for (const c of CLASSES) {
        if (!c.needs(w['targets'] as string[])) continue;
        const pct = armorById.get(`u2050.Armor_${c.armor}`)?.[w['damage']['type'] as string] ?? 100;
        const vs = (dps * pct) / 100;
        const range = w['range'] as number;
        const value = Math.sqrt(vs * hp) * Math.sqrt(range / 150);
        if (best === null || value > best.value) best = { id: o['id'], faction: String(o['faction']).replace('u2050.Faction', ''), cost: o['cost']['money'], hp, weapon: String(w['id']).replace('u2050.Weapon_', ''), target: c.armor, dps: vs, range, value, perThousand: (value / o['cost']['money']) * 1000 };
      }
    }
    if (best !== null) rows.push(best);
  }
  return rows.sort((a, b) => a.faction.localeCompare(b.faction) || b.perThousand - a.perThousand);
}

export function renderValue(rows: readonly ValueRow[]): string {
  const L = ['| unit | faction | cost | hp | weapon | vs | dps | range | value | value per $1000 |', '|---|---|---|---|---|---|---|---|---|---|'];
  for (const r of rows) L.push(`| ${r.id.replace('u2050.', '')} | ${r.faction} | ${r.cost} | ${r.hp} | ${r.weapon} | ${r.target} | ${r.dps.toFixed(1)} | ${r.range} | ${r.value.toFixed(1)} | ${r.perThousand.toFixed(1)} |`);
  const byFaction = new Map<string, number[]>();
  for (const r of rows) byFaction.set(r.faction, [...(byFaction.get(r.faction) ?? []), r.perThousand]);
  L.push('', ...[...byFaction].map(([f, v]) => `${f}: mean ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)} per $1000 over ${v.length} units`));
  return `${L.join('\n')}\n`;
}

/** The table of the committed rules. */
export function repoValueTable(repo = REPO): ValueRow[] {
  const read = (kind: string): Rec[] => (JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules', `${kind}.json`), 'utf8')) as { entries: Rec[] }).entries;
  return valueTable(read('objects'), read('weapons'), read('armors'));
}
