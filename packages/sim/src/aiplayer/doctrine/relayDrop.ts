// Argent's Relay Drop (FI-7 A1, docs/plans/2050-fi7-powers.md section 4; the power is `relayDrop`: a Relay Pylon and two Kites land at a point, and the pylon is a short forward Mesh for 90 seconds,
// docs/components/drop-site.md).
//
// The rule: an own wave of at least `DROP_UNITS` armed units that stand within `DROP_CLUSTER` of each other, none of which has the Mesh range (no joined node covers it), is engaged. The drop lands
// at the legal spot nearest the middle of that wave: the middle first, then eight directions at 30, 60 ... `DROP_SEARCH` out, nearest ring first and the first direction on a tie. A spot is legal
// when the power's own verdict (`powerTargetVerdict`: the sim's check that the pylon fits there) accepts it, so the sim takes what the rule picks. A wave inside the Mesh asks for nothing.
//
// At most one press per `PRESS_GAP_TICKS` for the side, and the power's own reload still applies. Determinism: no random draw and no trigonometry (the eight directions are constants); the
// side's objects are scanned in ascending id order; each wave is judged on its own slot of the scan interval; distances are compared squared. Its one piece of state is the tick of its last
// press (saved; hashed while set).

import { SPECIAL_POWER_NEUTRAL } from '@threat-command/packs/sim';
import { TICKS_PER_SECOND } from '../../contracts';
import type { HashWriter, ObjectView, PowerSlot, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** The fewest own armed units, outside the Mesh and close together, that make a wave worth a drop. */
export const DROP_UNITS = 3;
/** Units this close to each other (and to the wave's seed) are one wave. */
export const DROP_CLUSTER = 250;
/** The farthest from the wave's middle a spot is looked for. */
export const DROP_SEARCH = 180;
/** The distances tried along each direction, nearest first (0 is the middle itself). */
const RINGS: readonly number[] = [0, 30, 60, 90, 120, 150, 180];
/** The eight directions, as unit vectors (constants: no trigonometry). */
const DIRS: readonly (readonly [number, number])[] = [[1, 0], [0.7071067811865476, 0.7071067811865476], [0, 1], [-0.7071067811865476, 0.7071067811865476], [-1, 0], [-0.7071067811865476, -0.7071067811865476], [0, -1], [0.7071067811865476, -0.7071067811865476]];
/** A wave is judged once in this many ticks (a drop is not urgent, the scan is not free). */
const SCAN_TICKS = 15;
/** At most one press in this many ticks (20 s) for the side. */
export const PRESS_GAP_TICKS = 20 * TICKS_PER_SECOND;

const RELAY_DROP_KIND = 'relayDrop';
const kindOf = (power: string): string => (Object.hasOwn(SPECIAL_POWER_NEUTRAL, power) ? SPECIAL_POWER_NEUTRAL[power]! : power);
const disabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;
const d2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/** The brain's victim, or null: the unit is engaged when it has one. */
function engaged(u: ObjectView): boolean {
  const brain = u.slots.ai;
  const t = brain?.engagedVictim !== undefined ? brain.engagedVictim() : (brain?.currentVictim?.() ?? null);
  return t !== null && t !== undefined;
}

/** Whether a weapon of the unit carries the Mesh range now. */
function hasMesh(u: ObjectView): boolean {
  const w = u.slots.weapons as { bonusConditions?: () => readonly string[] } | undefined;
  return w?.bonusConditions?.().includes('mesh') === true;
}

/** The side's ready Relay Drop modules (the card is owned, the timer is up), in ascending object id. */
function readyModules(ai: AiPlayer): PowerSlot[] {
  const out: PowerSlot[] = [];
  for (const def of ai.w.content.specialPowers.values()) {
    if (kindOf(def.power) !== RELAY_DROP_KIND) continue;
    if (def.requiredScience !== null && ai.w.players[ai.player]?.sciences.has(def.requiredScience) !== true) continue;
    out.push(...ai.w.powers.modulesOf(ai.player, def.id));
  }
  return out.sort((a, b) => a.object.id - b.object.id);
}

/** The armed own units (not structures) in the wave around the best seed, and the seed; null when no wave of `DROP_UNITS` stands outside the Mesh with one of them engaged. */
export function waveOf(ai: AiPlayer): { units: ObjectView[]; centre: Vec2 } | null {
  const loose: ObjectView[] = [];
  for (const o of ai.tv.mine) {
    if (!isUnit(o) || !isAlive(o) || isUnderConstruction(o) || o.containedBy !== null || o.template.weaponSets === undefined || o.template.weaponSets.length === 0) continue;
    if (hasMesh(o)) continue; // a node already covers it
    loose.push(o);
  }
  loose.sort((a, b) => a.id - b.id);
  let best: ObjectView[] | null = null;
  for (const seed of loose) {
    const wave = loose.filter((o) => d2(o.pos, seed.pos) <= DROP_CLUSTER * DROP_CLUSTER);
    if (wave.length < DROP_UNITS || !wave.some(engaged)) continue;
    if (best === null || wave.length > best.length) best = wave; // the first seed (the lowest id) wins a tie
  }
  if (best === null) return null;
  let sx = 0;
  let sy = 0;
  for (const o of best) { sx += o.pos.x; sy += o.pos.y; }
  return { units: best, centre: { x: sx / best.length, y: sy / best.length } };
}

/** The Relay Drop rule: one pass of the seam, a class with no arguments (passes.ts). */
export class RelayDropPass implements DoctrinePass {
  readonly name = 'relayDrop';
  /** The tick of the last press, or null before the first (saved; hashed while set). */
  private lastPress: number | null = null;

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    if (tick % SCAN_TICKS !== 0) return;
    if (this.lastPress !== null && tick - this.lastPress < PRESS_GAP_TICKS) return;
    const mods = readyModules(ai);
    if (mods.length === 0) return;
    const wave = waveOf(ai);
    if (wave === null) return;
    for (const slot of mods) {
      const obj = ai.tv.mineById.get(slot.object.id);
      if (obj === undefined || !isAlive(obj) || isUnderConstruction(obj) || disabled(obj) || !slot.isReady() || ctx.backedOff(obj.id)) continue;
      const at = this.spot(ai, obj, slot, wave.centre);
      if (at === null) continue;
      ctx.issue({ type: 'specialPower', player: ai.player, objects: [obj.id], power: slot.def.id, pos: at });
      this.lastPress = tick;
      return;
    }
  }

  /** The legal spot nearest `centre` (the sim's own verdict decides), or null. */
  private spot(ai: AiPlayer, src: ObjectView, slot: PowerSlot, centre: Vec2): Vec2 | null {
    for (const r of RINGS) {
      for (const [ux, uy] of r === 0 ? [DIRS[0]!] : DIRS) {
        const p = { x: centre.x + ux * r, y: centre.y + uy * r };
        if (ai.w.queries.powerTargetVerdict(ai.player, src, slot.def.id, p) === null) return p;
      }
    }
    return null;
  }

  writeHash(h: HashWriter): void {
    if (this.lastPress !== null) h.u32(this.lastPress);
  }

  /** The pass reserves no unit: a press is one order to the Command Hub. */
  holds(): boolean {
    return false;
  }

  /** A press is instantaneous, so the pass has no open mission. */
  missions(): readonly PassMission[] {
    return [];
  }
}

persistClasses(RelayDropPass);
