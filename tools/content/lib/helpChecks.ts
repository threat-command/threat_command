// Three checks on what the Field Manual promises, run against the built rules (they run in `npm run content -- build` and in the content tests):
//   button   a manual line promises an action (a build, an upgrade, a power, an `Action: ...` ability) and no command button of the rules delivers it
//   counter  a "Strong against" or "Counter" names a target the unit cannot hurt (its weapons cannot reach it, or its armour is immune to their damage)
//   twice    an upgrade that charges twice (bought by two buttons of one faction), or two upgrades that give a unit the same bonus, so the second buys nothing
// A fault solar.io has not ruled on yet (build the missing thing, or cut the line) is listed with its reason in `tools/content/help-known-faults.json`. Settling one
// means deleting its line; a line that no longer matches a fault is itself a problem, so the file cannot go stale.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DocUnit, FactionDoc } from './factionDocs';
import { pascal } from './factionDocs';
import type { RulesFacts } from './rulesFacts';

export type CheckName = 'button' | 'counter' | 'twice';
export interface Fault { readonly check: CheckName; readonly key: string; readonly message: string }
/** A line of the build report's `notEncoded.abilities`: a design ability line no rule delivers. */
export interface NotEncoded { readonly id: string; readonly ability: string; readonly reason: string }
export interface KnownFault { readonly check: CheckName; readonly key: string; readonly reason: string }

/** A promise of the manual that solar.io chose to build (not cut): the design line stays as written until its faction pass delivers it. `unit` is an entry slug, or `identity` for the faction's own text. */
export interface OwedPromise { readonly faction: string; readonly unit: string; readonly text: string; readonly reason: string }

/** A design entry the Field Manual leaves out because the game cannot give it to the player (cut by solar.io, still in the rules and the design document until the cut lands). */
export interface LeftOut { readonly faction: string; readonly unit: string; readonly reason: string }

export const KNOWN_FAULTS_FILE = 'tools/content/help-known-faults.json';

const unitId = (name: string): string => `u2050.${pascal(name)}`;
const upgradeId = (name: string): string => `u2050.Upgrade_${pascal(name)}`;
const powerId = (name: string): string => `u2050.Power_${pascal(name)}`;

/** `Decontaminate: clears toxin ...`: a short name, a colon, then a verb in the third person. The line promises an action; a passive line (`Immune to toxins`) has no colon. */
const ACTION_LINE = /^([A-Z][A-Za-z'-]*(?: [A-Za-z'-]+){0,2}): ([a-z]+s)\b/;

/** The first check: what the manual says can be built, bought or done has a button. */
export function buttonFaults(docs: readonly FactionDoc[], facts: RulesFacts, notEncoded: readonly NotEncoded[]): Fault[] {
  const out: Fault[] = [];
  for (const doc of docs) {
    const slug = doc.faction.slug;
    const upgradeNames = doc.upgrades.map((u) => u[0]);
    const known = (chunk: string): boolean => upgradeNames.some((n) => n === chunk || n.endsWith(` ${chunk}`));
    for (const e of [...doc.units, ...doc.structures]) {
      const id = unitId(e.name);
      if (!facts.has(id)) continue; // a name the rules lack is reported by the page build
      // a unit with no "built at" in its design entry comes from somewhere else (the Caravan from a packed Hideout, the Ghost from its power); a building is always built
      const promisesBuild = (e.at ?? '') !== '' || doc.structures.includes(e as never);
      if (promisesBuild && facts.builtAt(id).length === 0) out.push({ check: 'button', key: `${slug}/${e.slug}:build`, message: `${slug}: "${e.name}" is listed in the manual but no command button builds it` });
      for (const line of notEncoded.filter((n) => n.id === id)) {
        const m = ACTION_LINE.exec(line.ability);
        if (m !== null) out.push({ check: 'button', key: `${slug}/${e.slug}:${m[1]}`, message: `${slug}: "${e.name}" promises "${m[1]}" and no command button does it (${line.reason.split(':')[0]})` });
        const ups = /^(.+) upgrades?$/.exec(line.ability);
        if (ups !== null) for (const chunk of ups[1]!.split(/,\s*| and /).map((s) => s.trim()).filter((s) => s !== '')) {
          if (!known(chunk)) out.push({ check: 'button', key: `${slug}/${e.slug}:upgrade ${chunk}`, message: `${slug}: "${e.name}" promises the upgrade "${chunk}" and no button buys it` });
        }
      }
      for (const a of e.abilities) {
        const m = /^(.+?) \(upgrade\):/.exec(a);
        if (m !== null && !upgradeNames.includes(m[1]!)) out.push({ check: 'button', key: `${slug}/${e.slug}:upgrade ${m[1]}`, message: `${slug}: "${e.name}" names the upgrade "${m[1]}", which the faction's upgrade list does not have` });
      }
    }
    for (const [name] of doc.upgrades) {
      const u = facts.upgrade(upgradeId(name));
      if (u === undefined) out.push({ check: 'button', key: `${slug}/upgrade:${name}`, message: `${slug}: the upgrade "${name}" is in the manual and not in the rules` });
      else if (u.sellers.length === 0 && !u.kit) out.push({ check: 'button', key: `${slug}/upgrade:${name}`, message: `${slug}: the upgrade "${name}" is in the manual and no button buys it` });
    }
    for (const [name] of doc.powers) {
      const p = facts.power(powerId(name));
      if (p === undefined) out.push({ check: 'button', key: `${slug}/power:${name}`, message: `${slug}: the power "${name}" is in the manual and not in the rules` });
      else if (!p.hasButton) out.push({ check: 'button', key: `${slug}/power:${name}`, message: `${slug}: the power "${name}" is in the manual and no button fires it` });
    }
  }
  return out;
}

/** The target classes a matchup line may name, with the test each applies to a rules object. */
const CLASSES: readonly { re: RegExp; label: string; is: (kinds: readonly string[]) => boolean }[] = [
  { re: /\binfantry\b|\bsoldiers?\b|\bsnipers?\b/i, label: 'infantry', is: (k) => k.includes('infantry') },
  { re: /\bvehicles?\b|\btanks?\b|\barmou?r\b/i, label: 'vehicles', is: (k) => k.includes('vehicle') && !k.includes('aircraft') && !k.includes('structure') },
  { re: /\baircraft\b|\bhelicopters?\b|\bgunships?\b/i, label: 'aircraft', is: (k) => k.includes('aircraft') },
  { re: /\bstructures?\b|\bbuildings?\b|\bdefences?\b/i, label: 'structures', is: (k) => k.includes('structure') },
];

/** What a weapon's `targets` list may name for a target: aircraft are `airborneVehicle`; anything else is `ground`, and a structure or a vehicle is also its own class. */
function targetClasses(kinds: readonly string[]): string[] {
  if (kinds.includes('aircraft')) return ['airborneVehicle'];
  return ['ground', ...(kinds.includes('structure') ? ['structure'] : []), ...(kinds.includes('vehicle') ? ['vehicle'] : []), ...(kinds.includes('machine') ? ['machine'] : [])];
}

/** The weapons of an object, from all its weapon sets. */
function weaponsOf(facts: RulesFacts, objectId: string): Record<string, any>[] { // eslint-disable-line @typescript-eslint/no-explicit-any
  const sets = (facts.objects.get(objectId)?.['weaponSets'] ?? []) as { weapons: { ref: string }[] }[];
  return sets.flatMap((s) => s.weapons.map((w) => facts.weapons.get(w.ref))).filter((w): w is Record<string, any> => w !== undefined); // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Can any weapon of `attacker` hurt `target`: one it can aim at (ground, air, structure or vehicle) whose damage type the target's armour does not shrug off? A missing armour row is full damage. */
export function canHurt(facts: RulesFacts, attackerId: string, targetId: string): boolean {
  const target = facts.objects.get(targetId);
  if (target === undefined) return false;
  const classes = targetClasses(target['kinds'] as string[]);
  const armor = facts.armors.get(String(target['armorSets']?.[0]?.armor ?? ''));
  for (const w of weaponsOf(facts, attackerId)) {
    if (!((w['targets'] ?? []) as string[]).some((t) => classes.includes(t))) continue;
    const damage = Number(w['damage']?.['primary'] ?? 0) + Number(w['damage']?.['secondary'] ?? 0);
    const percent = armor?.['damagePercent']?.[String(w['damage']?.['type'])] ?? 100;
    if (damage > 0 && percent > 0) return true;
  }
  return false;
}

/** A unit with no weapon at all (a hacker, a transport, a drone controller) is strong or a counter by something other than damage, which no rule here can test. */
const armed = (facts: RulesFacts, id: string): boolean => weaponsOf(facts, id).length > 0;

/** The second check: every "Strong against" target is something the unit can hurt, and every "Counter" is something that can hurt the unit. */
export function counterFaults(docs: readonly FactionDoc[], facts: RulesFacts): Fault[] {
  const out: Fault[] = [];
  const roster: { name: string; id: string }[] = docs.flatMap((d) => [...d.units, ...d.structures].map((e) => ({ name: e.name, id: unitId(e.name) }))).filter((r) => facts.has(r.id));
  roster.sort((a, b) => b.name.length - a.name.length);
  const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** The roster units and the classes a matchup text names, each once. */
  const named = (text: string): { ids: string[]; classes: typeof CLASSES[number][] } => {
    let rest = text;
    const ids: string[] = [];
    for (const r of roster) {
      const re = new RegExp(`\\b${escape(r.name)}(?:s|es)?\\b`, 'g');
      if (re.test(rest)) { ids.push(r.id); rest = rest.replace(re, ' '); }
    }
    return { ids, classes: CLASSES.filter((c) => c.re.test(rest)) };
  };
  const everyone = [...facts.objects.values()].filter((o) => (o['buildable'] === 'yes' || o['category'] === 'structure') && o['faction'] !== undefined).map((o) => String(o['id']));
  const ofClass = (c: typeof CLASSES[number]): string[] => everyone.filter((i) => c.is(facts.objects.get(i)!['kinds'] as string[]));
  for (const doc of docs) {
    for (const e of doc.units) {
      const id = unitId(e.name);
      if (!facts.has(id)) continue;
      const lines: { head: string; text: string | undefined; strong: boolean }[] = [{ head: 'Strong against', text: e.strong, strong: true }, { head: 'Counter', text: e.counter, strong: false }];
      for (const l of lines) {
        if (l.text === undefined) continue;
        const { ids, classes } = named(l.text);
        for (const other of ids) {
          if (other === id || !armed(facts, l.strong ? id : other)) continue;
          const ok = l.strong ? canHurt(facts, id, other) : canHurt(facts, other, id);
          if (!ok) out.push({ check: 'counter', key: `${doc.faction.slug}/${e.slug}:${l.head}:${facts.label(other)}`, message: `${doc.faction.slug}: ${e.name} "${l.head}: ${facts.label(other)}", but ${l.strong ? e.name : facts.label(other)} cannot hurt ${l.strong ? facts.label(other) : e.name} (no weapon that can aim at it does damage its armour takes)` });
        }
        for (const c of classes) {
          if (l.strong && !armed(facts, id)) continue;
          const group = ofClass(c).filter((o) => o !== id && (l.strong || armed(facts, o)));
          const ok = l.strong ? group.some((o) => canHurt(facts, id, o)) : group.some((o) => canHurt(facts, o, id));
          if (!ok) out.push({ check: 'counter', key: `${doc.faction.slug}/${e.slug}:${l.head}:${c.label}`, message: `${doc.faction.slug}: ${e.name} "${l.head}" names ${c.label}, and ${l.strong ? 'it cannot hurt any of them' : `no ${c.label} can hurt it`}` });
        }
      }
    }
  }
  return out;
}

/** The weapon-bonus flag is one switch per unit: a second upgrade that turns it on buys nothing. */
const ONE_SWITCH_COMPONENTS = ['upgrade.weaponBonus', 'upgrade.weaponSet', 'upgrade.armorSet'] as const;

/** The third check: nothing is bought twice, and no two upgrades of a unit give the same bonus. */
export function twiceFaults(docs: readonly FactionDoc[], facts: RulesFacts): Fault[] {
  const out: Fault[] = [];
  // an upgrade a faction buys at two buttons is paid for twice (one button per building type is the rule; a shared upgrade like Base Stealth has one button in each faction's headquarters)
  const factionIds = new Set(docs.map((d) => `u2050.Faction${pascal(d.faction.name)}`));
  for (const up of facts.upgrades.keys()) {
    const byFaction = new Map<string, Set<string>>();
    for (const s of facts.sellersOf(up)) {
      const f = facts.factionOf(s.object);
      if (!factionIds.has(f)) continue;
      const set = byFaction.get(f) ?? new Set<string>();
      set.add(`${s.command} at ${facts.label(s.object)}`);
      byFaction.set(f, set);
    }
    for (const [f, buttons] of byFaction) {
      if (buttons.size > 1) out.push({ check: 'twice', key: `${f.replace('u2050.Faction', '')}:${facts.label(up)}:sold twice`, message: `${facts.label(up)} is bought at ${[...buttons].join(' and ')}: it is paid for twice` });
    }
  }
  for (const o of facts.objects.values()) {
    for (const type of ONE_SWITCH_COMPONENTS) {
      // a weapon bonus that names its own condition (a 2050 trait card: `condition`, packages/sim/src/upgrades/index.ts) is its own switch and stacks with the others; the ones that name none share the one `playerUpgrade` switch
      const bySwitch = new Map<string, Map<string, string>>();
      for (const c of (o['components'] ?? []) as Record<string, any>[]) { // eslint-disable-line @typescript-eslint/no-explicit-any
        if (c['type'] !== type) continue;
        const key = ((c['config']?.['triggeredBy'] ?? []) as string[]).join('+');
        const sw = typeof c['config']?.['condition'] === 'string' ? (c['config']['condition'] as string) : '';
        const triggers = bySwitch.get(sw) ?? new Map<string, string>();
        if (key !== '' && !triggers.has(key)) triggers.set(key, key);
        bySwitch.set(sw, triggers);
      }
      for (const triggers of bySwitch.values()) {
        if (!(triggers.size > 1 && type === 'upgrade.weaponBonus')) continue;
        const names = [...triggers.keys()].map((t) => t.split('+').map((u) => facts.label(u)).join(' + '));
        out.push({ check: 'twice', key: `${String(o['label'])}:${names.join(' / ')}:same bonus`, message: `${String(o['label'])}: ${names.join(' and ')} both switch on the same weapon bonus, so buying the second changes nothing` });
      }
    }
  }
  return out;
}

export function readKnownFaults(repo: string): KnownFault[] {
  const raw = JSON.parse(readFileSync(join(repo, KNOWN_FAULTS_FILE), 'utf8')) as { entries: KnownFault[] };
  return raw.entries;
}

/** The promises still owed (see `OwedPromise`). Each must still be written in its design entry (the line is cut or reworded once the faction pass delivers it, and the entry goes with it) and carry a reason. */
export function readOwed(repo: string): OwedPromise[] {
  const raw = JSON.parse(readFileSync(join(repo, KNOWN_FAULTS_FILE), 'utf8')) as { owed?: OwedPromise[] };
  return raw.owed ?? [];
}

export function readLeftOut(repo: string): LeftOut[] {
  const raw = JSON.parse(readFileSync(join(repo, KNOWN_FAULTS_FILE), 'utf8')) as { leftOut?: LeftOut[] };
  return raw.leftOut ?? [];
}

/** The documents the manual and the checks read: without the entries the manual leaves out. */
export function leaveOut(docs: readonly FactionDoc[], leftOut: readonly LeftOut[]): FactionDoc[] {
  const gone = (d: FactionDoc, e: { slug: string }): boolean => leftOut.some((l) => l.faction === d.faction.slug && l.unit === e.slug);
  return docs.map((d) => ({ ...d, units: d.units.filter((e) => !gone(d, e)), structures: d.structures.filter((e) => !gone(d, e)), support: d.support.filter((e) => !gone(d, e)) }));
}

/** Problems with the left-out list: an entry the design document does not have (delete the line), a duplicate, or no reason. */
export function leftOutProblems(docs: readonly FactionDoc[], leftOut: readonly LeftOut[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const l of leftOut) {
    const id = `${l.faction}/${l.unit}`;
    if (typeof l.reason !== 'string' || l.reason.trim() === '') problems.push(`${KNOWN_FAULTS_FILE}: left out "${id}" has no reason`);
    if (seen.has(id)) problems.push(`${KNOWN_FAULTS_FILE}: left out "${id}" is listed twice`);
    seen.add(id);
    const doc = docs.find((d) => d.faction.slug === l.faction);
    if (doc === undefined || ![...doc.units, ...doc.structures, ...doc.support].some((e) => e.slug === l.unit)) problems.push(`${KNOWN_FAULTS_FILE}: left out "${id}" is no longer in the design document: delete the line`);
  }
  return problems;
}

const linesOf = (doc: FactionDoc, unit: string): string[] | null => {
  if (unit === 'identity') return [doc.faction.identity, ...(doc.faction.systems ?? []), ...Object.values(doc.faction.modes ?? {})];
  const e = [...doc.units, ...doc.structures, ...doc.support].find((x) => x.slug === unit) as (Partial<DocUnit> & { slug: string; role: string; abilities?: string[] }) | undefined;
  if (e === undefined) return null;
  return [e.role, e.concept ?? '', e.strong ?? '', e.weak ?? '', e.counter ?? '', ...(e.abilities ?? [])];
};

/** Problems with the owed-promise list: a line that names no entry, a text no longer written in it (delete the line), a duplicate, or no reason. */
export function owedProblems(docs: readonly FactionDoc[], owed: readonly OwedPromise[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const o of owed) {
    const id = `${o.faction}/${o.unit}:${o.text}`;
    if (typeof o.reason !== 'string' || o.reason.trim() === '') problems.push(`${KNOWN_FAULTS_FILE}: owed "${id}" has no reason`);
    if (seen.has(id)) problems.push(`${KNOWN_FAULTS_FILE}: owed "${id}" is listed twice`);
    seen.add(id);
    const doc = docs.find((d) => d.faction.slug === o.faction);
    const lines = doc === undefined ? null : linesOf(doc, o.unit);
    if (lines === null) problems.push(`${KNOWN_FAULTS_FILE}: owed "${id}" names no entry of the design document`);
    else if (!lines.some((l) => l.includes(o.text))) problems.push(`${KNOWN_FAULTS_FILE}: owed "${id}" is no longer written in the design document: delete the line`);
  }
  return problems;
}

/** Splits found faults from the allow-list: the faults nobody has ruled on are problems, and so is a listed fault that is no longer found (or has no reason, or is listed twice). */
export function judge(found: readonly Fault[], known: readonly KnownFault[]): string[] {
  const problems: string[] = [];
  const have = new Set(found.map((f) => `${f.check}:${f.key}`));
  const listed = new Set<string>();
  for (const k of known) {
    const id = `${k.check}:${k.key}`;
    if (typeof k.reason !== 'string' || k.reason.trim() === '') problems.push(`${KNOWN_FAULTS_FILE}: "${id}" has no reason`);
    if (listed.has(id)) problems.push(`${KNOWN_FAULTS_FILE}: "${id}" is listed twice`);
    listed.add(id);
    if (!have.has(id)) problems.push(`${KNOWN_FAULTS_FILE}: "${id}" is listed but no longer a fault: delete the line`);
  }
  for (const f of found) if (!listed.has(`${f.check}:${f.key}`)) problems.push(`help ${f.check} check: ${f.message} [key ${f.check}:${f.key}]`);
  return problems;
}

/** All three checks over the design documents and the built rules, as faults. */
export function allFaults(docs: readonly FactionDoc[], facts: RulesFacts, notEncoded: readonly NotEncoded[]): Fault[] {
  return [...buttonFaults(docs, facts, notEncoded), ...counterFaults(docs, facts), ...twiceFaults(docs, facts)];
}
