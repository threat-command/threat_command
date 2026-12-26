// What the powers and purchases features read from the loaded rules (docs/plans/2050-ai-roster.md section 6, task R6). The roster index (rosterIndex.ts) answers the same questions
// over the raw rules JSON for the content tools; the sim holds compiled content, so this view reads that. It names no unit, power, upgrade or science: it follows the data's own
// links, an upgrade to the components it triggers, a science to the commands and powers that need it. Derived once per content object and kept in a module cache (never saved:
// the content is not part of a checkpoint, a load makes the view again from it).
//
// Pure and in code-point order, so the same rules give the same view on every machine (docs/components/dmath.md).

import type { CommandDef, SimContent } from '../../contracts';

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (xs: Iterable<string>): string[] => [...new Set(xs)].sort(cmp);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** What buying a science opens up, from the commands and powers that name it. */
export interface ScienceUse {
  readonly powers: readonly string[];
  readonly units: readonly string[];
  readonly upgrades: readonly string[];
  /** Other commands (a purchase button is not one). */
  readonly commands: number;
}

/** What an upgrade is needed for besides changing components: templates whose prerequisites name it, and powers whose button needs it. */
export interface UpgradeGate {
  readonly templates: readonly string[];
  readonly powers: readonly string[];
}

export interface RulesView {
  /** Upgrade id to the templates holding a component it triggers. */
  readonly users: ReadonlyMap<string, readonly string[]>;
  /** Upgrade id to the upgrades it excludes (a component it triggers lists them as conflicts). */
  readonly excludes: ReadonlyMap<string, readonly string[]>;
  /** Upgrade id to the templates its spawn components create. */
  readonly spawns: ReadonlyMap<string, readonly string[]>;
  readonly gates: ReadonlyMap<string, UpgradeGate>;
  readonly scienceUses: ReadonlyMap<string, ScienceUse>;
  /** Power id to the buttons that fire it. */
  readonly buttons: ReadonlyMap<string, readonly CommandDef[]>;
}

// persist: cache - per content object, derived from it
const cache = new WeakMap<object, RulesView>();

export function rulesViewOf(content: SimContent): RulesView {
  let v = cache.get(content);
  if (v === undefined) {
    v = build(content);
    cache.set(content, v);
  }
  return v;
}

const POWER_ACTIONS = new Set(['specialPower', 'specialPowerFromShortcut', 'specialPowerConstruct', 'specialPowerConstructFromShortcut']);

function build(content: SimContent): RulesView {
  const users = new Map<string, Set<string>>();
  const excludes = new Map<string, Set<string>>();
  const spawns = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, k: string, v: string): void => { const s = m.get(k) ?? new Set<string>(); s.add(v); m.set(k, s); };

  const gateTemplates = new Map<string, Set<string>>();
  const gatePowers = new Map<string, Set<string>>();
  for (const t of content.templates) {
    for (const c of t.components) {
      const cfg = typeof c.config === 'object' && c.config !== null ? (c.config as Record<string, unknown>) : {};
      const triggers = strs(cfg['triggeredBy']);
      const conflicts = strs(cfg['conflictsWith']);
      const ocl = typeof cfg['ocl'] === 'string' ? content.ocls.get(cfg['ocl']) : undefined;
      for (const u of triggers) {
        add(users, u, t.id);
        for (const x of conflicts) if (x !== u) { add(excludes, u, x); add(excludes, x, u); }
        if (c.type === 'upgrade.spawn' && ocl !== undefined) for (const s of ocl.steps) if (s.kind === 'createObject') for (const o of s.objects) add(spawns, u, o);
      }
    }
    for (const p of t.prerequisites) if ('upgrade' in p) add(gateTemplates, p.upgrade, t.id);
  }

  const buttons = new Map<string, CommandDef[]>();
  const uses = new Map<string, { powers: Set<string>; units: Set<string>; upgrades: Set<string>; commands: number }>();
  const use = (s: string): { powers: Set<string>; units: Set<string>; upgrades: Set<string>; commands: number } => {
    let u = uses.get(s);
    if (u === undefined) { u = { powers: new Set(), units: new Set(), upgrades: new Set(), commands: 0 }; uses.set(s, u); }
    return u;
  };
  for (const id of sorted(content.commands.keys())) {
    const c = content.commands.get(id) as CommandDef;
    if (c.specialPower !== null && POWER_ACTIONS.has(c.action)) {
      buttons.set(c.specialPower, [...(buttons.get(c.specialPower) ?? []), c]);
      if (c.options.includes('needUpgrade') && c.upgrade !== null) add(gatePowers, c.upgrade, c.specialPower);
    }
    if (c.action === 'purchaseScience') continue;
    for (const s of c.sciences) {
      const u = use(s);
      if (c.specialPower !== null && POWER_ACTIONS.has(c.action)) u.powers.add(c.specialPower);
      else if (c.action === 'unitBuild' && c.object !== null) u.units.add(c.object);
      else if ((c.action === 'playerUpgrade' || c.action === 'objectUpgrade') && c.upgrade !== null) u.upgrades.add(c.upgrade);
      else u.commands++;
    }
  }
  for (const id of sorted(content.specialPowers.keys())) {
    const p = content.specialPowers.get(id)!;
    if (p.requiredScience !== null) use(p.requiredScience).powers.add(p.id);
  }

  const frozen = (m: Map<string, Set<string>>): ReadonlyMap<string, readonly string[]> => new Map([...m.keys()].sort(cmp).map((k) => [k, sorted(m.get(k)!)]));
  const gates = new Map<string, UpgradeGate>();
  for (const u of sorted([...gateTemplates.keys(), ...gatePowers.keys()])) gates.set(u, { templates: sorted(gateTemplates.get(u) ?? []), powers: sorted(gatePowers.get(u) ?? []) });
  return {
    users: frozen(users), excludes: frozen(excludes), spawns: frozen(spawns), gates, buttons,
    scienceUses: new Map(sorted(uses.keys()).map((k) => { const u = uses.get(k)!; return [k, { powers: sorted(u.powers), units: sorted(u.units), upgrades: sorted(u.upgrades), commands: u.commands }]; })),
  };
}
