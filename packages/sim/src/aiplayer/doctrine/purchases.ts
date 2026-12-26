// Upgrades and sciences from data (docs/plans/2050-ai-roster.md section 6, task R6; feature `purchases`). The hand-written `upgrades` and `sciences` lists of a build order are not read
// while this feature is on (the `buildUpgrade` / `buildObjectUpgrade` script actions they compile to, and the skill-set walk of `Economy.doUpgrades`, do nothing, see actions/index.ts
// and economy.ts).
//
// Upgrades. An upgrade is worth the build cost of the AI's own objects it changes: for a player upgrade the objects holding a component it triggers (what `rulesView` reads from the
// templates), for an object upgrade the structures that can take it. An upgrade that something else needs (a unit's prerequisite, a power's button) is also worth that unit or power.
// It is bought only when that worth is at least its cost. Of upgrades that exclude each other (the roof add-ons), the one that answers the enemy best wins: its worth is weighted by the
// share of the enemy's value that what it adds can hit. With the `ledger` feature on, the best upgrade the AI cannot afford yet is saved for (a `saving` claim). One purchase per pass.
// An upgrade that costs nothing is a state or a grant (a promotion, a mode switch), not a purchase, and is left alone.
//
// Sciences. A science is worth what it opens up: each power by how it is used (`POWER_WORTH`), each unit `UNIT_WORTH_FACTOR` times its build cost, each upgrade a flat sum. The AI ranks
// every science it has not bought by that worth per purchase point of the whole chain (the science and the prerequisites it still lacks) and buys the next step of the best chain it can
// pay for, then the next, until the points are spent or nothing is left to buy. A prerequisite bought earlier in the pass counts for the ones after it. A promotion card (2050) excludes its
// rival: once one is bought, the other is skipped, so the AI takes exactly one card per level. Two cards of one level worth the same go to the lower id.
//
// No state of its own, no random draw, lists in code-point order, integer arithmetic.

import type { ObjectView, UpgradeDef } from '../../contracts';
import type { AiPlayer } from '../player';
import { isV4Ruleset } from '../objects';
import { objectsOfPlayer } from '../world';
import type { Ledger } from './ledger';
import { powerUseOf } from './powers';
import { rulesViewOf } from './rulesView';
import type { RulesView } from './rulesView';

/** Upgrades are looked at on every this many doctrine passes (a research order is not urgent, the scan is not free). */
export const UPGRADE_EVERY = 4;
/** What a power is worth to a science that unlocks it, by use; a power the doctrine has no rule for (an ability of R5) is worth the last. */
export const POWER_WORTH = { damage: 4000, summon: 3000, infantry: 3000, own: 2000, heat: 2000, mines: 1500, plan: 1500, passive: 1500, scrapRain: 1500, recon: 600, decoy: 600, other: 500 } as const;
/** A science that unlocks a unit is worth this many times the unit's build cost (a few of them over a game); the role demand of R4 refines it. */
export const UNIT_WORTH_FACTOR = 4;
/** A science that unlocks an upgrade, and one that unlocks another kind of command. */
export const UPGRADE_UNLOCK_WORTH = 500;
export const COMMAND_UNLOCK_WORTH = 100;
const SAVING = 'upgrade:';

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ---- upgrades -------------------------------------------------------------------------------------------------------------------------------

interface Candidate { readonly id: string; readonly def: UpgradeDef; readonly worth: number }

/**
 * The upgrades worth buying, best first. Of upgrades that exclude each other only the best answer to the threat stays: an exclusive candidate's worth is weighted by `fitOf` (percent, 100
 * neutral; the share of the enemy's value that what the upgrade adds can hit goes on top), the higher weighted worth wins and the smaller id breaks a tie. The rest are ordered by what
 * they would net (worth minus cost), then by id. Pure.
 */
export function rankUpgrades(cands: readonly { id: string; worth: number; cost: number }[], excludes: ReadonlyMap<string, readonly string[]>, fitOf: (id: string) => number): { id: string; cost: number; score: number }[] {
  const scored = cands.map((c) => {
    const rivals = excludes.get(c.id) ?? [];
    const exclusive = cands.some((o) => o.id !== c.id && rivals.includes(o.id));
    return { id: c.id, cost: c.cost, score: exclusive ? Math.floor((c.worth * fitOf(c.id)) / 100) : c.worth };
  });
  const better = (a: { id: string; score: number }, b: { id: string; score: number }): boolean => (a.score !== b.score ? a.score > b.score : a.id < b.id);
  const eligible = scored.filter((c) => !scored.some((o) => o.id !== c.id && (excludes.get(c.id) ?? []).includes(o.id) && better(o, c)));
  return eligible.sort((a, b) => (a.score - a.cost !== b.score - b.cost ? b.score - b.cost - (a.score - a.cost) : cmp(a.id, b.id)));
}

/** The share (percent) of the enemy's value in aircraft and in everything else; 0 and 0 with no enemy. */
function enemyMix(ai: AiPlayer): { air: number; ground: number } {
  const enemy = ai.enemy.current();
  if (enemy === null) return { air: 0, ground: 0 };
  let air = 0;
  let total = 0;
  for (const o of objectsOfPlayer(ai, enemy)) {
    const value = ai.w.queries.calcCostToBuild(ai.player, o.template);
    total += value;
    if (o.template.kinds.includes('aircraft')) air += value;
  }
  if (total === 0) return { air: 0, ground: 0 };
  const a = Math.floor((air * 100) / total);
  return { air: a, ground: 100 - a };
}

/** Whether what an upgrade adds can hit aircraft, and whether it can hit things on the ground, from the weapons of the templates its spawn components create. */
function reach(ai: AiPlayer, view: RulesView, upgrade: string): { air: boolean; ground: boolean } {
  let air = false;
  let ground = false;
  for (const id of view.spawns.get(upgrade) ?? []) {
    for (const set of ai.w.content.template(id)?.weaponSets ?? []) {
      for (const w of set.weapons) {
        for (const t of ai.w.content.weapons?.get(w.ref)?.targets ?? []) {
          if (t === 'airborneVehicle' || t === 'airborneInfantry') air = true;
          else if (t === 'ground' || t === 'vehicle' || t === 'structure') ground = true;
        }
      }
    }
  }
  return { air, ground };
}

/** The upgrade the AI should research now, with its cost and whether a structure can take the order this tick, or null. */
function bestUpgrade(ai: AiPlayer, view: RulesView): { id: string; cost: number; now: ObjectView | null } | null {
  const me = ai.w.players[ai.player];
  if (me === undefined) return null;
  const content = ai.w.content;
  const factories = ai.econ.factories();
  const costOf = (template: string): number => { const t = content.template(template); return t === undefined ? 0 : ai.w.queries.calcCostToBuild(ai.player, t); };
  const cands: Candidate[] = [];
  const researchable = new Map<string, { any: boolean; now: ObjectView | null; structures: number }>();
  for (const id of [...content.upgrades.keys()].sort(cmp)) {
    const def = content.upgrades.get(id) as UpgradeDef;
    if (def.builtin || def.cost.money <= 0) continue;
    if (def.type === 'player' && (me.upgrades.has(id) || me.upgradesInProduction.has(id))) continue;
    const gate = view.gates.get(id);
    let worth = 0;
    for (const t of view.users.get(id) ?? []) if (def.type === 'player') worth += (ai.tv.count.get(t) ?? 0) * costOf(t);
    for (const t of gate?.templates ?? []) worth += costOf(t);
    for (const p of gate?.powers ?? []) worth += POWER_WORTH[powerUseOf(content.specialPowers.get(p))?.use ?? 'other'];
    // an object upgrade changes the structure that researches it: each structure that can take it is worth its own cost
    let any = false;
    let now: ObjectView | null = null;
    let structures = 0;
    if (worth > 0 || def.type === 'object') {
      for (const f of factories) {
        const refusal = ai.w.queries.canResearch(f, def);
        if (refusal === null) { any = true; now ??= f; if (def.type === 'object') { structures++; worth += costOf(f.template.id); } }
        else if (refusal === 'cannotAfford' || refusal === 'queueFull') { any = true; if (def.type === 'object') { structures++; worth += costOf(f.template.id); } }
      }
    }
    if (worth < def.cost.money || !any) continue;
    researchable.set(id, { any, now, structures });
    cands.push({ id, def, worth });
  }
  if (cands.length === 0) return null;
  // persist: transient - computed at most once inside one bestUpgrade call
  let mix: { air: number; ground: number } | undefined;
  const fitOf = (id: string): number => {
    mix ??= enemyMix(ai);
    const r = reach(ai, view, id);
    return 100 + (r.air ? mix.air : 0) + (r.ground ? mix.ground : 0);
  };
  const eligible = rankUpgrades(cands.map((c) => ({ id: c.id, worth: c.worth, cost: c.def.cost.money })), view.excludes, fitOf);
  const best = eligible[0];
  if (best === undefined) return null;
  return { id: best.id, cost: best.cost, now: researchable.get(best.id)?.now ?? null };
}

/** One upgrade pass: research the best upgrade, or (with the ledger) save for it. */
export function buyUpgrade(ai: AiPlayer, ledger: Ledger | null): void {
  const view = rulesViewOf(ai.w.content);
  const best = bestUpgrade(ai, view);
  const key = best === null ? null : SAVING + best.id;
  if (ledger !== null) for (const c of [...ledger.claims]) if (c.kind === 'saving' && c.template.startsWith(SAVING) && c.template !== key) ledger.release(c.id);
  if (best === null || key === null) return;
  if (best.now !== null) {
    ai.issue({ type: 'upgrade', player: ai.player, objects: [best.now.id], upgrade: best.id });
    ledger?.releaseFor('saving', key);
  } else if (ledger !== null) {
    ledger.claim('saving', key, best.cost, ai.tick, ai.tick + UPGRADE_EVERY * 15 * 2);
  }
}

// ---- sciences -------------------------------------------------------------------------------------------------------------------------------

/** What buying the science opens up, in credits of worth (at least 1: a science with a cost is never worth nothing, so left-over points are spent). */
function scienceWorth(ai: AiPlayer, view: RulesView, id: string): number {
  const use = view.scienceUses.get(id);
  let worth = 0;
  for (const p of use?.powers ?? []) worth += POWER_WORTH[powerUseOf(ai.w.content.specialPowers.get(p))?.use ?? 'other'];
  for (const u of use?.units ?? []) { const t = ai.w.content.template(u); if (t !== undefined) worth += UNIT_WORTH_FACTOR * ai.w.queries.calcCostToBuild(ai.player, t); }
  worth += (use?.upgrades.length ?? 0) * UPGRADE_UNLOCK_WORTH + (use?.commands ?? 0) * COMMAND_UNLOCK_WORTH;
  return worth > 0 ? worth : 1;
}

/** One purchase pass: spend the purchase points on the best chains. */
export function buySciences(ai: AiPlayer): void {
  const me = ai.w.players[ai.player];
  const content = ai.w.content;
  if (me === undefined || me.sciencePurchasePoints <= 0) return;
  // a ruleset that predates gen.rules/4 has no purchase sets and its sim never took a science purchase
  if (!isV4Ruleset(content) || (content.factions.get(me.faction)?.purchaseScienceSets.length ?? 0) === 0) return;
  const view = rulesViewOf(content);
  const ordered = new Set<string>();
  const owned = (id: string): boolean => me.sciences.has(id) || ordered.has(id);

  /** The first science to buy on the way to `id` (a prerequisite it lacks, else itself), or null when the chain cannot be bought now. */
  const nextStep = (id: string, seen: Set<string>): string | null => {
    if (seen.has(id)) return null;
    seen.add(id);
    const def = content.sciences.get(id);
    if (def === undefined) return null;
    // a promotion card whose rival is held, or bought earlier in this pass, is out (the sim refuses it `excluded`); one card per level
    if (def.excludes.some(owned)) return null;
    for (const p of [...def.prerequisites].sort(cmp)) if (!owned(p)) return nextStep(p, seen);
    const refusal = ai.w.queries.canPurchaseScience(ai.player, id);
    return refusal === null || refusal === 'noPurchasePoints' || refusal === 'prerequisites' ? id : null;
  };
  /** Purchase points the whole chain to `id` still needs. */
  const chainCost = (id: string, seen: Set<string>): number => {
    if (owned(id) || seen.has(id)) return 0;
    seen.add(id);
    const def = content.sciences.get(id);
    if (def === undefined) return 0;
    let sum = def.purchaseCost;
    for (const p of def.prerequisites) sum += chainCost(p, seen);
    return sum;
  };

  let points = me.sciencePurchasePoints;
  for (let guard = 0; guard < 64; guard++) {
    const ranked: { id: string; density: number }[] = [];
    for (const id of [...content.sciences.keys()].sort(cmp)) {
      const def = content.sciences.get(id)!;
      if (def.purchaseCost <= 0 || owned(id)) continue;
      const cost = chainCost(id, new Set());
      if (cost <= 0) continue;
      ranked.push({ id, density: Math.floor((scienceWorth(ai, view, id) * 1000) / cost) });
    }
    ranked.sort((a, b) => (a.density !== b.density ? b.density - a.density : cmp(a.id, b.id)));
    let bought = false;
    for (const r of ranked) {
      const step = nextStep(r.id, new Set());
      if (step === null) continue;
      const cost = content.sciences.get(step)!.purchaseCost;
      if (points < cost) continue;
      ai.issue({ type: 'purchaseScience', player: ai.player, science: step });
      ordered.add(step);
      points -= cost;
      bought = true;
      break;
    }
    if (!bought) return;
  }
}
