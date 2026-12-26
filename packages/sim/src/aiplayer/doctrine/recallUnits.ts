// The Argent Recall rule (docs/plans/2050-fi7-powers.md, FI-7 A3; a doctrine pass, docs/components/ai-doctrine-passes.md; the power is `power.recallUnits`, docs/components/recall-units.md).
// In a losing fight the AI pulls its wounded home. A unit is a candidate when it is an own, finished, uncontained ground unit or infantry under `HURT` of its health and further than `FAR` from
// its nearest own hub, and the fight it is in is lost: the enemy value within `FIGHT` of it is at least 1.5 times the own value there (the unit itself counted). Up to the power's `maxUnits`
// candidates go, the most valuable first (the lower id on a tie). The press goes through the power's own verdict first (`selectionPowerVerdict`: the sim's), and only a ready module of an own
// hub that holds the science is asked.
//
// Determinism: reads the world only, scans in id order every `SCAN_TICKS` ticks, squared distances and integer-valued costs, no random draw. State: the tick before which no press is tried
// again (after a press, or a refusal); saved with the doctrine (persistClasses) and hashed only while it is in the future.

import type { HashWriter, ObjectId, ObjectView } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import { isDisabled } from './kilnShared';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

const SCAN_TICKS = 15;
/** A unit under this share of its health is a candidate. */
const HURT = 0.4;
/** A candidate stands further than this from its nearest hub. */
const FAR = 800; // was 1200: in real matches (Argent v Kiln, seeds 1 and 6, 20 minutes) a hurt unit in a lost fight stood 800 to 1200 from a hub in 3 to 18 times as many scans as beyond 1200
/** The fight a candidate is in: everything within this distance of it. */
const FIGHT = 400;
/** The fight is lost when enemy value x LOST_DEN >= own value x LOST_NUM (enemy at least 1.5 times own), in integers. */
const LOST_NUM = 3;
const LOST_DEN = 2;
/** After a press the rule waits this long (the power's own reload is longer); after a refusal it waits this long. */
const PRESSED_HOLD_TICKS = 300;
const REFUSED_HOLD_TICKS = 150;

interface RecallRuntime { specialPower: string | null; maxUnits: number; hubTemplate: string }

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const costOf = (ai: AiPlayer, o: ObjectView): number => ai.w.queries.calcCostToBuild(o.owner, o.template);
const healthShare = (o: ObjectView): { health: number; max: number } => {
  const b = o.slots.body as { health: number; maxHealth: number } | undefined;
  return { health: b?.health ?? 0, max: b?.maxHealth ?? 0 };
};

/** The settings of an object's `power.recallUnits` module, or undefined. */
function configOf(o: ObjectView): RecallRuntime | undefined {
  const c = o.template.components.find((x) => x.type === 'power.recallUnits');
  return c === undefined ? undefined : (c.config as unknown as RecallRuntime);
}

export class RecallPass implements DoctrinePass {
  readonly name = 'recallUnits';
  /** The tick before which no press is tried (0: none pending). */
  holdUntil = 0;

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    if (tick % SCAN_TICKS !== 0) return;
    if (this.holdUntil !== 0 && this.holdUntil <= tick) this.holdUntil = 0;
    if (this.holdUntil !== 0) return;

    const mine = [...ai.tv.mine].sort((a, b) => a.id - b.id);
    // the host: an own, finished object with the module, ready, and the science held
    let host: ObjectView | undefined;
    let cfg: RecallRuntime | undefined;
    for (const o of mine) {
      const c = configOf(o);
      if (c === undefined || c.specialPower === null || !isAlive(o) || isUnderConstruction(o) || isDisabled(o)) continue;
      const def = ai.w.content.specialPowers.get(c.specialPower);
      if (def === undefined || (def.requiredScience !== null && ai.w.players[ai.player]?.sciences.has(def.requiredScience) !== true)) continue;
      if (!ai.w.powers.modulesOf(ai.player, def.id).some((s) => s.object.id === o.id && s.isReady())) continue;
      host = o;
      cfg = c;
      break;
    }
    if (host === undefined || cfg === undefined || cfg.specialPower === null) return;
    const hubs = mine.filter((o) => o.template.id === cfg.hubTemplate && isAlive(o) && !isUnderConstruction(o));
    if (hubs.length === 0) return;

    const others = [...ai.w.objects()].filter((o) => o.owner !== 0 && isAlive(o) && !isUnderConstruction(o) && o.containedBy === null && isUnit(o));
    const candidates: { u: ObjectView; value: number }[] = [];
    for (const u of mine) {
      const k = u.template.kinds;
      if (!isUnit(u) || !isAlive(u) || isUnderConstruction(u) || u.containedBy !== null || u.layer !== 'ground') continue;
      if (!(k.includes('infantry') || k.includes('vehicle')) || k.includes('aircraft')) continue;
      const h = healthShare(u);
      if (!(h.max > 0) || h.health >= h.max * HURT) continue;
      let near = Number.POSITIVE_INFINITY;
      for (const hub of hubs) near = Math.min(near, dist2(hub.pos, u.pos));
      if (near <= FAR * FAR) continue;
      let enemy = 0;
      let own = 0;
      for (const o of others) {
        if (dist2(o.pos, u.pos) > FIGHT * FIGHT) continue;
        if (o.owner === ai.player) own += costOf(ai, o);
        else if (ai.w.relationship(ai.player, o.owner) === 'enemies') enemy += costOf(ai, o);
      }
      if (enemy * LOST_DEN < own * LOST_NUM) continue;
      candidates.push({ u, value: costOf(ai, u) });
    }
    if (candidates.length === 0) return;
    candidates.sort((a, b) => b.value - a.value || a.u.id - b.u.id);
    const ids: ObjectId[] = candidates.slice(0, cfg.maxUnits).map((c) => c.u.id);
    if (ai.w.queries.selectionPowerVerdict(ai.player, host, cfg.specialPower, ids) !== null) { this.holdUntil = tick + REFUSED_HOLD_TICKS; return; }
    ctx.issue({ type: 'specialPower', player: ai.player, objects: [host.id], power: cfg.specialPower, objs: ids });
    ai.emit({ type: 'aiRule', player: ai.player, rule: 'recallUnits', source: host.id });
    this.holdUntil = tick + PRESSED_HOLD_TICKS;
  }

  writeHash(h: HashWriter): void {
    if (this.holdUntil === 0) return;
    h.u32(this.holdUntil);
  }

  /** The press is one command, not a mission: nothing is reserved. */
  holds(_id: ObjectId): boolean { return false; }
  missions(): readonly PassMission[] { return []; }
}

persistClasses(RecallPass);
