// Hardline as base defence (FI-7 A2, docs/plans/2050-fi7-powers.md section 4 A2; the power's line is docs/components/line-spawn.md).
//
// While the Hardline card is held and a module is ready, the AI looks at its own finished structures in ascending id order. An enemy ground unit counts for a structure when it stands within
// `HARDLINE_RANGE` of it and is moving toward it (its velocity points at the structure). When the counted enemies are worth at least `HARDLINE_VALUE` of build cost, the AI
// presses Hardline: a line `HARDLINE_LENGTH` long, perpendicular to the approach, toward the cost-weighted middle of the counted units. The offset is normally `HARDLINE_AHEAD`.
// Every press goes through the power's verdict first (`powerTargetVerdict`), so the sim accepts what the rule picks. The power's own reload is the only memory: the pass keeps no
// state, writes nothing to the hash, and saves nothing.
//
// Determinism: no random draw; structures and objects in ascending id order where the order matters; squared distances; plain float arithmetic.

import type { Command, HashWriter, ObjectId, ObjectView, SpecialPowerDef, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each module is looked at once in this many ticks, at its own offset (the same interval as the hop rule). */
const SCAN_TICKS = 15;
/** Enemy ground value that makes a defence worth a line: the build cost of the moving enemies within range. */
export const HARDLINE_VALUE = 1500;
/** How far from a structure an enemy counts for it. */
export const HARDLINE_RANGE = 900;
/** The line sits this far ahead of the structure, toward the enemy. */
export const HARDLINE_AHEAD = 250;
/** Keep the wall inside the Interceptor's 240 scan radius, with 30 of clearance. */
const HARDLINE_INTERCEPTOR_AHEAD = 210;
/** The line's length: the power's maximum (`needTargetLine:400`). */
export const HARDLINE_LENGTH = 400;

const d2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/** The enemy ground units that are alive and out of a container, in the order the world lists them. */
function enemyGround(ai: AiPlayer): ObjectView[] {
  const out: ObjectView[] = [];
  for (const o of ai.w.objects()) {
    if (o.owner === ai.player || o.owner === 0 || ai.w.relationship(ai.player, o.owner) !== 'enemies') continue;
    if (!isAlive(o) || isUnderConstruction(o) || !isUnit(o) || isStructure(o) || o.layer === 'air' || o.containedBy !== null) continue;
    out.push(o);
  }
  return out;
}

/** The line this structure's defence calls for, with the cost of the moving enemies it counts; null when they are not worth it. `costOf` is asked once per enemy per scan. */
function lineFor(structure: ObjectView, foes: readonly ObjectView[], costOf: (e: ObjectView) => number, ahead: number): { a: Vec2; b: Vec2; value: number } | null {
  let value = 0;
  let mx = 0;
  let my = 0;
  for (const e of foes) {
    const dx = structure.pos.x - e.pos.x;
    const dy = structure.pos.y - e.pos.y;
    if (dx * dx + dy * dy > HARDLINE_RANGE * HARDLINE_RANGE) continue;
    const v = e.slots.physics?.velocity;
    if (v === undefined || v.x * dx + v.y * dy <= 0) continue; // not moving toward it
    const cost = costOf(e);
    value += cost;
    mx += e.pos.x * cost;
    my += e.pos.y * cost;
  }
  if (value < HARDLINE_VALUE) return null;
  const ax = mx / value - structure.pos.x;
  const ay = my / value - structure.pos.y;
  const len = Math.sqrt(ax * ax + ay * ay);
  if (!(len > 0)) return null;
  const ux = ax / len;
  const uy = ay / len;
  const px = structure.pos.x + ux * ahead;
  const py = structure.pos.y + uy * ahead;
  const half = HARDLINE_LENGTH / 2;
  const nx = -uy * half;
  const ny = ux * half;
  return { a: { x: px - nx, y: py - ny }, b: { x: px + nx, y: py + ny }, value };
}

/** The Hardline powers of the content, in id order. The content does not change, so it is read once per content (not sorted every tick); a module-level cache, never saved or hashed. */
// persist: cache - per content, derived from the rules only (the same content gives the same list), rebuilt on demand after a load
const hardlineDefs = new WeakMap<object, readonly SpecialPowerDef[]>();
function hardlineDefsOf(ai: AiPlayer): readonly SpecialPowerDef[] {
  const key = ai.w.content.specialPowers;
  let defs = hardlineDefs.get(key);
  if (defs === undefined) {
    defs = [...key.values()].filter((d) => d.power === 'hardline').sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    hardlineDefs.set(key, defs);
  }
  return defs;
}

/** The pass: see the file header. */
export class HardlinePass implements DoctrinePass {
  readonly name = 'hardline';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const defs = hardlineDefsOf(ai);
    if (defs.length === 0) return;
    const sciences = ai.w.players[ai.player]?.sciences;
    for (const def of defs) {
      if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue; // the card is not held: a player could not press it
      const slots = [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id);
      for (const slot of slots) {
        const src = slot.object;
        if ((src.id + tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(src.id) || !isAlive(src) || isUnderConstruction(src) || src.containedBy !== null) continue;
        const line = this.bestLine(ai, src, def);
        if (line === null) continue;
        const cmd: Command = { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id, pos: line.a, to: line.b };
        ctx.issue(cmd);
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'hardline', source: src.id });
      }
    }
  }

  /** The line for the best defended structure (the highest worth, the lower id on a tie), if the power accepts it. */
  private bestLine(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef): { a: Vec2; b: Vec2 } | null {
    const structures = ai.tv.mine.filter((o) => isStructure(o) && isAlive(o) && !isUnderConstruction(o)).sort((a, b) => a.id - b.id);
    if (structures.length === 0) return null;
    const foes = enemyGround(ai);
    if (foes.length === 0) return null;
    // persist: transient - the build costs looked up by this one call
    const costs = new Map<ObjectId, number>();
    const costOf = (e: ObjectView): number => {
      let c = costs.get(e.id);
      if (c === undefined) {
        c = ai.w.queries.calcCostToBuild(e.owner, e.template);
        costs.set(e.id, c);
      }
      return c;
    };
    const p = ai.w.players[ai.player];
    const hardlightShortfall = p !== undefined && p.energyProduction < p.energyConsumption && p.upgrades.has('u2050.Upgrade_GeneralHardlight');
    let best: { a: Vec2; b: Vec2; value: number } | null = null;
    for (const s of structures) {
      const ahead = hardlightShortfall && s.template.id === 'u2050.Interceptor' ? HARDLINE_INTERCEPTOR_AHEAD : HARDLINE_AHEAD;
      const line = lineFor(s, foes, costOf, ahead);
      if (line !== null && (best === null || line.value > best.value)) best = line;
    }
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
persistClasses(HardlinePass);
