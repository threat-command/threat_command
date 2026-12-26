// Composition (docs/plans/2050-ai-roster.md section 4, task R4): team slots filled by role, and the base defence chosen the same way.
//
// A team line of the plan names a unit; the doctrine reads it as a ROLE and a BUDGET (the units' cost times their count) and fills it with the template that scores best now. The
// roles are `core` (best value against the whole enemy mix), `counter` (best against the enemy's largest class), `anti-air` (while enemy aircraft are fielded), `detector` (one
// per wave while stealth is in play), `siege` (outranges the enemy's defences while they are worth a lot) and `support` (a healer or an aura carrier for a big wave) and `jammer` (an aura that works against the enemy, for a wave sent at a defended base).
//
// The score is computed from the rules: damage per tick against the enemy's mix by armour, times how long the unit lasts against what the enemy deals back, per credit squared
// (Lanchester: strength grows with both, cost is paid once per body), thinned a little for each one the AI already owns so a roster is not one unit. Mechanics the raw damage
// misses: a shot that changes no health does no damage; an innate stealth the unit keeps in a fight cannot be hit while the enemy fields no detector; and a unit that dies when
// it fires (a suicide blast that reaches its firer) does its damage once, not per tick. Only what the AI
// can build NOW is considered (the verdicts `findFactory` uses). It names no unit, faction or upgrade.
//
// Arithmetic: + - * / only, sorted candidates, ties broken by id: the same on every machine (docs/components/dmath.md).

import type { AiTeamDef, ArmorDef, TemplateDef } from '../../contracts';
import { isDozerTemplate, isHarvesterTemplate, isStructure, isUnitTemplate } from '../objects';
import type { AiPlayer } from '../player';
import type { Capability, WeaponCap } from './capability';
import { capabilityOf, isArmedUnit, weaponDps, weaponShot } from './capability';
import type { ThreatClass, ThreatPicture } from './threat';
import { AIR_THRESHOLD, DEFENCE_THRESHOLD, largestClass } from './threat';

export interface Line { template: string; min: number; max: number }
interface Candidate { readonly tpl: TemplateDef; readonly cap: Capability }

/** The share of a wave's budget the first pick of a role takes when a second pick exists (percent). */
const FIRST_PICK_PERCENT = 60;
/** Each unit of a template the AI already owns thins its score by this many percent. */
const OWNED_PENALTY_PERCENT = 20;
/** A pick may cost at most this many percent of the slot's budget (a slot is never filled with one unit far past what the plan spent). */
const MAX_COST_PERCENT = 150;
/** Share of a wave's budget moved to the counter pick and to the siege pick (percent). */
const COUNTER_PERCENT = 30;
const SIEGE_PERCENT = 25;
/** Bounds on the share of a wave's budget answering enemy aircraft (percent). */
const AA_MIN_PERCENT = 20;
const AA_MAX_PERCENT = 50;
/** A wave at least this big (credits) also takes one support unit. */
const SUPPORT_MIN_BUDGET = 3000;

// ---- candidates -----------------------------------------------------------------------------------------------------------------------------

/** The units the AI's factories can make now, apart from money and queue room: the verdict `findFactory` uses. Sorted by id. */
export function producibleUnits(ai: AiPlayer): Candidate[] {
  const content = ai.w.content;
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const f of ai.econ.factories()) {
    const setId = f.template.commandSet;
    const set = setId === null ? undefined : content.commandSets.get(setId);
    if (set === undefined) continue;
    for (const s of set.slots) {
      const cmd = content.commands.get(s.command);
      if (cmd === undefined || cmd.action !== 'unitBuild' || cmd.object === null || seen.has(cmd.object)) continue;
      const tpl = ai.tpl(cmd.object);
      if (tpl === undefined || !ai.w.queries.inRoster('object', tpl.id)) continue;
      if (!isUnitTemplate(tpl) || isDozerTemplate(tpl) || isHarvesterTemplate(tpl)) continue;
      if (!ai.econ.possibleToMake(f, tpl)) continue;
      const cap = capabilityOf(tpl, content);
      if (cap.cost <= 0) continue;
      seen.add(tpl.id);
      out.push({ tpl, cap });
    }
  }
  return out.sort((a, b) => (a.tpl.id < b.tpl.id ? -1 : a.tpl.id > b.tpl.id ? 1 : 0));
}

// ---- the score ------------------------------------------------------------------------------------------------------------------------------

/**
 * What `weapons` do to the enemy's mix (value-weighted over the groups of `only`, all classes when absent): `per` is one weapon's damage to a group of an armour and class, `raw`
 * its damage with no enemy seen (used only then, against the air or the ground as `only` says).
 */
function mixed(ai: AiPlayer, weapons: readonly WeaponCap[], pic: ThreatPicture, only: readonly ThreatClass[] | null,
  per: (w: WeaponCap, armor: ArmorDef | undefined, cls: ThreatClass) => number, raw: (w: WeaponCap) => number): number {
  const armors = ai.w.content.armors;
  let weight = 0;
  let sum = 0;
  for (const g of pic.groups) {
    if (only !== null && !only.includes(g.cls)) continue;
    const armor = g.armor === null ? undefined : armors?.get(g.armor);
    let dmg = 0;
    for (const w of weapons) dmg += per(w, armor, g.cls);
    sum += g.value * dmg;
    weight += g.value;
  }
  if (weight > 0) return sum / weight;
  let total = 0;
  const air = only !== null && only.length === 1 && only[0] === 'air';
  for (const w of weapons) if (air ? w.hitsAir : w.hitsGround) total += raw(w);
  return total;
}

/** Damage per tick against the enemy's mix, for a unit that keeps firing. */
function offence(ai: AiPlayer, cap: Capability, pic: ThreatPicture, only: readonly ThreatClass[] | null): number {
  return mixed(ai, cap.weapons, pic, only, (w, armor, cls) => weaponDps(w, armor, cls), (w) => w.damage / w.shotTicks);
}

/** The damage a unit that dies when it fires does, once: its spending weapons' one shot each, against the enemy's mix as `offence` weighs it. */
function oneShot(ai: AiPlayer, cap: Capability, pic: ThreatPicture, only: readonly ThreatClass[] | null): number {
  return mixed(ai, cap.weapons.filter((w) => w.spends), pic, only, (w, armor, cls) => weaponShot(w, armor, cls), (w) => w.damage);
}

/** The least share of the incoming damage a durability counts (so a unit that takes none is 20 times its health, not infinitely durable). */
const MIN_THROUGH = 0.05;

/**
 * How long it lasts against what the enemy deals back: its health over the share of that damage its armour lets through. A unit whose innate stealth holds in a fight takes
 * nothing while the enemy fields no detector (the threat picture counts the detectors it perceives), so it is at the floor: the same rule for every stealth unit.
 */
function durability(ai: AiPlayer, cap: Capability, pic: ThreatPicture): number {
  const armor = cap.armor === null ? undefined : ai.w.content.armors?.get(cap.armor);
  let weight = 0;
  let through = 0;
  for (const i of pic.incoming) {
    weight += i.weight;
    through += i.weight * (armor?.multiplier[i.type] ?? 1);
  }
  const hidden = cap.fightStealth && pic.detectors === 0;
  const mult = hidden ? 0 : weight > 0 ? through / weight : 1;
  return cap.hp / (mult < MIN_THROUGH ? MIN_THROUGH : mult);
}

/**
 * The share of its one shot a unit that dies when it fires gets off: it must live the time the shot takes (its durability over that time, capped at 1). The shot of the
 * spending weapons is the slowest of them, so a unit that is shot down before it fires does nothing.
 */
function firedShare(ai: AiPlayer, cap: Capability, pic: ThreatPicture): number {
  let fire = 1;
  for (const w of cap.weapons) if (w.spends && w.shotTicks > fire) fire = w.shotTicks;
  const dur = durability(ai, cap, pic);
  return dur < fire ? dur / fire : 1;
}

/**
 * The strength of one credit's worth of the candidate against the (part of the) enemy mix. 0 when it cannot hurt it. A unit that keeps firing is its damage per tick times how
 * long it lasts; a unit that dies when it fires is its one shot, counted once, times the share of the shot it lives to fire.
 */
export function scoreOf(ai: AiPlayer, c: Candidate, pic: ThreatPicture, only: readonly ThreatClass[] | null): number {
  const owned = ai.tv.count.get(c.tpl.id) ?? 0;
  if (c.cap.spends) {
    const shot = oneShot(ai, c.cap, pic, only);
    if (shot <= 0) return 0;
    return (shot * firedShare(ai, c.cap, pic)) / (c.cap.cost * c.cap.cost) / (1 + (owned * OWNED_PENALTY_PERCENT) / 100);
  }
  const o = offence(ai, c.cap, pic, only);
  if (o <= 0) return 0;
  return (o * durability(ai, c.cap, pic)) / (c.cap.cost * c.cap.cost) / (1 + (owned * OWNED_PENALTY_PERCENT) / 100);
}

/** Best first by score, ties by id (the candidates come sorted by id and the sort is stable). */
function ranked(ai: AiPlayer, cands: readonly Candidate[], pic: ThreatPicture, only: readonly ThreatClass[] | null, filter: (c: Candidate) => boolean, budget: number): Candidate[] {
  const scored: { c: Candidate; s: number }[] = [];
  for (const c of cands) {
    if (!filter(c) || c.cap.cost * 100 > budget * MAX_COST_PERCENT) continue;
    const s = scoreOf(ai, c, pic, only);
    if (s > 0) scored.push({ c, s });
  }
  return scored.sort((a, b) => b.s - a.s).map((x) => x.c);
}

// ---- one team --------------------------------------------------------------------------------------------------------------------------------

/** What the composition reads each pass, taken once for all teams. */
export interface PassInput {
  readonly pic: ThreatPicture;
  readonly stealth: boolean;
  readonly cands: readonly Candidate[];
}

function add(out: Line[], template: string, count: number, min: number): void {
  const have = out.find((l) => l.template === template);
  if (have !== undefined) { have.max += count; have.min += min; return; }
  out.push({ template, min, max: count });
}

/** How many of `c` a budget buys: at least one when the budget is within reach of its cost. */
function countFor(c: Candidate, budget: number): number {
  const n = Math.floor(budget / c.cap.cost);
  if (n >= 1) return n;
  return budget * MAX_COST_PERCENT >= c.cap.cost * 100 ? 1 : 0;
}

/**
 * The lines a team is built with now, or null to leave the plan's lines as they are (nothing armed and plain to fill, or no candidate can fill it). The plan's unarmed, unique and
 * ability lines stay as written; the armed, plain ones become a budget and are re-filled by role.
 */
export function composeTeam(ai: AiPlayer, def: AiTeamDef, roster: AiTeamDef['units'], input: PassInput): Line[] | null {
  const { pic, cands } = input;
  const free: { line: Line; cap: Capability }[] = [];
  const kept: Line[] = [];
  for (const u of roster) {
    const tpl = ai.tpl(u.template);
    if (tpl === undefined) return null;
    const cap = capabilityOf(tpl, ai.w.content);
    if (isArmedUnit(tpl, cap) && !cap.pinned) free.push({ line: u, cap });
    else kept.push({ template: u.template, min: u.min, max: u.max });
  }
  if (free.length === 0) return null;

  let core = 0;
  let air = 0;
  let minCost = 0;
  for (const f of free) {
    const b = f.line.max * f.cap.cost;
    if (f.cap.hitsAir && !f.cap.hitsGround) air += b;
    else core += b;
    minCost += f.line.min * f.cap.cost;
  }
  const total = core + air;
  const minShare = total > 0 ? minCost / total : 0;
  const wave = def.genericHooks.length > 0;
  const lines: Line[] = [];
  const give = (pick: Candidate, budget: number, minOverride?: number): void => {
    const n = countFor(pick, budget);
    if (n < 1) return;
    add(lines, pick.tpl.id, n, Math.min(n, minOverride ?? Math.floor(n * minShare)));
  };

  // anti-air: the plan's pure anti-air slots only when enemy aircraft are fielded; a wave also gives up a share of its budget to it
  let aaBudget = 0;
  if (pic.air >= AIR_THRESHOLD) {
    const frac = pic.total > 0 ? (pic.air * 100) / pic.total : AA_MIN_PERCENT;
    const share = frac < AA_MIN_PERCENT ? AA_MIN_PERCENT : frac > AA_MAX_PERCENT ? AA_MAX_PERCENT : frac;
    const want = wave ? Math.max(air, ((core + air) * share) / 100) : air;
    const picks = ranked(ai, cands, pic, ['air'], (c) => c.cap.hitsAir, want);
    const pick = picks[0];
    if (pick !== undefined && want > 0) {
      aaBudget = want;
      core += air - want; // the whole team's budget is unchanged: what AA takes, the core gives up
      give(pick, want, Math.max(1, Math.floor(countFor(pick, want) * minShare)));
    }
  }
  if (aaBudget === 0) core += air; // no enemy aircraft: the plan's anti-air slot is filled like any other
  if (core < 0) core = 0;

  // siege: only against defences worth the trouble, and only units that outrange them
  let rest = core;
  if (wave && pic.defence >= DEFENCE_THRESHOLD && rest > 0) {
    const budget = (rest * SIEGE_PERCENT) / 100;
    const pick = ranked(ai, cands, pic, ['defence'], (c) => c.cap.groundRange > pic.defenceRange, budget)[0];
    if (pick !== undefined) { give(pick, budget); rest -= budget; }
  }
  // counter: the enemy's largest ground class
  const cls = largestClass(pic);
  const corePicks = ranked(ai, cands, pic, null, () => true, rest);
  const corePick = corePicks[0];
  if (cls !== null && cls !== 'air' && rest > 0) {
    const budget = (rest * COUNTER_PERCENT) / 100;
    const pick = ranked(ai, cands, pic, [cls], () => true, budget).find((c) => c !== corePick);
    if (pick !== undefined) { give(pick, budget); rest -= budget; }
  }
  // core: the best value against the whole mix, split with the runner-up so a roster is not one unit
  if (rest > 0 && corePick !== undefined) {
    const second = corePicks.find((c) => c !== corePick && c.cap.cost * 100 <= rest * MAX_COST_PERCENT);
    if (second !== undefined && countFor(corePick, rest) >= 2) {
      const firstBudget = (rest * FIRST_PICK_PERCENT) / 100;
      give(corePick, firstBudget, Math.max(1, Math.floor(countFor(corePick, firstBudget) * minShare)));
      give(second, rest - firstBudget);
    } else {
      give(corePick, rest, Math.max(1, Math.floor(countFor(corePick, rest) * minShare)));
    }
  }
  if (lines.length === 0) return null; // nothing can fill the slot: the plan's lines stand

  // a detector rides with each wave while stealth is in play; a big wave takes a support unit
  if (wave && input.stealth) {
    const pick = cands.filter((c) => c.cap.detector && !c.cap.structure && c.cap.cost * 100 <= total * MAX_COST_PERCENT).sort((a, b) => a.cap.cost - b.cap.cost)[0];
    if (pick !== undefined) add(lines, pick.tpl.id, 1, 1);
  }
  if (wave && total >= SUPPORT_MIN_BUDGET) {
    const pick = cands.filter((c) => c.cap.support && !c.cap.detector && !c.cap.structure && c.cap.cost * 100 <= total * MAX_COST_PERCENT).sort((a, b) => a.cap.cost - b.cap.cost)[0];
    if (pick !== undefined) add(lines, pick.tpl.id, 1, 0);
  }
  // a wave sent at a defended base takes a jammer: the defences within its reach shoot shorter
  if (wave && pic.defence >= DEFENCE_THRESHOLD) {
    const pick = cands.filter((c) => c.cap.jammer && !c.cap.structure && c.cap.cost * 100 <= total * MAX_COST_PERCENT).sort((a, b) => a.cap.cost - b.cap.cost)[0];
    if (pick !== undefined) add(lines, pick.tpl.id, 1, 0);
  }
  for (const k of kept) add(lines, k.template, k.max, k.min);
  return lines;
}

// ---- the base defence -----------------------------------------------------------------------------------------------------------------------

/** The structures an own dozer can raise now, apart from money: the verdict the base planner uses. Sorted by id. */
function buildableStructures(ai: AiPlayer): Candidate[] {
  const content = ai.w.content;
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const d of ai.tv.mine) {
    if (!isDozerTemplate(d.template) || d.slots.dozer === undefined) continue;
    const setId = d.template.commandSet;
    const set = setId === null ? undefined : content.commandSets.get(setId);
    if (set === undefined) continue;
    for (const s of set.slots) {
      const cmd = content.commands.get(s.command);
      if (cmd === undefined || cmd.action !== 'dozerConstruct' || cmd.object === null || seen.has(cmd.object)) continue;
      const tpl = ai.tpl(cmd.object);
      if (tpl === undefined || !tpl.kinds.includes('structure') || !ai.w.queries.inRoster('object', tpl.id)) continue;
      const why = ai.w.queries.canStartBuild(d, tpl);
      if (why !== null && why !== 'cannotAfford') continue;
      const cap = capabilityOf(tpl, content);
      if (cap.cost <= 0) continue;
      seen.add(tpl.id);
      out.push({ tpl, cap });
    }
  }
  return out.sort((a, b) => (a.tpl.id < b.tpl.id ? -1 : a.tpl.id > b.tpl.id ? 1 : 0));
}

/**
 * The defence structure to raise next, or `fallback` (the plan's) when nothing fits. Anti-air while the enemy fields aircraft (one for every two ground ones the AI owns), a static
 * detector while stealth is in play and the AI has none, otherwise the best against the enemy's ground mix.
 */
export function chooseDefence(ai: AiPlayer, pic: ThreatPicture, stealth: boolean, fallback: string | null): string | null {
  const cands = buildableStructures(ai);
  if (cands.length === 0) return fallback;
  const ownedWhere = (f: (c: Capability) => boolean): number => {
    let n = 0;
    for (const o of ai.tv.mine) if (isStructure(o) && f(capabilityOf(o.template, ai.w.content))) n++;
    return n;
  };
  const big = Number.POSITIVE_INFINITY;
  if (stealth && ownedWhere((c) => c.detector) === 0) {
    const d = cands.filter((c) => c.cap.detector).sort((a, b) => a.cap.cost - b.cap.cost)[0];
    if (d !== undefined) return d.tpl.id;
  }
  if (pic.air >= AIR_THRESHOLD) {
    const aaOwned = ownedWhere((c) => c.weapons.length > 0 && c.hitsAir);
    const groundOwned = ownedWhere((c) => c.weapons.length > 0 && c.hitsGround && !c.hitsAir);
    if (aaOwned * 2 <= groundOwned) {
      const a = ranked(ai, cands, pic, ['air'], (c) => c.cap.hitsAir, big)[0];
      if (a !== undefined) return a.tpl.id;
    }
  }
  const g = ranked(ai, cands, pic, ['infantry', 'vehicle', 'defence'], (c) => c.cap.hitsGround, big)[0];
  return g !== undefined ? g.tpl.id : fallback;
}
