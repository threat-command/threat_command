// The faction design documents (`docs/skins/2050/<faction>.json`), read as typed data. They belong to the content owner: this module only reads them and refuses what it cannot use. It
// never writes them and takes no number from anywhere but their own fields.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const FACTIONS = ['argent', 'kiln', 'fray', 'null-directive'] as const;
export type FactionSlug = (typeof FACTIONS)[number];

export interface DocUnit {
  slug: string; name: string; kind: string; at?: string | null; cost: number; role: string; concept?: string;
  abilities: string[]; strong?: string; weak?: string; counter?: string; look?: string;
}
export interface DocStructure {
  slug: string; name: string; kind?: string; at?: string | null; cost: number; role: string; concept?: string; abilities: string[]; look?: string;
}
export interface DocSupport { slug: string; name: string; kind: string; from?: string; role: string; concept?: string; abilities?: string[]; look?: string }

export interface FactionDoc {
  faction: {
    name: string; slug: FactionSlug; index: number; identity: string;
    /** How the faction plays, one sentence each (the help's "How it plays" list); optional. */
    systems?: string[];
    /** The faction's two lobby modes and what each does for it (the help's "Modes"); optional. */
    modes?: Record<string, string>;
  };
  units: DocUnit[];
  structures: DocStructure[];
  /** `[name, where, description]` */
  upgrades: [string, string, string][];
  /** `[name, description]` */
  powers: [string, string][];
  promotions: Record<string, string>;
  support: DocSupport[];
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export class FactionDocError extends Error {}

/** Parses and checks one faction document; the message names the entry and the field that is wrong. */
export function parseFactionDoc(slug: string, raw: unknown): FactionDoc {
  if (!isRec(raw)) throw new FactionDocError(`${slug}: not an object`);
  const need = (cond: boolean, what: string): void => { if (!cond) throw new FactionDocError(`${slug}: ${what}`); };
  const f = raw['faction'];
  need(isRec(f) && typeof f['name'] === 'string' && f['slug'] === slug, 'faction.name and faction.slug must be present and the slug must match the file');
  for (const key of ['units', 'structures', 'upgrades', 'powers', 'support'] as const) need(Array.isArray(raw[key]), `${key} must be an array`);
  need(raw['generals'] === undefined, 'generals are gone from the documents (review step 2, task G): the four factions are the whole roster');
  const seen = new Set<string>();
  const checkEntry = (e: unknown, where: string): void => {
    need(isRec(e), `${where} is not an object`);
    const r = e as Record<string, unknown>;
    need(typeof r['slug'] === 'string' && typeof r['name'] === 'string', `${where} needs slug and name`);
    need(!seen.has(r['slug'] as string), `${where}: duplicate slug "${r['slug']}"`);
    seen.add(r['slug'] as string);
    if (where !== 'support') need(typeof r['cost'] === 'number' && Number.isFinite(r['cost']) && (r['cost'] as number) >= 0, `${where} "${r['slug']}" needs a numeric cost`);
    need(Array.isArray(r['abilities'] ?? []), `${where} "${r['slug']}": abilities must be an array`);
  };
  for (const u of raw['units'] as unknown[]) checkEntry(u, 'units');
  for (const s of raw['structures'] as unknown[]) checkEntry(s, 'structures');
  for (const s of raw['support'] as unknown[]) checkEntry(s, 'support');
  for (const u of raw['upgrades'] as unknown[]) need(Array.isArray(u) && u.length === 3 && u.every((x) => typeof x === 'string'), 'an upgrade is [name, where, description]');
  for (const p of raw['powers'] as unknown[]) need(Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'string'), 'a power is [name, description]');
  const doc = raw as unknown as FactionDoc;
  doc.units.forEach((u) => { u.abilities ??= []; });
  doc.structures.forEach((u) => { u.abilities ??= []; });
  return doc;
}

import { OPEN_MAP_UPGRADES, openMapBuild } from './openMap';

export function loadFactionDoc(repo: string, slug: FactionSlug, openMap?: boolean): FactionDoc {
  const raw = JSON.parse(readFileSync(join(repo, 'docs/skins/2050', `${slug}.json`), 'utf8')) as { upgrades?: unknown[] };
  // the open map's upgrade is in the document but not in a fog-of-war build (lib/openMap.ts)
  if (!openMapBuild(openMap) && Array.isArray(raw.upgrades)) raw.upgrades = raw.upgrades.filter((u) => !(Array.isArray(u) && OPEN_MAP_UPGRADES.includes(String(u[0]))));
  return parseFactionDoc(slug, raw);
}

/** `Command Hub` becomes `CommandHub`: the id part the shipped unit packs already use (`u2050.CommandHub`). */
export function pascal(name: string): string {
  return name.split(/[^A-Za-z0-9]+/).filter((w) => w.length > 0).map((w) => w[0]!.toUpperCase() + w.slice(1)).join('');
}
