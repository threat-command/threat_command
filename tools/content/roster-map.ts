// `npm run content -- roster-map [--zh-rules <dir>]`: how much of the 2050 roster still stands in for a Zero Hour entry (docs/plans/2050-faction-identity.md section 10, task FI-0).
// It reads the committed 2050 rules, the frozen baseline of 2050-to-Zero Hour pairs (`tests/fixtures/roster-baseline.json`) and a local rules import of solar.io's own install, read-only.
// It prints object ids and counts, never a Zero Hour value, writes nothing, and exits non-zero above its targets:
// - mechanic twins: a faction entry whose non-generic component types cover its counterpart's (a counterpart with only generic types is a role match: listed, allowed);
// - tech edges: preserved prerequisite edges, entries that require a rank science, and each faction's edges its counterpart lacks;
// - powers: special powers whose canonical kind is a Zero Hour general power;
// - upgrades: a faction upgrade whose effect (module type and the kind of object that carries it) equals one of the matching Zero Hour faction's.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from './build-rules';
import { counterparts } from './zh-footprints';
import { ZH_SIGNATURE_COMPONENTS } from './originality';
import { canonicalComponentType, canonicalSpecialPower } from '@threat-command/packs/sim';

/**
 * Engine plumbing every ruleset uses: sharing it makes no entry a Zero Hour copy. An exact type, or a prefix ending in `.*`. A signature type (`ZH_SIGNATURE_COMPONENTS`, with its aliases) is
 * never on this list: roster-map.test.ts fails if one is. Do not add a type here to make a count fall; add it only when it is plumbing.
 */
export const GENERIC_COMPONENTS: readonly string[] = [
  'body.*', 'death.destroy', 'death.spawn', 'death.dropCrate', 'death.ejectPilot', 'death.fireWeapon', 'death.instant', 'death.removeUpgrade', 'death.powerCompletion', 'slowDeath.basic', 'slowDeath.jet', 'slowDeath.helicopter', 'physics', 'squish', 'flammable', 'poisoned', 'autoHeal', 'autoFindHealing', 'baseRegenerate', 'lifetime',
  'production', 'productionExit.*', 'onCreate.*', 'upgrade.*', 'dock.*', 'parkingPlace', 'radar', 'powerPlant', 'autoDeposit', 'dynamicShroudClearingRange',
  'stealth', 'stealthDetector', 'spyVision', 'power.spyVision', 'power.cleanupArea', 'cleanupHazard', 'countermeasures', 'generateMinefield', 'fireWeapon.periodic', 'assistedTargeting',
  'ai.basic', 'ai.jet', 'ai.transport', 'ai.dozer', 'ai.worker', 'ai.supplyTruck', 'ai.deliverPayload', 'ai.deployStyle', 'commandButtonHunt',
  'container.transport', 'container.garrison', 'container.heal',
  'spawn', 'slaved', 'specialAbility', 'power.ability', 'power.spawn',
];

/** Does `type` (neutral or canonical) match the generic list? */
export function isGeneric(type: string, list: readonly string[] = GENERIC_COMPONENTS): boolean {
  return list.some((g) => (g.endsWith('.*') ? type.startsWith(g.slice(0, -1)) : type === g));
}

/** Special power kinds (engine names) that are Zero Hour general powers and superweapons. A unit's own ability (capture a building, plant charges) is not on it. */
export const ZH_GENERAL_POWER_KINDS: readonly string[] = [
  'cashBounty', 'cashHack', 'frenzy', 'earlyFrenzy', 'repairVehicles', 'earlyRepairVehicles', 'artilleryBarrage', 'clusterMines', 'nukeClusterMines', 'leafletDrop', 'earlyLeafletDrop',
  'changeBattlePlans', 'particleUplinkCannon', 'lazrParticleUplinkCannon', 'supwParticleUplinkCannon', 'particleCannon', 'neutronMissile', 'nukeNeutronMissile', 'supwNeutronMissile',
  'scudStorm', 'gpsScrambler', 'slthGpsScrambler', 'ambush', 'sneakAttack', 'spyDrone', 'spySatellite', 'paradropAmerica', 'infaParadropAmerica', 'tankParadrop',
  'carpetBomb', 'chinaCarpetBomb', 'earlyChinaCarpetBomb', 'airfCarpetBomb', 'napalmStrike', 'empPulse', 'daisyCutter', 'airfDaisyCutter', 'anthraxBomb', 'spectreGunship', 'airfSpectreGunship',
  'a10ThunderboltStrike', 'airfA10ThunderboltStrike', 'ciaIntelligence', 'crateDrop', 'cleanupArea', 'communicationsDownload', 'terrorCell', 'blackMarketNuke', 'launchBaikonurRocket',
  'suprCruiseMissile', 'battleshipBombardment',
];

/** Targets (plan section 2, done-when 2). */
export const TARGETS = { twinsPerFaction: 0, rankGates: 0, minDifferingEdgesPerFaction: 1, powersPerFaction: 0, upgradeMatchesPerFaction: 3 } as const;

/** The id prefix of the science a general's card unit waits for (tools/content/build-generals.ts `cardScienceIdOf`). */
const CARD_UNIT_SCIENCE = 'u2050.Science_Unit_';

export const FACTIONS = ['argent', 'kiln', 'fray'] as const;
type Faction = (typeof FACTIONS)[number];
const BASELINE = 'tools/content/tests/fixtures/roster-baseline.json';

interface Obj { id: string; faction?: string | null; kinds?: readonly string[]; prerequisites?: readonly Record<string, unknown>[]; commandSet?: string | null; components?: readonly { type: string; config?: Record<string, unknown> }[] }
export interface RosterInput {
  /** The 2050 rules objects. */
  objects: readonly Obj[];
  /** The Zero Hour objects (read-only import). */
  zhObjects: readonly Obj[];
  /** 2050 id to Zero Hour id pairs: the frozen baseline plus today's `counterparts()`. */
  pairs: readonly (readonly [string, string])[];
  sciences: readonly { id: string; prerequisites: readonly string[] }[];
  powers: readonly { id: string; power: string; requiredScience: string | null }[];
  commands: readonly { id: string; specialPower?: string | null; action?: string; upgrade?: string | null }[];
  commandSets: readonly { id: string; slots: readonly { slot?: number; command: string }[] }[];
  factions: readonly { id: string; intrinsicSciences: readonly string[] }[];
}

export interface Line { faction: string; id: string; detail: string }
export interface RosterReport {
  twins: Line[]; roleMatches: Line[];
  rankGates: Line[]; preservedEdges: Line[]; differingEdges: Record<Faction, number>;
  powers: Line[]; upgrades: Line[];
  failures: string[];
}

/** The faction key of an object: `u2050.FactionArgent` is `argent`; neutral and none are `other`. */
const factionOf = (o: Obj): string => (o.faction ?? '').replace(/^u2050\.Faction/, '').replace(/^./, (c) => c.toLowerCase()) || 'other';

/** An AirF_ / Lazr_ ... general variant is the base object for an edge comparison. */
const GENERAL_PREFIX = /^zh\.(?:AirF|Lazr|SupW|Infa|Nuke|Tank|Chem|Slth|Demo|Boss|GC)_/;
const base = (zhId: string): string => zhId.replace(GENERAL_PREFIX, 'zh.');

const typesOf = (o: Obj, canon: boolean): Set<string> => new Set((o.components ?? []).map((c) => (canon ? canonicalComponentType(c.type) : c.type)));
const prereqIds = (o: Obj): string[] => (o.prerequisites ?? []).flatMap((p) => (Array.isArray(p['anyOfObjects']) ? (p['anyOfObjects'] as string[]) : []));

const kindClass = (o: Obj): string => {
  const k = new Set(o.kinds ?? []);
  return k.has('structure') ? 'structure' : k.has('aircraft') ? 'aircraft' : k.has('vehicle') ? 'vehicle' : k.has('infantry') ? 'infantry' : 'other';
};

/**
 * A command-set swap that only advances a button to its own next step: the object's bar and the swapped bar differ in one slot, where the bar of the swap's own upgrade (the step I button) gives way to
 * another upgrade button (step II), nothing added or removed. It gives the player no mechanic of its own, so it carries no signature (roster-map: step-swap command sets carry no signature).
 * Any other swap (a button added or removed, another kind of button) keeps its signature.
 */
export function isStepSwap(o: Obj, cfg: Record<string, unknown> | undefined, input: Pick<RosterInput, 'commands' | 'commandSets'>): boolean {
  const next = typeof cfg?.['commandSet'] === 'string' ? cfg['commandSet'] : null;
  const triggers = Array.isArray(cfg?.['triggeredBy']) ? (cfg['triggeredBy'] as string[]) : [];
  if (next === null || o.commandSet == null) return false;
  const from = input.commandSets.find((x) => x.id === o.commandSet)?.slots;
  const to = input.commandSets.find((x) => x.id === next)?.slots;
  if (from === undefined || to === undefined || from.length !== to.length) return false;
  const nextBySlot = new Map(to.map((x) => [x.slot, x.command]));
  const changed = from.filter((x) => nextBySlot.get(x.slot) !== x.command);
  if (changed.length !== 1 || from.some((x) => !nextBySlot.has(x.slot))) return false;
  const was = input.commands.find((c) => c.id === changed[0]!.command);
  const now = input.commands.find((c) => c.id === nextBySlot.get(changed[0]!.slot));
  return was?.action === 'playerUpgrade' && now?.action === 'playerUpgrade' && was.upgrade != null && triggers.includes(was.upgrade);
}

/** upgrade id to the sorted effect set it has: `<module type>@<kind of the object carrying it>`, and the groups of the objects that carry it. A component `skip` answers true for adds no effect. */
function upgradeEffects(objects: readonly Obj[], group: (o: Obj) => string, skip: (o: Obj, c: { type: string; config?: Record<string, unknown> }) => boolean = () => false): Map<string, { effect: Set<string>; groups: Set<string> }> {
  const out = new Map<string, { effect: Set<string>; groups: Set<string> }>();
  for (const o of objects) {
    for (const c of o.components ?? []) {
      if (!c.type.startsWith('upgrade.')) continue;
      const trig = c.config?.['triggeredBy'];
      if (!Array.isArray(trig)) continue;
      if (skip(o, c)) continue;
      for (const u of trig as string[]) {
        const e = out.get(u) ?? { effect: new Set<string>(), groups: new Set<string>() };
        e.effect.add(`${c.type}@${kindClass(o)}`);
        e.groups.add(group(o));
        out.set(u, e);
      }
    }
  }
  return out;
}

/** The factions a special power belongs to: the faction science chain behind it, the objects that carry it, and the objects whose command set offers it. */
function powerFactions(input: RosterInput): Map<string, Set<string>> {
  const sciOwner = new Map<string, string>();
  for (const f of input.factions) for (const s of f.intrinsicSciences) sciOwner.set(s, f.id.replace(/^u2050\.Faction/, '').replace(/^./, (c) => c.toLowerCase()));
  const sciById = new Map(input.sciences.map((s) => [s.id, s]));
  const rootsOf = (s: string, seen = new Set<string>()): Set<string> => {
    const out = new Set<string>();
    if (seen.has(s)) return out;
    seen.add(s);
    const owner = sciOwner.get(s);
    if (owner !== undefined) out.add(owner);
    for (const p of sciById.get(s)?.prerequisites ?? []) for (const r of rootsOf(p, seen)) out.add(r);
    return out;
  };
  const cmdPower = new Map(input.commands.map((c) => [c.id, c.specialPower ?? null]));
  const setPowers = new Map(input.commandSets.map((s) => [s.id, s.slots.map((x) => cmdPower.get(x.command)).filter((x): x is string => typeof x === 'string')]));
  const out = new Map<string, Set<string>>();
  const add = (power: string, f: string): void => { const s = out.get(power) ?? new Set<string>(); s.add(f); out.set(power, s); };
  for (const p of input.powers) if (p.requiredScience !== null) for (const r of rootsOf(p.requiredScience)) add(p.id, r);
  for (const o of input.objects) {
    const f = factionOf(o);
    for (const c of o.components ?? []) { const sp = c.config?.['specialPower']; if (typeof sp === 'string') add(sp, f); }
    for (const sp of setPowers.get(o.commandSet ?? '') ?? []) add(sp, f);
  }
  return out;
}

/** The roster map of the 2050 rules against Zero Hour. Pure: every input is passed in. */
export function rosterMap(input: RosterInput): RosterReport {
  const byId = new Map(input.objects.map((o) => [o.id, o]));
  const zhById = new Map(input.zhObjects.map((o) => [o.id, o]));
  const pairsOf = new Map<string, Set<string>>();
  for (const [a, z] of input.pairs) pairsOf.set(a, (pairsOf.get(a) ?? new Set<string>()).add(z));
  const report: RosterReport = { twins: [], roleMatches: [], rankGates: [], preservedEdges: [], differingEdges: { argent: 0, kiln: 0, fray: 0 }, powers: [], upgrades: [], failures: [] };
  const isFaction = (f: string): f is Faction => (FACTIONS as readonly string[]).includes(f);

  // mechanic twins
  const signature = new Set(ZH_SIGNATURE_COMPONENTS);
  for (const o of [...input.objects].sort((a, b) => a.id.localeCompare(b.id))) {
    const f = factionOf(o);
    if (!isFaction(f)) continue;
    const mine = typesOf(o, true);
    let twin: string | null = null;
    let role: string | null = null;
    for (const zid of [...(pairsOf.get(o.id) ?? [])].sort()) {
      const z = zhById.get(zid);
      if (z === undefined) continue;
      const theirs = [...typesOf(z, true)].filter((t) => !isGeneric(t) || signature.has(t));
      if (theirs.length === 0) role ??= zid;
      else if (theirs.every((t) => mine.has(t))) twin ??= zid;
    }
    if (twin !== null) report.twins.push({ faction: f, id: o.id, detail: twin });
    else if (role !== null) report.roleMatches.push({ faction: f, id: o.id, detail: role });
  }

  // tech edges, rank-science gates. A card unit's own science (`u2050.Science_Unit_<Entry>`, generals.json `from: "card"`) is not a rank science: no rank buys it, only the general's card grants it.
  const rankScience = (p: Record<string, unknown>): p is { science: string } => typeof p['science'] === 'string' && !p['science'].startsWith(CARD_UNIT_SCIENCE);
  for (const o of input.objects) {
    const gate = (o.prerequisites ?? []).find(rankScience);
    if (gate !== undefined) report.rankGates.push({ faction: factionOf(o), id: o.id, detail: gate.science });
  }
  for (const o of input.objects) {
    const f = factionOf(o);
    if (!isFaction(f) || !pairsOf.has(o.id)) continue;
    for (const dep of prereqIds(o)) {
      const target = byId.get(dep);
      const preserved = [...(pairsOf.get(o.id) ?? [])].some((za) => {
        const zhNeeds = new Set(prereqIds(zhById.get(za) ?? { id: za }).map(base));
        return [...(pairsOf.get(dep) ?? [])].some((zb) => zhNeeds.has(base(zb)));
      });
      if (preserved) report.preservedEdges.push({ faction: f, id: o.id, detail: `requires ${dep}` });
      else if (target !== undefined) report.differingEdges[f]++;
    }
  }

  // powers
  const owners = powerFactions(input);
  const flagged = new Set(ZH_GENERAL_POWER_KINDS);
  for (const p of input.powers) {
    if (!flagged.has(canonicalSpecialPower(p.power))) continue;
    const fs = [...(owners.get(p.id) ?? [])].filter((f) => f !== 'other');
    for (const f of fs.length > 0 ? fs : ['unattributed']) report.powers.push({ faction: f, id: p.id, detail: canonicalSpecialPower(p.power) });
  }

  // upgrades: a 2050 faction is matched to the Zero Hour side most of its counterparts are on
  const zhSide = (o: Obj): string => o.faction ?? 'civilian';
  const side = new Map<string, string>();
  for (const f of FACTIONS) {
    const votes = new Map<string, number>();
    for (const o of input.objects) if (factionOf(o) === f) for (const z of pairsOf.get(o.id) ?? []) { const s = zhById.get(z); if (s !== undefined) votes.set(zhSide(s), (votes.get(zhSide(s)) ?? 0) + 1); }
    const best = [...votes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (best !== undefined) side.set(f, best[0]);
  }
  const mine = upgradeEffects(input.objects, factionOf, (o, c) => c.type === 'upgrade.commandSet' && isStepSwap(o, c.config, input));
  const theirs = upgradeEffects(input.zhObjects, zhSide);
  const key = (s: Set<string>): string => [...s].sort().join('|');
  for (const [uid, m] of [...mine.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (m.effect.size === 0) continue;
    for (const f of FACTIONS) {
      if (!m.groups.has(f)) continue;
      const s = side.get(f);
      const hit = [...theirs.entries()].find(([, t]) => s !== undefined && t.groups.has(s) && key(t.effect) === key(m.effect));
      if (hit !== undefined) report.upgrades.push({ faction: f, id: uid, detail: `same effect as ${hit[0]}` });
    }
  }

  // targets
  const per = (ls: readonly Line[], f: string): number => ls.filter((l) => l.faction === f).length;
  for (const f of FACTIONS) {
    if (per(report.twins, f) > TARGETS.twinsPerFaction) report.failures.push(`${f}: ${per(report.twins, f)} mechanic twins (target ${TARGETS.twinsPerFaction})`);
    if (report.differingEdges[f] < TARGETS.minDifferingEdgesPerFaction) report.failures.push(`${f}: ${report.differingEdges[f]} tech edges its counterpart lacks (target at least ${TARGETS.minDifferingEdgesPerFaction})`);
    if (per(report.powers, f) > TARGETS.powersPerFaction) report.failures.push(`${f}: ${per(report.powers, f)} powers on the Zero Hour list (target ${TARGETS.powersPerFaction})`);
    if (per(report.upgrades, f) > TARGETS.upgradeMatchesPerFaction) report.failures.push(`${f}: ${per(report.upgrades, f)} upgrades match a Zero Hour upgrade (target at most ${TARGETS.upgradeMatchesPerFaction})`);
  }
  if (report.rankGates.length > TARGETS.rankGates) report.failures.push(`${report.rankGates.length} entries require a rank science (target ${TARGETS.rankGates})`);
  if (per(report.powers, 'unattributed') > 0) report.failures.push(`${per(report.powers, 'unattributed')} powers on the Zero Hour list belong to no faction`);
  return report;
}

/** The printed report: counts first, then ids. */
export function formatRosterMap(r: RosterReport): string {
  const out: string[] = [];
  const per = (ls: readonly Line[], f: string): number => ls.filter((l) => l.faction === f).length;
  out.push(`roster-map: ${r.failures.length === 0 ? 'ok' : `${r.failures.length} targets missed`}`);
  out.push(`twins: argent ${per(r.twins, 'argent')}, kiln ${per(r.twins, 'kiln')}, fray ${per(r.twins, 'fray')} (target 0); role matches (allowed): ${r.roleMatches.length}`);
  out.push(`rank-science gates: ${r.rankGates.length} (target 0)`);
  out.push(`tech edges: ${r.preservedEdges.length} preserved from the counterparts; edges the counterpart lacks: argent ${r.differingEdges.argent}, kiln ${r.differingEdges.kiln}, fray ${r.differingEdges.fray} (target at least 1 each)`);
  out.push(`powers on the Zero Hour list: ${r.powers.length} (argent ${per(r.powers, 'argent')}, kiln ${per(r.powers, 'kiln')}, fray ${per(r.powers, 'fray')}, nullDirective ${per(r.powers, 'nullDirective')}, other ${r.powers.length - FACTIONS.reduce((n, f) => n + per(r.powers, f), 0) - per(r.powers, 'nullDirective')}; target 0 for the first three)`);
  out.push(`upgrades matching a Zero Hour upgrade: argent ${per(r.upgrades, 'argent')}, kiln ${per(r.upgrades, 'kiln')}, fray ${per(r.upgrades, 'fray')} (target at most 3 each)`);
  for (const f of r.failures) out.push(`FAIL ${f}`);
  for (const l of r.twins) out.push(`twin      ${l.faction}: ${l.id} = ${l.detail}`);
  for (const l of r.rankGates) out.push(`rankgate  ${l.faction}: ${l.id} requires ${l.detail}`);
  for (const l of r.powers) out.push(`power     ${l.faction}: ${l.id} (${l.detail})`);
  for (const l of r.upgrades) out.push(`upgrade   ${l.faction}: ${l.id} ${l.detail}`);
  for (const l of r.preservedEdges) out.push(`edge      ${l.faction}: ${l.id} ${l.detail}`);
  for (const l of r.roleMatches) out.push(`role      ${l.faction}: ${l.id} = ${l.detail}`);
  return `${out.join('\n')}\n`;
}

/** The frozen T0 pairs: 2050 id to Zero Hour id, as `counterparts()` had them when FI-0 landed. */
export function readBaseline(repo = REPO): Record<string, string> {
  return (JSON.parse(readFileSync(join(repo, BASELINE), 'utf8')) as { pairs: Record<string, string> }).pairs;
}

/** Extra frozen pairs, for an entry whose sizing counterpart is a variant without the mechanic the original has. */
export function readMechanicPairs(repo = REPO): Record<string, string> {
  return (JSON.parse(readFileSync(join(repo, BASELINE), 'utf8')) as { mechanicPairs?: Record<string, string> }).mechanicPairs ?? {};
}

const entries = <T>(file: string): T[] => (JSON.parse(readFileSync(file, 'utf8')) as { entries: T[] }).entries;

/** The committed 2050 rules, the baseline and today's counterparts, and a local Zero Hour rules import. Null when there is no import. */
export function repoRosterInput(zhDir: string, repo = REPO): RosterInput | null {
  const zhFile = join(zhDir, 'zh-rules/rules/objects.json');
  if (!existsSync(zhFile)) return null;
  const r = join(repo, 'content/packs/u2050-rules/rules');
  const pairs = new Map<string, Set<string>>();
  for (const src of [readBaseline(repo), readMechanicPairs(repo), counterparts(repo)]) for (const [a, z] of Object.entries(src)) pairs.set(a, (pairs.get(a) ?? new Set<string>()).add(z));
  return {
    objects: entries<Obj>(join(r, 'objects.json')),
    zhObjects: entries<Obj>(zhFile),
    pairs: [...pairs.entries()].flatMap(([a, zs]) => [...zs].map((z) => [a, z] as const)),
    sciences: entries(join(r, 'sciences.json')),
    powers: entries(join(r, 'specialPowers.json')),
    commands: entries(join(r, 'commands.json')),
    commandSets: entries(join(r, 'commandSets.json')),
    factions: entries(join(r, 'factions.json')),
  };
}
