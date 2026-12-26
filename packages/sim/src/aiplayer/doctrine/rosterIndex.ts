// The roster index (docs/plans/2050-ai-roster.md section 1, task R1): one pure function that reads the loaded rules and says, for every
// object the player may build and every special power, upgrade and science, which engine MECHANICS it uses. The sim's doctrine, the content
// tools and the balance harness all call it, so there is one reading of the rules. It names no unit, power or upgrade: it keys on the
// mechanic (a power's `power` kind, a component type, a few kind flags), which is shared by every faction.
//
// Pure: no clock, no random, no float arithmetic; every list comes out in code-point order so the report and any hash taken over it are
// the same on every machine (docs/components/dmath.md).
import { describeRule, MECHANIC_KINDS, MECHANICS } from './mechanics';
import type { MechanicRule } from './mechanics';

type Rec = Readonly<Record<string, unknown>>;

/** The parts of a loaded 2050 ruleset the index reads (the `entries` of `objects`, `specialPowers`, `upgrades`, `sciences`, `commands`, `commandSets`). */
export interface RosterRules {
  readonly objects: readonly Rec[];
  readonly specialPowers: readonly Rec[];
  readonly upgrades: readonly Rec[];
  readonly sciences: readonly Rec[];
  readonly commands: readonly Rec[];
  readonly commandSets: readonly Rec[];
}

export interface RosterObject {
  readonly id: string;
  readonly faction: string;
  readonly category: string;
  readonly cost: number;
  readonly mechanics: readonly string[];
  /** The special powers it hosts, from its components and its command set. */
  readonly powers: readonly string[];
}
export interface RosterPower {
  readonly id: string;
  readonly mechanic: string;
  readonly hostedBy: readonly string[];
  readonly requiredScience: string | null;
  /** The sciences that unlock a command which fires it. */
  readonly sciences: readonly string[];
}
export interface RosterUpgrade {
  readonly id: string;
  readonly cost: number;
  readonly mechanics: readonly string[];
  /** The objects whose components it triggers. */
  readonly changes: readonly string[];
}
export interface RosterScience {
  readonly id: string;
  readonly cost: number;
  readonly mechanics: readonly string[];
  readonly prerequisites: readonly string[];
}
/** An object that hosts special powers, buildable or not (`powerHostsOf`). */
export interface PowerHost {
  readonly id: string;
  readonly faction: string;
  readonly buildable: boolean;
  readonly powers: readonly string[];
}
export interface RosterIndex {
  readonly objects: readonly RosterObject[];
  readonly powers: readonly RosterPower[];
  readonly upgrades: readonly RosterUpgrade[];
  readonly sciences: readonly RosterScience[];
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sortedUnique = (xs: Iterable<string>): string[] => [...new Set(xs)].sort(cmp);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const rec = (v: unknown): Rec => (typeof v === 'object' && v !== null ? (v as Rec) : {});
const recs = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec) : []);
const byId = (xs: readonly Rec[]): Rec[] => [...xs].sort((a, b) => cmp(str(a['id']), str(b['id'])));

/** The special powers an object hosts, from its components and its command set. */
function hostedPowersIn(o: Rec, commands: ReadonlyMap<string, Rec>, sets: ReadonlyMap<string, Rec>): string[] {
  const ids: string[] = [];
  for (const c of recs(o['components'])) { const p = str(rec(c['config'])['specialPower']); if (p !== '') ids.push(p); }
  for (const slot of recs(rec(sets.get(str(o['commandSet'])))['slots'])) { const p = str(commands.get(str(slot['command']))?.['specialPower']); if (p !== '') ids.push(p); }
  return sortedUnique(ids);
}

/**
 * Every object of the rules that hosts a special power, buildable or not. The roster index lists only what a player may build; the HQ and a packed form (a Hideout, a
 * Caravan) are not buildable but host powers, and the completeness check of a faction's spec needs them too. Reads the same rules as `buildRosterIndex`.
 */
export function powerHostsOf(rules: RosterRules): PowerHost[] {
  const commands = new Map(rules.commands.map((c) => [str(c['id']), c]));
  const sets = new Map(rules.commandSets.map((s) => [str(s['id']), s]));
  return byId(rules.objects).map((o) => ({ id: str(o['id']), faction: str(o['faction']), buildable: o['buildable'] === 'yes', powers: hostedPowersIn(o, commands, sets) }))
    .filter((h) => h.powers.length > 0);
}

/**
 * The units and structures of one faction a player may build (category unit or structure, `buildable` yes or ignorePrerequisites), in code-point order. The balance harness's "Never built" list
 * and the content tool's build-order coverage check both read the roster by this one function.
 */
export function buildableRosterIds(objects: readonly Rec[], factionId: string): string[] {
  return objects.filter((o) => o['faction'] === factionId && (o['category'] === 'unit' || o['category'] === 'structure') && (o['buildable'] === 'yes' || o['buildable'] === 'ignorePrerequisites')).map((o) => str(o['id'])).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Reads the ruleset into the roster index. */
export function buildRosterIndex(rules: RosterRules): RosterIndex {
  const objects = byId(rules.objects);
  const commands = new Map(rules.commands.map((c) => [str(c['id']), c]));
  const sets = new Map(rules.commandSets.map((s) => [str(s['id']), s]));
  const powerKind = new Map(rules.specialPowers.map((p) => [str(p['id']), str(p['power'])]));
  const powerMechanic = (id: string): string => `power:${powerKind.get(id) ?? 'unknown'}`;

  const rosterObjects: RosterObject[] = objects.filter((o) => o['buildable'] === 'yes').map((o) => {
    const id = str(o['id']);
    const powers = hostedPowersIn(o, commands, sets);
    const mechanics = [
      ...recs(o['components']).map((c) => `component:${str(c['type'])}`),
      ...strs(o['kinds']).filter((k) => MECHANIC_KINDS.has(k)).map((k) => `kind:${k}`),
      ...powers.map(powerMechanic),
    ];
    return { id, faction: str(o['faction']), category: str(o['category']), cost: num(rec(o['cost'])['money']), mechanics: sortedUnique(mechanics), powers };
  });

  const hosts = new Map<string, string[]>();
  for (const o of rosterObjects) for (const p of o.powers) hosts.set(p, [...(hosts.get(p) ?? []), o.id]);
  const unlockedBy = new Map<string, string[]>(); // a power id -> the sciences on commands that fire it
  const scienceUnlocks = new Map<string, Set<string>>(); // a science id -> the `science:<use>` tokens
  const unlock = (science: string, token: string): void => { const s = scienceUnlocks.get(science) ?? new Set<string>(); s.add(token); scienceUnlocks.set(science, s); };
  const gates = new Set<string>(); // upgrade ids that a command or a prerequisite needs
  const researched = new Set<string>(); // upgrade ids that a research command buys
  for (const c of rules.commands) {
    const action = str(c['action']);
    const token = action.startsWith('specialPower') ? 'science:power' : action === 'unitBuild' ? 'science:unit' : action === 'playerUpgrade' || action === 'objectUpgrade' ? 'science:upgrade' : 'science:command';
    for (const s of strs(c['sciences'])) {
      unlock(s, token);
      const p = str(c['specialPower']);
      if (p !== '') unlockedBy.set(p, [...(unlockedBy.get(p) ?? []), s]);
    }
    if (action.startsWith('specialPower') && str(c['upgrade']) !== '') gates.add(str(c['upgrade']));
    if ((action === 'playerUpgrade' || action === 'objectUpgrade') && str(c['upgrade']) !== '') researched.add(str(c['upgrade']));
  }
  for (const p of rules.specialPowers) { const s = str(p['requiredScience']); if (s !== '') { unlock(s, 'science:power'); unlockedBy.set(str(p['id']), [...(unlockedBy.get(str(p['id'])) ?? []), s]); } }
  for (const s of rules.sciences) for (const pre of strs(s['prerequisites'])) unlock(pre, 'science:prerequisite');
  for (const o of objects) for (const pre of recs(o['prerequisites'])) { const u = str(pre['upgrade']); if (u !== '') gates.add(u); }

  const triggers = new Map<string, { types: Set<string>; objects: Set<string> }>(); // an upgrade id -> what it changes
  for (const o of objects) {
    for (const c of recs(o['components'])) {
      for (const u of strs(rec(c['config'])['triggeredBy'])) {
        const t = triggers.get(u) ?? { types: new Set<string>(), objects: new Set<string>() };
        t.types.add(`component:${str(c['type'])}`);
        t.objects.add(str(o['id']));
        triggers.set(u, t);
      }
    }
  }

  const powers: RosterPower[] = byId(rules.specialPowers).map((p) => {
    const id = str(p['id']);
    const req = str(p['requiredScience']);
    return { id, mechanic: powerMechanic(id), hostedBy: sortedUnique(hosts.get(id) ?? []), requiredScience: req === '' ? null : req, sciences: sortedUnique(unlockedBy.get(id) ?? []) };
  });
  const upgrades: RosterUpgrade[] = byId(rules.upgrades).map((u) => {
    const id = str(u['id']);
    const t = triggers.get(id);
    const mechanics = [...(t?.types ?? []), ...(gates.has(id) ? ['upgrade:gate'] : []), ...(researched.has(id) ? ['upgrade:research'] : [])];
    return { id, cost: num(rec(u['cost'])['money']), mechanics: sortedUnique(mechanics), changes: sortedUnique(t?.objects ?? []) };
  });
  const sciences: RosterScience[] = byId(rules.sciences).map((s) => {
    const id = str(s['id']);
    return { id, cost: num(s['purchaseCost']), mechanics: sortedUnique(scienceUnlocks.get(id) ?? []), prerequisites: sortedUnique(strs(s['prerequisites'])) };
  });
  return { objects: rosterObjects, powers, upgrades, sciences };
}

export type RowKind = 'object' | 'power' | 'upgrade' | 'science';
export interface CoverageRow {
  readonly kind: RowKind;
  readonly id: string;
  /** Its mechanics with what the AI does about each. An item with none reads "not used: reason". */
  readonly mechanics: readonly { readonly key: string; readonly rule: MechanicRule | undefined; readonly text: string }[];
  readonly notUsed: string | null;
}
export interface Coverage {
  readonly rows: readonly CoverageRow[];
  /** Mechanics in use that the table has no row for, with the items that use them. The check fails on any. */
  readonly unknown: readonly { readonly mechanic: string; readonly usedBy: readonly string[] }[];
  /** Mechanics in the table that no item in these rules uses. Informational. */
  readonly unused: readonly string[];
  /** How many mechanics in use have each status, and how many of each kind of item. */
  readonly byStatus: Readonly<Record<string, number>>;
  readonly counts: Readonly<Record<RowKind, number>>;
}

const NOT_USED_REASON: Record<RowKind, string> = {
  object: 'it has no component, kind or power that is a mechanic',
  power: 'no mechanic found',
  upgrade: 'no command researches it, no object component names it and nothing needs it',
  science: 'it unlocks nothing the index can see and leads to no other science (a faction or rank marker)',
};

/** Checks every mechanic the index finds against the table. */
export function coverage(index: RosterIndex, table: Readonly<Record<string, MechanicRule>> = MECHANICS): Coverage {
  const rows: CoverageRow[] = [];
  const users = new Map<string, string[]>();
  const add = (kind: RowKind, id: string, keys: readonly string[]): void => {
    const mechanics = keys.map((key) => ({ key, rule: table[key], text: describeRule(table[key]) }));
    for (const k of keys) users.set(k, [...(users.get(k) ?? []), id]);
    rows.push({ kind, id, mechanics, notUsed: keys.length === 0 ? `not used: ${NOT_USED_REASON[kind]}` : null });
  };
  for (const o of index.objects) add('object', o.id, o.mechanics);
  for (const p of index.powers) add('power', p.id, [p.mechanic]);
  for (const u of index.upgrades) add('upgrade', u.id, u.mechanics);
  for (const s of index.sciences) add('science', s.id, s.mechanics);
  const used = [...users.keys()].sort(cmp);
  const byStatus: Record<string, number> = {};
  for (const k of used) { const st = table[k]?.status ?? 'unknown'; byStatus[st] = (byStatus[st] ?? 0) + 1; }
  return {
    rows,
    unknown: used.filter((k) => table[k] === undefined).map((mechanic) => ({ mechanic, usedBy: sortedUnique(users.get(mechanic) ?? []) })),
    unused: Object.keys(table).filter((k) => !users.has(k)).sort(cmp),
    byStatus,
    counts: { object: index.objects.length, power: index.powers.length, upgrade: index.upgrades.length, science: index.sciences.length },
  };
}

/** The check's failure lines: one per unknown mechanic. Empty when every mechanic has a row. */
export function coverageProblems(c: Coverage): string[] {
  return c.unknown.map((u) => `AI roster: unknown mechanic "${u.mechanic}" used by ${u.usedBy.slice(0, 4).join(', ')}${u.usedBy.length > 4 ? ` and ${u.usedBy.length - 4} more` : ''}: give it a row in packages/sim/src/aiplayer/doctrine/mechanics.ts (planned with an R-task, or skipped with a decision); only solar.io exempts one`);
}
