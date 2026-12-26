// Strike Corridor as an attack (docs/plans/2050-ai-roster-d2.md, A1a; the power is docs/components/strike-corridor.md): the Skyward capstone, three Comets that bomb a strip along a line the caster draws.
//
// While the card is held and a module is ready, the AI looks for the line through the most enemy structure value. A candidate line starts a little behind one enemy structure and runs `STRIKE_LENGTH`
// toward another (every pair of enemy structures within reach of each other), or along one of eight compass directions; its worth is the build cost of the enemy structures the strip covers (within `STRIKE_HALF_WIDTH` of
// the line, between its ends), each counted once. The best line is pressed when it is worth at least `STRIKE_VALUE`, after the same escalation as the plan's other powers (`STRIKE_AFTER_TICKS`) and only while the enemy
// has a structure to bomb. Every press goes through the power's verdict first (`powerTargetVerdict`), so the sim accepts what the rule picks. The power's reload (5 minutes) is the only memory: the pass keeps no state,
// writes nothing to the hash, and saves nothing.
//
// Locust Run (the Sky Rats' Gnat pass, the `locustRun` power kind, hosted on a Strike Corridor module with a bigger `maxCount`) uses the same pass with its own numbers: a line of `LOCUST_LENGTH` through the most enemy
// value where an enemy harvester counts `LOCUST_HARVESTER_BIAS` times its cost (structures count their cost), pressed at `LOCUST_VALUE` after `LOCUST_AFTER_TICKS`. No value, no press: the cooldown alone never presses it.
//
// Structures only (Strike Corridor): they stand where the line was drawn when the bombs fall seconds later, a unit does not. Determinism: no random draw and no trigonometry; structures in ascending id order; the first of equal worths wins.

import type { Command, HashWriter, ObjectId, ObjectView, SpecialPowerDef, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each module is looked at once in this many ticks, at its own offset. */
const SCAN_TICKS = 15;
/** The line's length: inside the power's 120 to 600. */
export const STRIKE_LENGTH = 520;
/** The strip's half width: the bomb's radius (45) and a little of the structure's own size. */
export const STRIKE_HALF_WIDTH = 55;
/** The line starts this far behind the structure it is drawn from, so the first bomb falls before it. */
const STRIKE_LEAD = 40;
/** Enemy structure value that makes a line worth the press: the build cost of what the strip covers. */
export const STRIKE_VALUE = 3000;
/** The press waits for two minutes of play (the plan's powers wait for escalation 12 at Normal), so it is not spent on the opening. */
export const STRIKE_AFTER_TICKS = 120 * 30;
/** Locust Run's line length: inside the power's 600 cap (`needTargetLine:600`). */
export const LOCUST_LENGTH = 560;
/** Locust Run's strip half width: a strafing Gnat's gun spread. */
export const LOCUST_HALF_WIDTH = 60;
/** Enemy value that makes a Locust line worth the press. */
export const LOCUST_VALUE = 3000;
/** An enemy harvester counts this many times its cost on a Locust line (the Sky Rats' first strikes hit harvesters). */
export const LOCUST_HARVESTER_BIAS = 3;
/** The Locust press waits one minute of play: it is an early raid, not a capstone. */
export const LOCUST_AFTER_TICKS = 60 * 30;
/** The eight compass directions, as literals (no trigonometry in the AI). */
const COMPASS: readonly Vec2[] = [{ x: 1, y: 0 }, { x: 0.7071067811865476, y: 0.7071067811865476 }, { x: 0, y: 1 }, { x: -0.7071067811865476, y: 0.7071067811865476 }, { x: -1, y: 0 }, { x: -0.7071067811865476, y: -0.7071067811865476 }, { x: 0, y: -1 }, { x: 0.7071067811865476, y: -0.7071067811865476 }];

/** The enemy structures that stand, in ascending id order. */
function enemyStructures(ai: AiPlayer): ObjectView[] {
  const out: ObjectView[] = [];
  for (const o of ai.w.objects()) {
    if (o.owner === ai.player || o.owner === 0 || ai.w.relationship(ai.player, o.owner) !== 'enemies') continue;
    if (!isAlive(o) || !isStructure(o) || o.template.kinds.includes('projectile')) continue;
    out.push(o);
  }
  return out.sort((a, b) => a.id - b.id);
}

/** What the strip of the line from `a` along the unit `dir` covers: the structures (id order) within the strip, each once, and their summed cost. */
export function stripValue(a: Vec2, dir: Vec2, length: number, foes: readonly ObjectView[], costOf: (o: ObjectView) => number, halfWidth = STRIKE_HALF_WIDTH): number {
  let value = 0;
  for (const f of foes) {
    const dx = f.pos.x - a.x;
    const dy = f.pos.y - a.y;
    const along = dx * dir.x + dy * dir.y;
    if (along < -halfWidth || along > length + halfWidth) continue;
    const across = dx * -dir.y + dy * dir.x;
    if (across > halfWidth || across < -halfWidth) continue;
    value += costOf(f);
  }
  return value;
}

/** The best line over the enemy structures: [start, end, worth], or null when none is worth `STRIKE_VALUE`. */
export function bestStrikeLine(foes: readonly ObjectView[], costOf: (o: ObjectView) => number, length = STRIKE_LENGTH, threshold = STRIKE_VALUE, halfWidth = STRIKE_HALF_WIDTH): { a: Vec2; b: Vec2; value: number } | null {
  type Line = { a: Vec2; b: Vec2; value: number };
  // the line drawn from `s` along `dir`, or null when it is not worth `STRIKE_VALUE`; the loops below keep the first of equal worths
  const candidate = (s: ObjectView, dir: Vec2): Line | null => {
    const a = { x: s.pos.x - dir.x * STRIKE_LEAD, y: s.pos.y - dir.y * STRIKE_LEAD };
    const value = stripValue(a, dir, length, foes, costOf, halfWidth);
    return value >= threshold ? { a, b: { x: a.x + dir.x * length, y: a.y + dir.y * length }, value } : null;
  };
  const better = (best: Line | null, c: Line | null): Line | null => (c !== null && (best === null || c.value > best.value) ? c : best);
  let best: Line | null = null;
  for (const s of foes) {
    for (const t of foes) {
      if (t.id === s.id) continue;
      const dx = t.pos.x - s.pos.x;
      const dy = t.pos.y - s.pos.y;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (!(len > 0) || len > length - STRIKE_LEAD) continue;
      best = better(best, candidate(s, { x: dx / len, y: dy / len }));
    }
    for (const dir of COMPASS) best = better(best, candidate(s, dir));
  }
  return best;
}

/** The enemy structures and harvesters Locust Run looks at, in ascending id order (a harvester is a unit with the `harvester` kind). */
function locustTargets(ai: AiPlayer): ObjectView[] {
  const out: ObjectView[] = [];
  for (const o of ai.w.objects()) {
    if (o.owner === ai.player || o.owner === 0 || ai.w.relationship(ai.player, o.owner) !== 'enemies') continue;
    if (!isAlive(o) || o.template.kinds.includes('projectile') || o.containedBy !== null) continue;
    if (isStructure(o) || o.template.kinds.includes('harvester')) out.push(o);
  }
  return out.sort((a, b) => a.id - b.id);
}

/** The Strike Corridor powers of the content, in id order, read once per content (a module-level cache, never saved or hashed). */
// persist: cache - per content, derived from the rules only (the same content gives the same list), rebuilt on demand after a load
const strikeDefs = new WeakMap<object, readonly SpecialPowerDef[]>();
function strikeDefsOf(ai: AiPlayer): readonly SpecialPowerDef[] {
  const key = ai.w.content.specialPowers;
  let defs = strikeDefs.get(key);
  if (defs === undefined) {
    defs = [...key.values()].filter((d) => d.power === 'strikeCorridor' || d.power === 'locustRun').sort((a, b) => (a.id < b.id ? -1 : 1));
    strikeDefs.set(key, defs);
  }
  return defs;
}

/** The pass: see the file header. */
export class StrikeCorridorPass implements DoctrinePass {
  readonly name = 'strikeCorridor';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    if (tick < LOCUST_AFTER_TICKS) return;
    const defs = strikeDefsOf(ai);
    if (defs.length === 0) return;
    const sciences = ai.w.players[ai.player]?.sciences;
    for (const def of defs) {
      if (tick < (def.power === 'locustRun' ? LOCUST_AFTER_TICKS : STRIKE_AFTER_TICKS)) continue;
      if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue; // the card is not held: a player could not press it
      const slots = [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id);
      for (const slot of slots) {
        const src = slot.object;
        if ((src.id + tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(src.id) || !isAlive(src) || src.containedBy !== null) continue;
        const line = this.line(ai, src, def);
        if (line === null) continue;
        const cmd: Command = { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id, pos: line.a, to: line.b };
        ctx.issue(cmd);
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'strikeCorridor', source: src.id });
      }
    }
  }

  private line(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef): { a: Vec2; b: Vec2 } | null {
    const locust = def.power === 'locustRun';
    const foes = locust ? locustTargets(ai) : enemyStructures(ai);
    if (foes.length === 0) return null;
    // persist: transient - the build costs looked up by this one call
    const costs = new Map<ObjectId, number>();
    const costOf = (e: ObjectView): number => {
      let c = costs.get(e.id);
      if (c === undefined) {
        c = ai.w.queries.calcCostToBuild(e.owner, e.template) * (locust && e.template.kinds.includes('harvester') ? LOCUST_HARVESTER_BIAS : 1);
        costs.set(e.id, c);
      }
      return c;
    };
    const best = locust ? bestStrikeLine(foes, costOf, LOCUST_LENGTH, LOCUST_VALUE, LOCUST_HALF_WIDTH) : bestStrikeLine(foes, costOf);
    if (best === null) return null;
    if (ai.w.queries.powerTargetVerdict(ai.player, src, def.id, best.a, best.b) !== null) return null;
    return { a: best.a, b: best.b };
  }

  /** Stateless: nothing to hash while idle, or ever. */
  writeHash(_h: HashWriter): void {}

  holds(_id: ObjectId): boolean {
    return false;
  }

  missions(): readonly PassMission[] {
    return [];
  }
}

// Registered for checkpoints like every pass: the doctrine saves the instance (it has no fields, so the save is empty).
persistClasses(StrikeCorridorPass);
