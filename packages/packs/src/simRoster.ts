// gen.roster/0: the roster filter file (Milestone 6 decision M6-D4, plan sections 4 and 6.6). A roster is a committed list of ruleset ids the
// match may build and research; everything else is `notInRoster` for a human and for the AI alike. Ids only, never values: the engine
// stays free of Zero Hour names and M6b deletes the file (or swaps it) rather than code. Pure: no imports.

export const ROSTER_SCHEMA = 'gen.roster/0' as const;
/** gen.roster/1 (Milestone 6b, decision M6b-D5): gen.roster/0 plus the sciences and special powers of the sides, informational (the filter acts on `objects` and `upgrades`). */
export const ROSTER_SCHEMA_V1 = 'gen.roster/1' as const;

export interface RosterFileV0 {
  schema: typeof ROSTER_SCHEMA;
  id: string;
  description: string;
  /** Ruleset object ids (structures and units), sorted, unique. */
  objects: string[];
  /** Ruleset upgrade ids, sorted, unique. */
  upgrades: string[];
}

/** A gen.roster/1 file: the two lists of gen.roster/0 plus `sciences` and `powers` (ruleset ids, sorted, unique). */
export interface RosterFileV1 extends Omit<RosterFileV0, 'schema'> {
  schema: typeof ROSTER_SCHEMA_V1;
  sciences: string[];
  powers: string[];
}

export interface RosterIssue { path: string; message: string }
export interface RosterValidation { ok: boolean; errors: RosterIssue[]; value?: RosterFileV0 | RosterFileV1 }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function checkIds(v: unknown, path: string, errors: RosterIssue[]): void {
  if (!Array.isArray(v)) return void errors.push({ path, message: 'expected an array of ruleset ids' });
  v.forEach((x, i) => {
    if (typeof x !== 'string' || x.length === 0) errors.push({ path: `${path}[${i}]`, message: 'expected a non-empty ruleset id' });
  });
  for (let i = 1; i < v.length; i++) {
    const a = v[i - 1];
    const b = v[i];
    if (typeof a !== 'string' || typeof b !== 'string') continue;
    if (a === b) errors.push({ path: `${path}[${i}]`, message: `duplicate id "${b}"` });
    else if (a > b) return void errors.push({ path, message: `ids must be sorted ascending: "${a}" before "${b}"` });
  }
}

/** Checks a parsed roster file (gen.roster/0 or /1): the schema tag, a non-empty id, and the sorted, unique id lists (a /1 file also lists `sciences` and `powers`). */
export function validateRosterFile(v: unknown): RosterValidation {
  const errors: RosterIssue[] = [];
  if (!isRecord(v)) return { ok: false, errors: [{ path: '', message: 'not an object' }] };
  const v1 = v.schema === ROSTER_SCHEMA_V1;
  if (v.schema !== ROSTER_SCHEMA && !v1) errors.push({ path: 'schema', message: `expected "${ROSTER_SCHEMA}" or "${ROSTER_SCHEMA_V1}"` });
  if (typeof v.id !== 'string' || v.id.length === 0) errors.push({ path: 'id', message: 'expected a non-empty string' });
  if (typeof v.description !== 'string') errors.push({ path: 'description', message: 'expected a string' });
  checkIds(v.objects, 'objects', errors);
  checkIds(v.upgrades, 'upgrades', errors);
  if (v1) {
    checkIds(v.sciences, 'sciences', errors);
    checkIds(v.powers, 'powers', errors);
  }
  const known = v1 ? ['schema', 'id', 'description', 'objects', 'upgrades', 'sciences', 'powers'] : ['schema', 'id', 'description', 'objects', 'upgrades'];
  for (const key of Object.keys(v)) if (!known.includes(key)) errors.push({ path: key, message: 'unknown key' });
  return errors.length === 0 ? { ok: true, errors, value: v as unknown as RosterFileV0 | RosterFileV1 } : { ok: false, errors };
}
