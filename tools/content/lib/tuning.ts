// `tools/content/tuning.json` (`gen.tuning/0`): the per-entry numbers that used to come only from the archetype, so one balance pass reads and edits every number of a faction in one place.
// Cost stays in the faction documents. Everything here is optional: an entry with no row (or a file with no rows) takes its archetype's numbers and builds the same rules as before.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface EntryTuning {
  /** Health (`body.maxHealth`; the subdual cap follows it). */
  hp?: number;
  /** Seconds to build (`cost.buildTimeSec`). */
  buildTimeSec?: number;
  /** Experience: what a killer earns per victim level (`value`) and what the unit needs for its own levels (`required`), four numbers each (rookie, veteran, elite, heroic). */
  experience?: { value: [number, number, number, number]; required: [number, number, number, number] };
  /** Skill points (player rank) a killer earns per victim level, four numbers. */
  skillPointValue?: [number, number, number, number];
  /** A factory's build rate (the `production` component's `buildRate`): 1.25 builds in four fifths of the time. Absent: the stock rate. */
  productionRate?: number;
  /** Marks a factory that Rapid Print Surge speeds up (the `production` component's `printSurge`; the Null Directive's Fabricator). */
  printSurge?: boolean;
  /** Sight in world units: sets the vision range and the shroud-clearing range. */
  vision?: number;
}
export type Tuning = Record<string, Record<string, EntryTuning>>;

export class TuningError extends Error {}

const KEYS = ['hp', 'buildTimeSec', 'experience', 'skillPointValue', 'vision', 'productionRate', 'printSurge'];
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, min: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min;
const four = (v: unknown, min: number): v is [number, number, number, number] => Array.isArray(v) && v.length === 4 && v.every((x) => int(x, min));

/** Parses and checks the file; a message names the faction, the entry and the field that is wrong. Whether each slug is an entry of its faction is checked by the model. */
export function parseTuning(raw: unknown, factionSlugs: readonly string[]): Tuning {
  if (!isRec(raw) || raw['schema'] !== 'gen.tuning/0') throw new TuningError('tuning.json: schema must be "gen.tuning/0"');
  const factions = raw['factions'];
  if (!isRec(factions)) throw new TuningError('tuning.json: "factions" must be an object');
  const out: Tuning = {};
  for (const [faction, entries] of Object.entries(factions)) {
    if (!factionSlugs.includes(faction)) throw new TuningError(`tuning.json: "${faction}" is not a faction (${factionSlugs.join(', ')})`);
    if (!isRec(entries)) throw new TuningError(`tuning.json: ${faction} must be an object of entry slugs`);
    out[faction] = {};
    for (const [slug, t] of Object.entries(entries)) {
      const at = `tuning.json: ${faction}/${slug}`;
      if (!isRec(t)) throw new TuningError(`${at} must be an object`);
      for (const k of Object.keys(t)) if (!KEYS.includes(k)) throw new TuningError(`${at}: unknown field "${k}" (${KEYS.join(', ')})`);
      if (t['hp'] !== undefined && !int(t['hp'], 1)) throw new TuningError(`${at}: hp must be an integer of at least 1`);
      if (t['buildTimeSec'] !== undefined && !int(t['buildTimeSec'], 1)) throw new TuningError(`${at}: buildTimeSec must be an integer of at least 1`);
      if (t['productionRate'] !== undefined && !(typeof t['productionRate'] === 'number' && t['productionRate'] > 0)) throw new TuningError(`${at}: productionRate must be a number above 0`);
      if (t['printSurge'] !== undefined && typeof t['printSurge'] !== 'boolean') throw new TuningError(`${at}: printSurge must be true or false`);
      if (t['vision'] !== undefined && !int(t['vision'], 1)) throw new TuningError(`${at}: vision must be an integer of at least 1`);
      if (t['skillPointValue'] !== undefined && !four(t['skillPointValue'], 0)) throw new TuningError(`${at}: skillPointValue must be four integers of at least 0`);
      if (t['experience'] !== undefined) {
        const x = t['experience'];
        if (!isRec(x) || !four(x['value'], 0) || !four(x['required'], 0)) throw new TuningError(`${at}: experience must be { value: [4 integers], required: [4 integers] }`);
        for (const k of Object.keys(x)) if (k !== 'value' && k !== 'required') throw new TuningError(`${at}: experience has the unknown field "${k}"`);
      }
      out[faction]![slug] = t as EntryTuning;
    }
  }
  return out;
}

export function loadTuning(repo: string, factionSlugs: readonly string[]): Tuning {
  return parseTuning(JSON.parse(readFileSync(join(repo, 'tools/content/tuning.json'), 'utf8')), factionSlugs);
}
