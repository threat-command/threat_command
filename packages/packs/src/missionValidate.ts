// Validator of `gen.mission/0` (docs/formats/mission.md, plan docs/plans/campaign.md section 2). Hand-written, like validateMapSrc: it lists every fault with the path of the field it is in.
// Pure: the templates, the map and the words come in through `MissionContext`, so it runs in the browser too.
import type { ValidationIssue, ValidationResult } from './validate.ts';
import type { MissionDoc } from './mission.ts';

/** What the validator can check a mission against. Each part is optional: a part that is absent is not checked. */
export interface MissionContext {
  /** Ruleset object ids; a unit template that is not in it is a fault. */
  templates?: ReadonlySet<string>;
  /** The map the mission plays on: its playable bounds, number of starts and ground test. */
  map?: MissionMapInfo;
  /** The ids of the words file's cards (`landfall.brief`, ...); a key the mission needs that is not in it is a fault. */
  words?: ReadonlySet<string>;
  /**
   * Turns on the spacing standard (docs/plans/campaign-rework.md section 1.1: S1 and S2). Needs `map.startPositions`; the range and structure lookups are optional (without them a
   * template counts as range 0 and not a structure).
   */
  spacing?: boolean;
  /** The longest weapon range of a template in world units (0 for an unarmed one); twice it is the S2 floor for a group. */
  weaponRange?(template: string): number;
  /** True when the template is a structure (a hostile one placed at the start is part of a base, or an objective in a mission with no base). */
  isStructure?(template: string): boolean;
  /** The faction ids a person may pick from (`sides`); a side that is not in it is a fault. Absent: not checked. */
  factions?: ReadonlySet<string>;
}

export interface MissionMapInfo {
  /** The playable area in world units. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** How many start positions the map has. */
  starts: number;
  /** The start positions in world units, in start order (A3's spacing rule; absent until the tool fills it). */
  startPositions?: readonly { x: number; y: number }[];
  /** True when ground at this world point can be walked on. */
  passable(x: number, y: number): boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v !== '';
/** A plain slug: ids, words file ids and map slugs become file names, so no path part may get in. */
export const isSlug = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]*$/i.test(v);

const DIFFS = ['easy', 'normal', 'hard'] as const;
const STATES = ['hidden', 'active', 'complete', 'failed'];
const ORDERS = ['attackMove', 'move', 'guard'];
const CONDITIONS = ['time', 'owns', 'teamDestroyed', 'playerDefeated', 'objective', 'flag', 'areaHas', 'timerDone', 'not', 'any', 'atLeast', 'standing', 'noKills', 'brownout', 'all'];
const ACTIONS = ['spawnTeam', 'orderTeam', 'objective', 'say', 'setFlag', 'startTimer', 'powerCut', 'camera', 'ping', 'pingStanding', 'placeObjects', 'end'];
/** The palette a script player's `color` indexes: the eight `PLAYER_COLORS` of the setup screen (packages/client/src/ui/skirmishSetup.ts). */
const PLAYER_COLOR_COUNT = 8;
/** A count that depends on the difficulty: a number of 0 or more, or `{ easy, normal, hard }` of them. */
const isScaled = (v: unknown): boolean => (isNum(v) && v >= 0) || (isObj(v) && DIFFS.every((d) => isNum(v[d]) && (v[d] as number) >= 0));

/** The lists of a mission whose entries may carry a `side` list. */
const SIDED = ['players', 'units', 'teams', 'objects', 'triggers'] as const;
/** A `side` list's entry is kept for that side, or for every side when it has none (as `compileMission` does). */
const keepsFor = (e: unknown, side: string): boolean => !isObj(e) || e['side'] === undefined || (Array.isArray(e['side']) && e['side'].includes(side));

/**
 * The checks that belong to the side pick itself (docs/plans/campaign-act4.md section 3): `sides`, `faction: "pick"` and the `side` lists. Returns the sides when the
 * document's `sides` is valid (the faults, if any, are in `errors`).
 */
function checkSidePick(v: Record<string, unknown>, ctx: MissionContext, err: (path: string, message: string) => void): string[] | null {
  let sides: string[] | null = null;
  const raw = v['sides'];
  if (raw !== undefined) {
    if (!Array.isArray(raw)) err('$.sides', 'needs a list of faction ids');
    else {
      let ok = true;
      if (raw.length < 2) { err('$.sides', 'needs two or more sides to pick from'); ok = false; }
      const seen = new Set<unknown>();
      raw.forEach((s, i) => {
        if (!isStr(s)) { err(`$.sides[${i}]`, 'needs a faction id'); ok = false; }
        else if (seen.has(s)) { err(`$.sides[${i}]`, `side "${s}" is listed twice`); ok = false; }
        else if (ctx.factions !== undefined && !ctx.factions.has(s)) { err(`$.sides[${i}]`, `unknown faction "${s}"`); ok = false; }
        seen.add(s);
      });
      if (ok) sides = raw as string[];
    }
  }
  for (const k of SIDED) {
    if (!Array.isArray(v[k])) continue;
    (v[k] as unknown[]).forEach((e, i) => {
      if (!isObj(e)) return;
      const at = `$.${k}[${i}]`;
      if (k === 'players' && e['faction'] === 'pick') {
        if (raw === undefined) err(`${at}.faction`, '"pick" needs the mission\'s "sides"');
        if (e['kind'] !== 'human') err(`${at}.faction`, '"pick" is the person\'s choice, so only the human player can have it');
      }
      const list = e['side'];
      if (list === undefined) return;
      if (raw === undefined) { err(`${at}.side`, 'a side list needs the mission\'s "sides"'); return; }
      if (!Array.isArray(list) || list.length === 0) { err(`${at}.side`, 'needs a non-empty list of sides'); return; }
      const seen = new Set<unknown>();
      list.forEach((s, j) => {
        if (!isStr(s)) err(`${at}.side[${j}]`, 'needs a side id');
        else if (seen.has(s)) err(`${at}.side[${j}]`, `side "${s}" is listed twice`);
        else if (Array.isArray(raw) && !raw.includes(s)) err(`${at}.side[${j}]`, `"${s}" is not one of the document's sides`);
        seen.add(s);
      });
    });
  }
  return sides;
}

/** The mission as one side plays it: entries for other sides dropped, side lists gone, the human's `faction: "pick"` the side. Also the index each kept entry had in the document, for the error paths. */
function project(v: Record<string, unknown>, side: string): { doc: Record<string, unknown>; from: Record<string, number[]> } {
  const doc: Record<string, unknown> = { ...v };
  delete doc['sides'];
  const from: Record<string, number[]> = {};
  for (const k of SIDED) {
    if (!Array.isArray(v[k])) continue;
    const idx: number[] = [];
    doc[k] = (v[k] as unknown[]).flatMap((e, i) => {
      if (!keepsFor(e, side)) return [];
      idx.push(i);
      if (!isObj(e)) return [e];
      const { side: _kept, ...rest } = e;
      return [k === 'players' && rest['kind'] === 'human' && rest['faction'] === 'pick' ? { ...rest, faction: side } : rest];
    });
    from[k] = idx;
  }
  return { doc, from };
}

export function validateMission(v: unknown, ctx: MissionContext = {}): ValidationResult<MissionDoc> {
  if (!isObj(v) || (v['sides'] === undefined && !SIDED.some((k) => Array.isArray(v[k]) && (v[k] as unknown[]).some((e) => isObj(e) && (e['side'] !== undefined || e['faction'] === 'pick'))))) return validateBody(v, ctx);
  // a side pick: the pick's own faults first, then every side's projection as a whole mission
  const errors: ValidationIssue[] = [];
  const err = (path: string, message: string): void => void errors.push({ path, message });
  const sides = checkSidePick(v, ctx, err);
  if (sides === null) return errors.length === 0 ? validateBody(v, ctx) : { ok: false, errors };
  const perSide = sides.map((side) => {
    const { doc, from } = project(v, side);
    const out = validateBody(doc, ctx, side).errors.map((e) => ({ path: e.path.replace(/^\$\.(players|units|teams|objects|triggers)\[(\d+)\]/, (m, k: string, i: string) => `$.${k}[${from[k]?.[Number(i)] ?? i}]`), message: e.message }));
    return { side, out };
  });
  // a fault every side has is one fault; the rest name their side
  const key = (e: ValidationIssue): string => `${e.path}\u0000${e.message}`;
  const shared = new Set(perSide[0]?.out.map(key).filter((k) => perSide.every((s) => s.out.some((e) => key(e) === k))));
  const seenShared = new Set<string>();
  for (const { side, out } of perSide) {
    for (const e of out) {
      if (shared.has(key(e))) { if (!seenShared.has(key(e))) { seenShared.add(key(e)); errors.push(e); } }
      else errors.push({ path: e.path, message: `[side ${side}] ${e.message}` });
    }
  }
  return errors.length === 0 ? { ok: true, errors: [], value: v as unknown as MissionDoc } : { ok: false, errors };
}

/** One mission with no side pick left in it (or one side's projection, `side`): the checks of the whole format. */
function validateBody(v: unknown, ctx: MissionContext, side?: string): ValidationResult<MissionDoc> {
  const errors: ValidationIssue[] = [];
  const err = (path: string, message: string): void => void errors.push({ path, message });
  if (!isObj(v)) return { ok: false, errors: [{ path: '$', message: 'not an object' }] };

  // ---- shape of the header
  if (v['schema'] !== 'gen.mission/0') err('$.schema', `expected "gen.mission/0", got ${JSON.stringify(v['schema'])}`);
  if (!isStr(v['number'])) err('$.number', 'needs a non-empty string');
  for (const k of ['id', 'words'] as const) if (!isSlug(v[k])) err(`$.${k}`, 'needs a plain slug (letters, digits, - and _ only)');
  if (!isInt(v['version']) || (v['version'] as number) < 1) err('$.version', 'needs a whole number of 1 or more');
  if (!isInt(v['act']) || (v['act'] as number) < 1) err('$.act', 'needs a whole number of 1 or more');
  const map = isObj(v['map']) ? v['map'] : null;
  if (map === null || !isSlug(map['core'])) err('$.map.core', 'needs the core map slug (letters, digits, - and _ only)');
  const diff = isObj(v['difficulty']) ? v['difficulty'] : null;
  if (diff === null || !DIFFS.includes(diff['default'] as never)) err('$.difficulty.default', 'needs "easy", "normal" or "hard"');
  const setup = isObj(v['setup']) ? v['setup'] : null;
  if (setup === null) err('$.setup', 'missing');
  else {
    if (!isNum(setup['cash']) || (setup['cash'] as number) < 0) err('$.setup.cash', 'needs a number of 0 or more');
    if (setup['noRushMinutes'] !== undefined && !isScaled(setup['noRushMinutes'])) err('$.setup.noRushMinutes', 'needs minutes of 0 or more, or { easy, normal, hard }');
    if (setup['superweapons'] !== undefined && setup['superweapons'] !== 'none') err('$.setup.superweapons', `only "none" is known, got ${JSON.stringify(setup['superweapons'])}`);
    const hold = setup['powerHackHold'];
    if (hold !== undefined && !(isObj(hold) && isNum(hold['from']) && isNum(hold['to']) && hold['from'] >= 0 && hold['to'] > hold['from'])) err('$.setup.powerHackHold', 'needs { from, to } in seconds, from before to');
    if (setup['overrideTheft'] !== undefined) {
      const t = isObj(setup['overrideTheft']) ? setup['overrideTheft'] : null;
      if (t === null) err('$.setup.overrideTheft', 'needs { power, kinds }');
      else {
        if (!isStr(t['power'])) err('$.setup.overrideTheft.power', 'needs the special power id (a non-empty string)');
        if (!Array.isArray(t['kinds']) || t['kinds'].length === 0 || !t['kinds'].every(isStr)) err('$.setup.overrideTheft.kinds', 'needs a non-empty list of object kinds (non-empty strings)');
        else if (new Set(t['kinds']).size !== t['kinds'].length) err('$.setup.overrideTheft.kinds', 'lists a kind twice');
        for (const k of Object.keys(t)) if (k !== 'power' && k !== 'kinds') err(`$.setup.overrideTheft.${k}`, 'unknown field');
      }
    }
  }
  for (const k of ['players', 'areas', 'units', 'teams', 'objectives', 'triggers'] as const) if (!Array.isArray(v[k])) err(`$.${k}`, 'needs a list');
  if (errors.some((e) => /^\$\.(players|areas|units|teams|objectives|triggers)$/.test(e.path))) return { ok: false, errors };

  const list = (k: string): unknown[] => v[k] as unknown[];
  const words = typeof v['words'] === 'string' ? v['words'] : '';

  // ---- players
  const slots = new Map<number, { kind: string }>();
  let humans = 0;
  const startsUsed = new Map<number, number>();
  list('players').forEach((p, i) => {
    const at = `$.players[${i}]`;
    if (!isObj(p)) { err(at, 'not an object'); return; }
    const slot = p['slot'];
    if (!isInt(slot) || (slot as number) < 1) err(`${at}.slot`, 'needs a whole number of 1 or more');
    else if (slots.has(slot as number)) err(`${at}.slot`, `slot ${slot} is used twice`);
    const kind = p['kind'];
    if (kind !== 'human' && kind !== 'ai' && kind !== 'script') { err(`${at}.kind`, `needs "human", "ai" or "script", got ${JSON.stringify(kind)}`); return; }
    if (isInt(slot)) slots.set(slot as number, { kind });
    if (p['deny'] !== undefined) {
      if (kind !== 'human') err(`${at}.deny`, 'only the human player can have "deny"');
      else if (!Array.isArray(p['deny']) || !p['deny'].every(isStr)) err(`${at}.deny`, 'needs a list of template ids');
      else (p['deny'] as string[]).forEach((t, k) => { if (ctx.templates !== undefined && !ctx.templates.has(t)) err(`${at}.deny[${k}]`, `"${t}" is not a unit template`); });
    }
    if (!isStr(p['faction'])) err(`${at}.faction`, 'needs a faction key');
    if (!isInt(p['team'])) err(`${at}.team`, 'needs a whole team number');
    if (kind === 'human') {
      humans++;
      if (slot !== 1) err(`${at}.slot`, 'the human player must be at slot 1');
      if (p['base'] !== undefined && p['base'] !== 'none') err(`${at}.base`, `only "none" is known, got ${JSON.stringify(p['base'])}`);
    } else if (p['base'] !== undefined) err(`${at}.base`, 'only the human player can start with no base');
    if (kind === 'human' || kind === 'ai') {
      if (!isStr(p['general'])) err(`${at}.general`, 'needs a general key');
      else if (p['general'] === 'pick' && kind !== 'human') err(`${at}.general`, '"pick" is the person\'s choice, so only the human player can have it');
      const s = p['start'];
      if (!isInt(s) || (s as number) < 1) err(`${at}.start`, 'needs a start number of 1 or more');
      else {
        if (ctx.map !== undefined && (s as number) > ctx.map.starts) err(`${at}.start`, `start ${s} is not on the map (it has ${ctx.map.starts})`);
        const other = startsUsed.get(s as number);
        if (other !== undefined) err(`${at}.start`, `start ${s} is already slot ${other}'s`);
        else if (isInt(slot)) startsUsed.set(s as number, slot as number);
      }
    }
    if (kind === 'ai') {
      const level = isObj(p['level']) ? p['level'] : null;
      for (const d of DIFFS) if (level === null || !DIFFS.includes(level[d] as never)) err(`${at}.level.${d}`, 'needs "easy", "normal" or "hard"');
    } else if (p['level'] !== undefined) err(`${at}.level`, 'only an AI player has a level');
    if (kind === 'script') {
      if (p['start'] !== undefined) err(`${at}.start`, 'a script player has no start');
      if (p['general'] !== undefined) err(`${at}.general`, 'a script player has no general');
    }
  });
  if (humans !== 1) err('$.players', `needs exactly one human player, found ${humans}`);
  const slotList = [...slots.keys()].sort((a, b) => a - b);
  if (slotList.some((s, i) => s !== i + 1)) err('$.players', `slots must be 1 to ${slotList.length} with none missing, found ${slotList.join(', ')}`);
  list('players').forEach((p, i) => {
    if (!isObj(p) || p['kind'] !== 'script') return;
    const c = p['colorOf'];
    const own = p['color'];
    if (c !== undefined && own !== undefined) { err(`$.players[${i}]`, 'a script player has either "colorOf" or "color", not both'); return; }
    if (c === undefined && own === undefined) { err(`$.players[${i}]`, 'a script player needs "colorOf" (a slot whose colour it wears) or "color" (a palette index)'); return; }
    if (own !== undefined) {
      if (!isInt(own) || (own as number) < 0 || (own as number) >= PLAYER_COLOR_COUNT) err(`$.players[${i}].color`, `needs a palette index from 0 to ${PLAYER_COLOR_COUNT - 1}`);
      return;
    }
    const target = isInt(c) ? slots.get(c as number) : undefined;
    if (target === undefined) err(`$.players[${i}].colorOf`, `slot ${JSON.stringify(c)} is not a player`);
    else if (target.kind === 'script') err(`$.players[${i}].colorOf`, 'must name a human or AI player, not a script player');
  });
  const slotOk = (n: unknown): boolean => isInt(n) && slots.has(n as number);

  // ---- areas
  const areas = new Set<string>();
  const areaAt = new Map<string, [number, number]>();
  list('areas').forEach((a, i) => {
    const at = `$.areas[${i}]`;
    if (!isObj(a)) { err(at, 'not an object'); return; }
    if (!isStr(a['id'])) err(`${at}.id`, 'needs an id');
    else if (areas.has(a['id'])) err(`${at}.id`, `area "${a['id']}" is listed twice`);
    else areas.add(a['id']);
    if (a['shown'] !== undefined && a['shown'] !== true) err(`${at}.shown`, 'needs true, or leave it out');
    if (a['name'] !== undefined && !(isStr(a['name']) && a['shown'] === true)) err(`${at}.name`, 'needs a name, on a shown area only');
    const c = a['circle'];
    if (!Array.isArray(c) || c.length !== 3 || !c.every(isNum)) { err(`${at}.circle`, 'needs [x, y, r], three numbers'); return; }
    const [x, y, r] = c as [number, number, number];
    if (isStr(a['id'])) areaAt.set(a['id'], [x, y]);
    if (r <= 0) { err(`${at}.circle`, 'the radius must be more than 0'); return; }
    if (ctx.map !== undefined) {
      const b = ctx.map.bounds;
      if (x - r < b.minX || y - r < b.minY || x + r > b.maxX || y + r > b.maxY) err(`${at}.circle`, `area "${String(a['id'])}" reaches outside the playable area (${b.minX},${b.minY} to ${b.maxX},${b.maxY})`);
      else if (!ctx.map.passable(x, y)) err(`${at}.circle`, `area "${String(a['id'])}" has its centre (${x}, ${y}) on ground that cannot be walked on`);
    }
  });

  // ---- timers (optional)
  const timers = new Set<string>();
  if (v['timers'] !== undefined && !Array.isArray(v['timers'])) err('$.timers', 'needs a list');
  else (v['timers'] as unknown[] | undefined)?.forEach((t, i) => {
    const at = `$.timers[${i}]`;
    if (!isObj(t)) { err(at, 'not an object'); return; }
    if (!isStr(t['id'])) err(`${at}.id`, 'needs an id');
    else if (timers.has(t['id'])) err(`${at}.id`, `timer "${t['id']}" is listed twice`);
    else {
      timers.add(t['id']);
      if (t['shown'] === true && ctx.words !== undefined && words !== '' && !ctx.words.has(`${words}.timer.${t['id']}`)) err(at, `the shown timer "${t['id']}" has no label card "${words}.timer.${t['id']}"`);
    }
    if (typeof t['shown'] !== 'boolean') err(`${at}.shown`, 'needs true or false');
  });

  // ---- after (optional): the board's lock. Whether the ids are real missions is a check across files (tools/content/lib/missions.ts).
  if (v['after'] !== undefined) {
    if (!Array.isArray(v['after'])) err('$.after', 'needs a list of mission ids');
    else v['after'].forEach((a, i) => { if (!isSlug(a)) err(`$.after[${i}]`, 'needs a mission id (letters, digits, - and _ only)'); else if (a === v['id']) err(`$.after[${i}]`, 'a mission cannot come after itself'); });
  }

  // ---- startView and names (optional): the client's alone
  if (v['startView'] !== undefined && !(Array.isArray(v['areas']) && v['areas'].some((a) => isObj(a) && a['id'] === v['startView']))) err('$.startView', 'needs the id of an area');
  if (v['names'] !== undefined && !(isObj(v['names']) && Object.values(v['names']).every(isStr))) err('$.names', 'needs { template: name }');

  // ---- marks (optional): the client's alone too
  if (v['marks'] !== undefined && !Array.isArray(v['marks'])) err('$.marks', 'needs a list');
  else (v['marks'] as unknown[] | undefined)?.forEach((m, i) => {
    const at = `$.marks[${i}]`;
    if (!isObj(m)) { err(at, 'not an object'); return; }
    const known = new Set((Array.isArray(v['objectives']) ? v['objectives'] : []).map((o) => (isObj(o) ? o['id'] : undefined)));
    for (const key of ['while', 'after', 'until']) {
      const ids = m[key];
      if (ids === undefined && key !== 'while') continue;
      if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => known.has(id))) err(`${at}.${key}`, 'needs a list of objective ids');
    }
    if (m['name'] !== undefined && !isStr(m['name'])) err(`${at}.name`, 'needs a name, or leave it out');
    if (m['r'] !== undefined && !(isNum(m['r']) && m['r'] > 0)) err(`${at}.r`, 'needs a radius more than 0');
    const p = m['at'];
    if (typeof p === 'string') { if (!areas.has(p)) err(`${at}.at`, `unknown area "${p}"`); return; }
    if (!Array.isArray(p) || p.length !== 2 || !p.every(isNum)) { err(`${at}.at`, 'needs an area id or [x, y]'); return; }
    if (m['r'] === undefined) err(`${at}.r`, 'a point needs a radius');
    const [x, y] = p as [number, number];
    const b = ctx.map?.bounds;
    if (b !== undefined && (x < b.minX || y < b.minY || x > b.maxX || y > b.maxY)) err(`${at}.at`, 'is outside the playable area');
  });

  // ---- units and teams
  const teams = new Set<string>();
  const checkUnits = (at: string, units: unknown): void => {
    if (!Array.isArray(units)) { err(at, 'needs a list'); return; }
    units.forEach((u, j) => {
      const ua = `${at}[${j}]`;
      if (!isObj(u)) { err(ua, 'not an object'); return; }
      if (!isStr(u['template'])) err(`${ua}.template`, 'needs a unit template');
      else if (ctx.templates !== undefined && !ctx.templates.has(u['template'])) err(`${ua}.template`, `unknown unit template "${u['template']}"`);
      const c = u['count'];
      if (isObj(c)) {
        for (const d of DIFFS) if (!isInt(c[d]) || (c[d] as number) < 0) err(`${ua}.count.${d}`, 'needs a whole number of 0 or more');
      } else if (!isInt(c) || (c as number) < 0) err(`${ua}.count`, 'needs a whole number of 0 or more, or { easy, normal, hard }');
    });
  };
  const addTeam = (path: string, id: unknown): void => {
    if (!isStr(id)) { err(path, 'needs a team id'); return; }
    if (teams.has(id)) err(path, `team "${id}" is listed twice`);
    teams.add(id);
  };
  list('units').forEach((g, i) => {
    const at = `$.units[${i}]`;
    if (!isObj(g)) { err(at, 'not an object'); return; }
    addTeam(`${at}.team`, g['team']);
    if (!slotOk(g['owner'])) err(`${at}.owner`, `slot ${JSON.stringify(g['owner'])} is not a player`);
    if (!isStr(g['at']) || !areas.has(g['at'])) err(`${at}.at`, `unknown area ${JSON.stringify(g['at'])}`);
    checkUnits(`${at}.units`, g['units']);
  });
  list('teams').forEach((t, i) => {
    const at = `$.teams[${i}]`;
    if (!isObj(t)) { err(at, 'not an object'); return; }
    addTeam(`${at}.id`, t['id']);
    if (!slotOk(t['owner'])) err(`${at}.owner`, `slot ${JSON.stringify(t['owner'])} is not a player`);
    checkUnits(`${at}.units`, t['units']);
  });

  // ---- placed objects (optional): each is recorded under its team, which a condition may name like any other
  const objectTeams = new Set<string>();
  /** Teams holding at least one `later` object (A5), with the index of the first, for the "no placeObjects names it" path. */
  const laterTeams = new Map<string, number>();
  const placedTeams = new Set<string>();
  if (v['objects'] !== undefined && !Array.isArray(v['objects'])) err('$.objects', 'needs a list');
  else (v['objects'] as unknown[] | undefined)?.forEach((o, i) => {
    const at = `$.objects[${i}]`;
    if (!isObj(o)) { err(at, 'not an object'); return; }
    if (!isStr(o['team'])) err(`${at}.team`, 'needs a team id');
    else if (teams.has(o['team']) && !objectTeams.has(o['team'])) err(`${at}.team`, `team "${o['team']}" is already a group or a team`);
    else { teams.add(o['team']); objectTeams.add(o['team']); }
    if (o['owner'] !== 0 && !slotOk(o['owner'])) err(`${at}.owner`, `slot ${JSON.stringify(o['owner'])} is not a player (0 is neutral)`);
    if (o['later'] !== undefined && o['later'] !== true) err(`${at}.later`, `needs true, got ${JSON.stringify(o['later'])}`);
    else if (o['later'] === true && isStr(o['team']) && !laterTeams.has(o['team'])) laterTeams.set(o['team'], i);
    if (!isStr(o['template'])) err(`${at}.template`, 'needs a template');
    else if (ctx.templates !== undefined && !ctx.templates.has(o['template'])) err(`${at}.template`, `unknown template "${o['template']}"`);
    if (o['yaw'] !== undefined && !isNum(o['yaw'])) err(`${at}.yaw`, 'needs a number');
    const xy = o['at'];
    if (!Array.isArray(xy) || xy.length !== 2 || !xy.every(isNum)) { err(`${at}.at`, 'needs [x, y], two numbers'); return; }
    const [x, y] = xy as [number, number];
    if (ctx.map !== undefined) {
      const b = ctx.map.bounds;
      if (x < b.minX || y < b.minY || x > b.maxX || y > b.maxY) err(`${at}.at`, `the object at (${x}, ${y}) is outside the playable area (${b.minX},${b.minY} to ${b.maxX},${b.maxY})`);
      else if (!ctx.map.passable(x, y)) err(`${at}.at`, `the object at (${x}, ${y}) is on ground that cannot be walked on`);
    }
  });
  // a person with no base has only what the mission places for them
  list('players').forEach((p, i) => {
    if (!isObj(p) || p['kind'] !== 'human' || p['base'] !== 'none') return;
    const placed = list('units').some((g) => isObj(g) && g['owner'] === p['slot']) || ((v['objects'] as unknown[] | undefined) ?? []).some((o) => isObj(o) && o['owner'] === p['slot']);
    if (!placed) err(`$.players[${i}].base`, 'a human with no base needs a placed group or object, or there is nothing to play');
  });

  // ---- objectives
  const objectives = new Set<string>();
  list('objectives').forEach((o, i) => {
    const at = `$.objectives[${i}]`;
    if (!isObj(o)) { err(at, 'not an object'); return; }
    if (!isStr(o['id'])) err(`${at}.id`, 'needs an id');
    else if (objectives.has(o['id'])) err(`${at}.id`, `objective "${o['id']}" is listed twice`);
    else objectives.add(o['id']);
    if (o['kind'] !== 'primary' && o['kind'] !== 'optional') err(`${at}.kind`, `needs "primary" or "optional", got ${JSON.stringify(o['kind'])}`);
    if (o['start'] !== 'hidden' && o['start'] !== 'active') err(`${at}.start`, `needs "hidden" or "active", got ${JSON.stringify(o['start'])}`);
  });

  list('objectives').forEach((o, i) => {
    if (!isObj(o) || o['choiceOf'] === undefined) return;
    if (!list('objectives').some((p) => isObj(p) && p['id'] === o['choiceOf'] && p['kind'] === 'primary')) err(`$.objectives[${i}].choiceOf`, `${JSON.stringify(o['choiceOf'])} is not a primary objective`);
  });

  // ---- without (optional): neutral map objects left out
  if (v['without'] !== undefined && !Array.isArray(v['without'])) err('$.without', 'needs a list');
  else (v['without'] as unknown[] | undefined)?.forEach((w, i) => {
    const at = isObj(w) && Array.isArray(w['at']) ? w['at'] : [];
    if (!isObj(w) || !isStr(w['template']) || at.length !== 2 || !at.every(isNum)) err(`$.without[${i}]`, 'needs { template, at: [x, y] }');
    else if (ctx.templates !== undefined && !ctx.templates.has(w['template'])) err(`$.without[${i}].template`, `unknown template "${w['template']}"`);
  });

  // ---- triggers: collect the flags that are set first, so a flag read before it is set in file order still counts
  const flagsSet = new Set<string>();
  for (const t of list('triggers')) if (isObj(t) && Array.isArray(t['do'])) for (const a of t['do']) if (isObj(a) && a['type'] === 'setFlag' && isStr(a['name'])) flagsSet.add(a['name']);
  list('objectives').forEach((o, i) => {
    if (isObj(o) && o['tally'] !== undefined && (!isStr(o['tally']) || !flagsSet.has(o['tally']))) err(`$.objectives[${i}].tally`, `flag ${JSON.stringify(o['tally'])} is never set by any action`);
  });
  const timersStarted = new Set<string>();
  for (const t of list('triggers')) if (isObj(t) && Array.isArray(t['do'])) for (const a of t['do']) if (isObj(a) && a['type'] === 'startTimer' && isStr(a['timer'])) timersStarted.add(a['timer']);
  // a timed areaHas, brownout or all starts its shown timer when the hold begins
  for (const t of list('triggers')) if (isObj(t) && Array.isArray(t['when'])) for (const c of t['when']) if (isObj(c) && (c['type'] === 'areaHas' || c['type'] === 'brownout' || c['type'] === 'all') && c['forSeconds'] !== undefined && isStr(c['timer'])) timersStarted.add(c['timer']);
  let wins = 0;
  let losses = 0;
  const triggers = new Set<string>();

  /** A `player` or a `team` (a condition or action that names one of them, and not both): a slot that is a player, or a known team. */
  const playerOrTeam = (x: Record<string, unknown>, at: string): void => {
    const hasPlayer = x['player'] !== undefined;
    const hasTeam = x['team'] !== undefined;
    if (hasPlayer === hasTeam) err(at, 'needs exactly one of "player" and "team"');
    else if (hasPlayer && !slotOk(x['player'])) err(`${at}.player`, `slot ${JSON.stringify(x['player'])} is not a player`);
    else if (hasTeam && (!isStr(x['team']) || !teams.has(x['team']))) err(`${at}.team`, `unknown team ${JSON.stringify(x['team'])}`);
  };
  /** `top`: the condition is listed directly in a trigger's `when` (the only place a timed `areaHas` may stand). */
  const checkCondition = (c: unknown, at: string, top = false): void => {
    if (!isObj(c)) { err(at, 'not an object'); return; }
    const type = c['type'];
    if (typeof type !== 'string' || !CONDITIONS.includes(type)) { err(`${at}.type`, `unknown condition type ${JSON.stringify(type)}`); return; }
    if (type === 'time') { if (!isNum(c['atLeast']) || (c['atLeast'] as number) < 0) err(`${at}.atLeast`, 'needs seconds of 0 or more'); }
    else if (type === 'owns') {
      if (!slotOk(c['player'])) err(`${at}.player`, `slot ${JSON.stringify(c['player'])} is not a player`);
      if ((c['template'] === undefined) === (c['team'] === undefined)) err(at, 'needs exactly one of "template" and "team"');
      else if (c['template'] !== undefined) {
        if (!isStr(c['template'])) err(`${at}.template`, 'needs a template');
        else if (ctx.templates !== undefined && !ctx.templates.has(c['template'])) err(`${at}.template`, `unknown template "${c['template']}"`);
      } else if (!isStr(c['team']) || !teams.has(c['team'])) err(`${at}.team`, `unknown team ${JSON.stringify(c['team'])}`);
      if (c['packed'] !== undefined && (c['packed'] !== true || c['template'] === undefined)) err(`${at}.packed`, 'only true, and only with "template"');
      if (!isInt(c['count']) || (c['count'] as number) < 0) err(`${at}.count`, 'needs a whole number of 0 or more');
      if (c['forSeconds'] !== undefined) {
        if (!isNum(c['forSeconds']) || (c['forSeconds'] as number) <= 0) err(`${at}.forSeconds`, 'needs seconds above 0');
        if (!top) err(`${at}.forSeconds`, 'a timed owns may only stand directly in a trigger\'s "when", not inside "any", "not" or "atLeast"');
      }
      if (c['timer'] !== undefined) {
        if (c['forSeconds'] === undefined) err(`${at}.timer`, '"timer" needs "forSeconds"');
        else if (!isStr(c['timer']) || !timers.has(c['timer'])) err(`${at}.timer`, `unknown timer ${JSON.stringify(c['timer'])}`);
      }
    } else if (type === 'teamDestroyed') {
      if (!isStr(c['team']) || !teams.has(c['team'])) err(`${at}.team`, `unknown team ${JSON.stringify(c['team'])}`);
      if (c['left'] !== undefined && (!isInt(c['left']) || (c['left'] as number) < 0)) err(`${at}.left`, 'needs a whole number of 0 or more');
    }
    else if (type === 'playerDefeated') { if (!slotOk(c['player'])) err(`${at}.player`, `slot ${JSON.stringify(c['player'])} is not a player`); }
    else if (type === 'objective') {
      if (!isStr(c['id']) || !objectives.has(c['id'])) err(`${at}.id`, `unknown objective ${JSON.stringify(c['id'])}`);
      if (typeof c['is'] !== 'string' || !STATES.includes(c['is'])) err(`${at}.is`, `needs one of ${STATES.join(', ')}`);
    } else if (type === 'flag') { if (!isStr(c['name']) || !flagsSet.has(c['name'])) err(`${at}.name`, `flag ${JSON.stringify(c['name'])} is never set by any action`); }
    else if (type === 'areaHas') {
      if (!isStr(c['area']) || !areas.has(c['area'])) err(`${at}.area`, `unknown area ${JSON.stringify(c['area'])}`);
      playerOrTeam(c, at);
      if (c['team'] !== undefined && c['template'] !== undefined) err(`${at}.template`, 'a team counts all its members, so "template" is only for a player');
      if (!isInt(c['count']) || (c['count'] as number) < 1) err(`${at}.count`, 'needs a whole number of 1 or more');
      if (c['forSeconds'] !== undefined) {
        if (!isNum(c['forSeconds']) || (c['forSeconds'] as number) <= 0) err(`${at}.forSeconds`, 'needs seconds above 0');
        if (!top) err(`${at}.forSeconds`, 'a timed areaHas may only stand directly in a trigger\'s "when", not inside "any", "not" or "atLeast"');
      }
      if (c['timer'] !== undefined) {
        if (c['forSeconds'] === undefined) err(`${at}.timer`, '"timer" needs "forSeconds"');
        else if (!isStr(c['timer']) || !timers.has(c['timer'])) err(`${at}.timer`, `unknown timer ${JSON.stringify(c['timer'])}`);
      }
    } else if (type === 'atLeast') {
      if (!Array.isArray(c['of']) || c['of'].length === 0) err(`${at}.of`, 'needs a list of conditions');
      else {
        if (!isInt(c['count']) || (c['count'] as number) < 1 || (c['count'] as number) > c['of'].length) err(`${at}.count`, `needs a whole number from 1 to ${c['of'].length}, the length of "of"`);
        c['of'].forEach((s, k) => checkCondition(s, `${at}.of[${k}]`));
      }
    } else if (type === 'all') {
      if (!Array.isArray(c['of']) || c['of'].length === 0) err(`${at}.of`, 'needs a list of conditions');
      else c['of'].forEach((s, k) => {
        checkCondition(s, `${at}.of[${k}]`);
        const line = isObj(s) ? s['brokenSay'] : undefined;
        if (line === undefined) return;
        if (!isStr(line)) err(`${at}.of[${k}].brokenSay`, 'needs a line key');
        else if (ctx.words !== undefined && !ctx.words.has(`${words}.say.${line}`)) err(`${at}.of[${k}].brokenSay`, `the words have no card "${words}.say.${line}"`);
      });
      if (!isNum(c['forSeconds']) || (c['forSeconds'] as number) <= 0) err(`${at}.forSeconds`, 'needs seconds above 0');
      if (!top) err(`${at}.type`, '"all" may only stand directly in a trigger\'s "when", not inside "any", "not", "all" or "atLeast"');
      if (c['timer'] !== undefined && (!isStr(c['timer']) || !timers.has(c['timer']))) err(`${at}.timer`, `unknown timer ${JSON.stringify(c['timer'])}`);
    } else if (type === 'not') {
      if (c['of'] === undefined) err(`${at}.of`, 'needs a condition');
      else checkCondition(c['of'], `${at}.of`);
    } else if (type === 'timerDone') {
      if (!isStr(c['timer']) || !timers.has(c['timer'])) err(`${at}.timer`, `unknown timer ${JSON.stringify(c['timer'])}`);
      else if (!timersStarted.has(c['timer'])) err(`${at}.timer`, `timer "${c['timer']}" is never started by any action, so it is never done`);
    } else if (type === 'any') {
      if (!Array.isArray(c['of']) || c['of'].length === 0) err(`${at}.of`, 'needs a list of conditions');
      else c['of'].forEach((s, k) => checkCondition(s, `${at}.of[${k}]`));
    } else if (type === 'standing') {
      playerOrTeam(c, at);
      if (!isInt(c['atMost']) || (c['atMost'] as number) < 1) err(`${at}.atMost`, 'needs a whole number of 1 or more');
    } else if (type === 'brownout') {
      if (!slotOk(c['player'])) err(`${at}.player`, `slot ${JSON.stringify(c['player'])} is not a player`);
      if (c['forSeconds'] !== undefined) {
        if (!isNum(c['forSeconds']) || (c['forSeconds'] as number) <= 0) err(`${at}.forSeconds`, 'needs seconds above 0');
        if (!top) err(`${at}.forSeconds`, 'a timed brownout may only stand directly in a trigger\'s "when", not inside "any", "not" or "atLeast"');
      }
      if (c['timer'] !== undefined) {
        if (c['forSeconds'] === undefined) err(`${at}.timer`, '"timer" needs "forSeconds"');
        else if (!isStr(c['timer']) || !timers.has(c['timer'])) err(`${at}.timer`, `unknown timer ${JSON.stringify(c['timer'])}`);
      }
    } else if (type === 'noKills') {
      if (!slotOk(c['player'])) err(`${at}.player`, `slot ${JSON.stringify(c['player'])} is not a player`);
      if (!isNum(c['forSeconds']) || (c['forSeconds'] as number) <= 0) err(`${at}.forSeconds`, 'needs seconds above 0');
    }
  };
  /** `limited`: the action's trigger is kept to some difficulties, so its `end` does not give every difficulty a way to finish. */
  const checkAction = (a: unknown, at: string, limited = false): void => {
    if (!isObj(a)) { err(at, 'not an object'); return; }
    const type = a['type'];
    if (typeof type !== 'string' || !ACTIONS.includes(type)) { err(`${at}.type`, `unknown action type ${JSON.stringify(type)}`); return; }
    const area = (k: string): void => { if (!isStr(a[k]) || !areas.has(a[k] as string)) err(`${at}.${k}`, `unknown area ${JSON.stringify(a[k])}`); };
    const team = (): void => { if (!isStr(a['team']) || !teams.has(a['team'])) err(`${at}.team`, `unknown team ${JSON.stringify(a['team'])}`); };
    if (type === 'spawnTeam') { team(); area('at'); }
    else if (type === 'orderTeam') {
      team(); area('to');
      if (typeof a['order'] !== 'string' || !ORDERS.includes(a['order'])) err(`${at}.order`, `needs one of ${ORDERS.join(', ')}`);
      const via = a['via'];
      if (via !== undefined) {
        if (a['order'] === 'guard') err(`${at}.via`, 'a route is only for "move" and "attackMove"');
        if (!Array.isArray(via) || via.length === 0) err(`${at}.via`, 'needs a list of areas');
        else via.forEach((r, k) => { if (!isStr(r) || !areas.has(r)) err(`${at}.via[${k}]`, `unknown area ${JSON.stringify(r)}`); });
      }
    } else if (type === 'startTimer') {
      if (!isStr(a['timer']) || !timers.has(a['timer'])) err(`${at}.timer`, `unknown timer ${JSON.stringify(a['timer'])}`);
      if (!isScaled(a['seconds'])) err(`${at}.seconds`, 'needs seconds of 0 or more, or { easy, normal, hard }');
    } else if (type === 'powerCut') {
      if (!slotOk(a['player'])) err(`${at}.player`, `slot ${JSON.stringify(a['player'])} is not a player`);
      if (!isScaled(a['seconds'])) err(`${at}.seconds`, 'needs seconds of 0 or more, or { easy, normal, hard }');
    } else if (type === 'camera' || type === 'ping') { area('to'); }
    else if (type === 'pingStanding') playerOrTeam(a, at);
    else if (type === 'placeObjects') {
      team();
      if (isStr(a['team']) && teams.has(a['team'])) {
        if (!laterTeams.has(a['team'])) err(`${at}.team`, `team "${a['team']}" has no "later" object to place`);
        else if (placedTeams.has(a['team'])) err(`${at}.team`, `team "${a['team']}" is placed by more than one placeObjects`);
        else placedTeams.add(a['team']);
      }
    }
    else if (type === 'objective') {
      if (!isStr(a['id']) || !objectives.has(a['id'])) err(`${at}.id`, `unknown objective ${JSON.stringify(a['id'])}`);
      if (a['state'] !== 'active' && a['state'] !== 'complete' && a['state'] !== 'failed') err(`${at}.state`, `needs "active", "complete" or "failed", got ${JSON.stringify(a['state'])}`);
    } else if (type === 'say') {
      if (!isStr(a['line'])) err(`${at}.line`, 'needs a line key');
      else if (ctx.words !== undefined && !ctx.words.has(`${words}.say.${a['line']}`)) err(`${at}.line`, `the words have no card "${words}.say.${a['line']}"`);
    } else if (type === 'setFlag') { if (!isStr(a['name'])) err(`${at}.name`, 'needs a flag name'); }
    else if (type === 'end') {
      if (a['result'] === 'win') { if (!limited) wins++; }
      else if (a['result'] === 'lose') { if (!limited) losses++; }
      else err(`${at}.result`, `needs "win" or "lose", got ${JSON.stringify(a['result'])}`);
    }
  };
  list('triggers').forEach((t, i) => {
    const at = `$.triggers[${i}]`;
    if (!isObj(t)) { err(at, 'not an object'); return; }
    if (!isStr(t['id'])) err(`${at}.id`, 'needs an id');
    else if (triggers.has(t['id'])) err(`${at}.id`, `trigger "${t['id']}" is listed twice`);
    else triggers.add(t['id']);
    const limited = t['difficulty'] !== undefined;
    if (limited) {
      const d = t['difficulty'];
      if (!Array.isArray(d) || d.length === 0 || d.some((x) => !(DIFFS as readonly unknown[]).includes(x)) || new Set(d).size !== d.length) err(`${at}.difficulty`, `needs a list of distinct difficulties from ${DIFFS.join(', ')}`);
    }
    if (!Array.isArray(t['when'])) err(`${at}.when`, 'needs a list of conditions');
    else t['when'].forEach((c, j) => checkCondition(c, `${at}.when[${j}]`, true));
    if (!Array.isArray(t['do']) || t['do'].length === 0) err(`${at}.do`, 'needs a list of actions');
    else t['do'].forEach((a, j) => checkAction(a, `${at}.do[${j}]`, limited));
  });
  for (const [id, i] of laterTeams) if (!placedTeams.has(id)) err(`$.objects[${i}].team`, `team "${id}" has "later" objects that no placeObjects names`);

  // ---- spacing standard (docs/plans/campaign-rework.md 1.1): the map is big enough, no enemy base too near the start, nothing hostile placed or spawned too near it
  if (ctx.spacing === true && ctx.map !== undefined) checkSpacing();
  if (wins === 0) err('$.triggers', 'no trigger ends the mission with a win ({ "type": "end", "result": "win" })');
  if (losses === 0) err('$.triggers', 'no trigger ends the mission with a loss ({ "type": "end", "result": "lose" })');

  // ---- words: the cards the screens read besides the say lines
  if (ctx.words !== undefined && words !== '') {
    const need = [`${words}.brief`, `${words}.debrief.win`, `${words}.debrief.lose`, ...[...objectives].map((o) => `${words}.objective.${o}`)];
    // a side's own card (`<words>.brief.<side>`, `<words>.debrief.win.<side>`) stands in for the plain one
    for (const key of need) if (!ctx.words.has(key) && !(side !== undefined && (key === `${words}.brief` || key === `${words}.debrief.win`) && ctx.words.has(`${key}.${side}`))) err('$.words', `the words have no card "${key}"`);
  }

  function checkSpacing(): void {
    const root = v as Record<string, unknown>;
    const map = ctx.map as MissionMapInfo;
    const width = map.bounds.maxX - map.bounds.minX;
    if (width < 3200) { err('$.map.core', `the map is ${width} wide; a campaign mission needs a map at least 3,200 wide (spacing standard)`); return; }
    const tier = width >= 6000 ? { s1: 3800, s2: 1800 } : width >= 4800 ? { s1: 3200, s2: 1500 } : { s1: 2400, s2: 1200 };
    const players = list('players').filter(isObj);
    const me = players.find((p) => p['slot'] === 1);
    if (me === undefined || map.startPositions === undefined) return;
    const noBase = me['base'] === 'none';
    const s2 = noBase ? 1200 : tier.s2;
    const areaOf = (id: unknown): [number, number] | undefined => (typeof id === 'string' ? areaAt.get(id) : undefined);
    let from: [number, number] | undefined;
    if (noBase) {
      const g = list('units').find((u) => isObj(u) && u['owner'] === 1);
      from = isObj(g) ? areaOf(g['at']) : undefined;
      if (from === undefined) { const o = ((root['objects'] as unknown[] | undefined) ?? []).find((x) => isObj(x) && x['owner'] === 1); if (isObj(o) && Array.isArray(o['at'])) from = [o['at'][0] as number, o['at'][1] as number]; }
    } else {
      const sp = isInt(me['start']) ? map.startPositions[(me['start'] as number) - 1] : undefined;
      if (sp !== undefined) from = [sp.x, sp.y];
    }
    if (from === undefined) return;
    const [fx, fy] = from;
    const hostile = (slot: unknown): boolean => { const p = players.find((q) => q['slot'] === slot); return p !== undefined && p['team'] !== me['team']; };
    const dist = (x: number, y: number): number => { const dx = x - fx; const dy = y - fy; return Math.round(Math.sqrt(dx * dx + dy * dy)); };
    const rangeOf = (units: unknown): number => (Array.isArray(units) ? units : []).reduce<number>((m, u) => Math.max(m, isObj(u) && isStr(u['template']) ? ctx.weaponRange?.(u['template']) ?? 0 : 0), 0);
    const need = (units: unknown): number => Math.max(s2, 2 * rangeOf(units));
    const tooNear = (path: string, what: string, d: number, min: number, rule: string): void => {
      if (d < min) err(path, `${what} is ${d} from your start; the spacing standard (${rule}) needs at least ${min} on this ${width}-wide map`);
    };
    players.forEach((p, i) => {
      if (p['kind'] !== 'ai' || !hostile(p['slot']) || !isInt(p['start'])) return;
      const sp = map.startPositions?.[(p['start'] as number) - 1];
      if (sp !== undefined) tooNear(`$.players[${i}].start`, `the enemy base (start ${p['start']})`, dist(sp.x, sp.y), tier.s1, 'S1');
    });
    list('units').forEach((g, i) => {
      if (!isObj(g) || !hostile(g['owner'])) return;
      const a = areaOf(g['at']);
      if (a !== undefined) tooNear(`$.units[${i}].at`, `the hostile group at "${String(g['at'])}"`, dist(a[0], a[1]), need(g['units']), 'S2');
    });
    ((root['objects'] as unknown[] | undefined) ?? []).forEach((o, i) => {
      // owner 0 is neutral (a prop or a capturable): never hostile, so never spaced
      if (!isObj(o) || o['owner'] === 0 || !hostile(o['owner']) || !Array.isArray(o['at']) || !isStr(o['template'])) return;
      const d = dist(o['at'][0] as number, o['at'][1] as number);
      // a hostile structure placed at the start is part of a base (S1); one placed mid-mission (`later`) is a group arriving (S2), base or not
      const baseLike = ctx.isStructure?.(o['template']) === true && !noBase && o['later'] !== true;
      const min = Math.max(baseLike ? tier.s1 : s2, 2 * (ctx.weaponRange?.(o['template']) ?? 0));
      tooNear(`$.objects[${i}].at`, `the hostile ${o['template']}`, d, min, baseLike ? 'S1' : 'S2');
    });
    const teamUnits = new Map<string, { owner: unknown; units: unknown }>();
    for (const t of list('teams')) if (isObj(t) && isStr(t['id'])) teamUnits.set(t['id'], { owner: t['owner'], units: t['units'] });
    list('triggers').forEach((t, i) => {
      if (!isObj(t) || !Array.isArray(t['do'])) return;
      t['do'].forEach((a, j) => {
        if (!isObj(a) || a['type'] !== 'spawnTeam' || !isStr(a['team'])) return;
        const team = teamUnits.get(a['team']);
        const at = areaOf(a['at']);
        if (team === undefined || at === undefined || !hostile(team.owner)) return;
        tooNear(`$.triggers[${i}].do[${j}].at`, `the spawn of hostile team "${a['team']}" at "${String(a['at'])}"`, dist(at[0], at[1]), need(team.units), 'S2');
      });
    });
  }

  return errors.length === 0 ? { ok: true, errors: [], value: v as unknown as MissionDoc } : { ok: false, errors };
}
