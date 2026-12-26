// Blind and Smoke Line (FI-7 slice V, docs/plans/2050-fi7-powers.md section 4 and 5; the engine is combat/visionHook.ts, docs/components/vision-hook.md). A doctrine pass of the seam
// (docs/components/ai-doctrine-passes.md). Both rules are keyed by the power's token (`blind`, `smokeLine`), never by name, and every point goes through the power's own verdict
// (`powerTargetVerdict`) before the order is given.
//
//   Blind       at the centre of the enemy's armed objects that own armed units are engaged with, when the enemy value within `BLIND_RADIUS` of that centre is at least `BLIND_MIN_VALUE`.
//               An enemy armed object is engaged when an own armed unit stands within `ENGAGE` of it. The candidates are tried in id order and the one with the most enemy value wins
//               (the lower id on a tie); the point is the integer-rounded centroid of the engaged enemy objects within `BLIND_RADIUS` of it.
//   Smoke Line  when an own wave (at least `WAVE_MIN` armed units, worth at least `WAVE_MIN_VALUE`) stands within `SMOKE_REACH` of an enemy defence, a line `LINE_LENGTH` long across the
//               wave's path: centred halfway between the wave's centre and the defence, at right angles to the line between them. The defence nearest the wave (the lower id on a tie) is used.
//
// Determinism: no random draw; ids in ascending order, scanned at `tick % SCAN_TICKS`; squared distances; the one square root is of an exact sum (IEEE correctly rounded). State: the tick
// of each source's last press (saved with the doctrine, persistClasses; hashed while any is held), so a game in which neither power is ever owned hashes as before.

import type { Command, HashWriter, ObjectId, ObjectView, PowerSlot, SpecialPowerDef, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { canAttackTemplate, isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { perceives } from './threat';

/** The pass looks at the powers once in this many ticks (the interval of `Abilities`; not imported from it, which lists the passes). */
const SCAN_TICKS = 15;
/** An own armed unit this close to an enemy armed object is engaged with it. */
export const ENGAGE = 300;
/** Blind's circle (the power's own radius). */
export const BLIND_RADIUS = 200;
/** Enemy value (credits) within the circle below which Blind is not pressed. */
export const BLIND_MIN_VALUE = 1000;
/** Smoke Line is considered when the wave stands within this of an enemy defence. */
export const SMOKE_REACH = 600;
/** The wave must be at least this many armed units, worth at least this much. */
export const WAVE_MIN = 3;
export const WAVE_MIN_VALUE = 1000;
/** The wave must stand at least this far from the defence, so the line is not laid on top of its own units. */
const SMOKE_MIN_GAP = 200;
/** The line's length (inside the power's own maximum of 600). */
export const LINE_LENGTH = 400;
/** After an order the source is not asked again for this long (the power's reload is far longer; this covers a refusal). */
const ORDER_HOLD_TICKS = 60;
/** After the sim refuses the order the source is not asked again for this long. */
const REFUSED_HOLD_TICKS = 300;

const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const isDisabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;
const costOf = (ai: AiPlayer, o: ObjectView): number => ai.w.queries.calcCostToBuild(o.owner, o.template);
const armed = (o: ObjectView): boolean => canAttackTemplate(o.template);
const byId = (a: { id: ObjectId }, b: { id: ObjectId }): number => a.id - b.id;

/** The special powers of a token, ascending id. */
function defsOf(ai: AiPlayer, token: string): SpecialPowerDef[] {
  return [...ai.w.content.specialPowers.values()].filter((d) => d.power === token).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The enemy's finished, armed objects (a defence or a unit that can attack) that the AI perceives (not stealthed and undetected: `perceives`), ascending id. */
function enemyArmed(ai: AiPlayer): ObjectView[] {
  const out: ObjectView[] = [];
  for (const o of ai.w.objects()) {
    if (o.owner === 0 || o.owner === ai.player || !isAlive(o) || isUnderConstruction(o) || o.containedBy !== null || !armed(o) || !perceives(o)) continue;
    if (ai.w.relationship(ai.player, o.owner) === 'enemies') out.push(o);
  }
  return out.sort(byId);
}

/** Own finished armed units, ascending id. */
const ownArmedUnits = (ai: AiPlayer): ObjectView[] => ai.tv.mine.filter((o) => isUnit(o) && isAlive(o) && !isUnderConstruction(o) && o.containedBy === null && armed(o)).sort(byId);

/** Blind's point: see the file header, or null. */
export function blindPoint(ai: AiPlayer): Vec2 | null {
  const mine = ownArmedUnits(ai);
  if (mine.length === 0) return null;
  const engaged = enemyArmed(ai).filter((e) => mine.some((m) => dist2(m.pos, e.pos) <= ENGAGE * ENGAGE));
  if (engaged.length === 0) return null;
  let best: { value: number; point: Vec2 } | null = null;
  for (const e of engaged) {
    let value = 0;
    for (const o of ai.w.objects()) {
      if (o.owner === 0 || o.owner === ai.player || !isAlive(o) || isUnderConstruction(o) || o.containedBy !== null || !perceives(o) || dist2(o.pos, e.pos) > BLIND_RADIUS * BLIND_RADIUS) continue;
      if (ai.w.relationship(ai.player, o.owner) === 'enemies' && !isDisabled(o)) value += costOf(ai, o);
    }
    if (value < BLIND_MIN_VALUE || (best !== null && value <= best.value)) continue;
    const near = engaged.filter((x) => dist2(x.pos, e.pos) <= BLIND_RADIUS * BLIND_RADIUS);
    const x = near.reduce((s, o) => s + o.pos.x, 0) / near.length;
    const y = near.reduce((s, o) => s + o.pos.y, 0) / near.length;
    best = { value, point: { x: Math.round(x), y: Math.round(y) } };
  }
  return best === null ? null : best.point;
}

/** Smoke Line's two end points: see the file header, or null. */
export function smokeLineEnds(ai: AiPlayer): { from: Vec2; to: Vec2 } | null {
  const defences = enemyArmed(ai).filter((o) => isStructure(o));
  if (defences.length === 0) return null;
  const mine = ownArmedUnits(ai);
  let pick: { d: ObjectView; gap: number } | null = null;
  for (const d of defences) {
    let nearest = Infinity;
    for (const m of mine) nearest = Math.min(nearest, dist2(m.pos, d.pos));
    if (nearest <= SMOKE_REACH * SMOKE_REACH && (pick === null || nearest < pick.gap)) pick = { d, gap: nearest };
  }
  if (pick === null) return null;
  const wave = mine.filter((m) => dist2(m.pos, pick!.d.pos) <= SMOKE_REACH * SMOKE_REACH);
  if (wave.length < WAVE_MIN || wave.reduce((s, o) => s + costOf(ai, o), 0) < WAVE_MIN_VALUE) return null;
  const cx = wave.reduce((s, o) => s + o.pos.x, 0) / wave.length;
  const cy = wave.reduce((s, o) => s + o.pos.y, 0) / wave.length;
  const dx = pick.d.pos.x - cx;
  const dy = pick.d.pos.y - cy;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < SMOKE_MIN_GAP) return null;
  const mx = (cx + pick.d.pos.x) / 2;
  const my = (cy + pick.d.pos.y) / 2;
  const px = (-dy / len) * (LINE_LENGTH / 2);
  const py = (dx / len) * (LINE_LENGTH / 2);
  return { from: { x: Math.round(mx - px), y: Math.round(my - py) }, to: { x: Math.round(mx + px), y: Math.round(my + py) } };
}

export class VisionPowers implements DoctrinePass {
  readonly name = 'visionPowers';
  /** Source object id to the tick before which it is not asked again. */
  readonly holdUntil = new Map<ObjectId, number>();

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    for (const id of [...this.holdUntil.keys()]) {
      const u = ai.tv.mineById.get(id);
      if (u === undefined || !isAlive(u)) this.holdUntil.delete(id);
      else if (ctx.refused(id)) this.holdUntil.set(id, tick + REFUSED_HOLD_TICKS);
    }
    if (tick % SCAN_TICKS !== 0) return;
    this.try(ctx, 'blind', () => {
      const p = blindPoint(ai);
      return p === null ? null : { pos: p };
    });
    this.try(ctx, 'smokeLine', () => {
      const l = smokeLineEnds(ai);
      return l === null ? null : { pos: l.from, to: l.to };
    });
  }

  /** Presses the first ready module of a token at the point `aim` gives, when the power's own verdict accepts it. */
  private try(ctx: PassContext, token: string, aim: () => { pos: Vec2; to?: Vec2 } | null): void {
    const { ai, tick } = ctx;
    const defs = defsOf(ai, token);
    if (defs.length === 0) return;
    let target: { pos: Vec2; to?: Vec2 } | null | undefined;
    for (const def of defs) {
      // the card's power is pressed only by the side that bought the card (the module exists for both cards of a level; the sim refuses the other `noScience`)
      if (def.requiredScience !== null && ai.w.players[ai.player]?.sciences.has(def.requiredScience) !== true) continue;
      const slots: readonly PowerSlot[] = ai.w.powers.modulesOf(ai.player, def.id);
      for (const slot of slots) {
        const src = ai.tv.mineById.get(slot.object.id);
        if (src === undefined || !isAlive(src) || isUnderConstruction(src) || isDisabled(src) || !slot.isReady() || (this.holdUntil.get(src.id) ?? 0) > tick) continue;
        target ??= aim();
        if (target === null) return;
        if (ai.w.queries.powerTargetVerdict(ai.player, src, def.id, target.pos, target.to) !== null) continue;
        const cmd: Command = { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id, pos: target.pos, ...(target.to === undefined ? {} : { to: target.to }) };
        ctx.issue(cmd);
        ai.emit({ type: 'aiRule', player: ai.player, rule: token === 'blind' ? 'blind' : 'smokeLine', source: src.id });
        this.holdUntil.set(src.id, tick + ORDER_HOLD_TICKS);
        return;
      }
    }
  }

  writeHash(h: HashWriter): void {
    if (this.holdUntil.size === 0) return;
    h.u32(this.holdUntil.size);
    for (const id of [...this.holdUntil.keys()].sort((a, b) => a - b)) {
      h.u32(id);
      h.u32(this.holdUntil.get(id) ?? 0);
    }
  }

  /** A press is one order to a structure: nothing is reserved. */
  holds(_id: ObjectId): boolean { return false; }
  missions(): readonly PassMission[] { return []; }
}

persistClasses(VisionPowers);
