// Home defence (Act 2 base-AI witnesses, docs/plans/campaign-2050.md rows 2.1 and 2.5): enemy ground units inside the AI's base while none of its armed units stand near them.
// The team orders send waves out and leave the survivors where the last order ended (a razed enemy base, the far side of the map); with its factories held back by power and its army away, a
// handful of raiders could stand in the base for the rest of the game. Once a second the pass looks for at least `MIN_RAIDERS` enemy ground units within `BASE_RADIUS` of any own finished structure with no own
// armed unit within `COVER_RADIUS` of them. It then sends the nearest armed, idle ground units (up to `MAX_SENT`) to attack-move to the middle of the raiders. A unit marching or fighting is left
// to its team. After an order the pass waits `HOLD_TICKS` before it looks again.
//
// Determinism: no random draw; objects in ascending id order; squared distances; integer-rounded target. State: the tick before which no order is given; hashed only while it is in the future.

import type { HashWriter, ObjectId, ObjectView, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { perceives } from './threat';

/** A scan runs once a second. */
const SCAN_TICKS = 30;
/** Enemy ground units this close to an own structure are in the base. */
const BASE_RADIUS = 450;
/** A lone scout or probe is not worth pulling an army home for: at least this many enemy ground units in the base. */
const MIN_RAIDERS = 2;
/** An own armed unit this close to the raiders means the base is already answering. */
const COVER_RADIUS = 500;
/** After an order the pass is quiet for this long (8 s). */
const HOLD_TICKS = 240;
/** The most units one order sends. */
const MAX_SENT = 16;
/** The leaf states of a unit that has nothing to do (the same set the wave re-arming reads). */
const IDLE_STATES: ReadonlySet<string> = new Set(['idle', 'guard', 'moveOutOfTheWay', 'behaviour.guardArea']);

const d2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const rangeOf = (o: ObjectView): number => o.slots.weapons?.maxRange() ?? 0;
const stateOf = (o: ObjectView): string => (o.slots.ai as { stateName(): string } | undefined)?.stateName() ?? '';
const groundUnit = (o: ObjectView): boolean => isUnit(o) && isAlive(o) && !isUnderConstruction(o) && o.containedBy === null && o.layer === 'ground';

export class HomeDefencePass implements DoctrinePass {
  readonly name = 'homeDefence';
  /** The tick before which no order is given (0: none pending). */
  holdUntil = 0;

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    if (tick % SCAN_TICKS !== 0) return;
    if (this.holdUntil !== 0 && this.holdUntil <= tick) this.holdUntil = 0;
    if (this.holdUntil !== 0) return;

    const mine = [...ai.tv.mine].sort((a, b) => a.id - b.id);
    const structures = mine.filter((o) => isStructure(o) && isAlive(o) && !isUnderConstruction(o));
    if (structures.length === 0) return;
    const raiders: ObjectView[] = [];
    for (const o of ai.w.objects()) {
      if (o.owner === 0 || o.owner === ai.player || !groundUnit(o) || !perceives(o) || ai.w.relationship(ai.player, o.owner) !== 'enemies') continue;
      if (structures.some((s) => d2(s.pos, o.pos) <= BASE_RADIUS * BASE_RADIUS)) raiders.push(o);
    }
    if (raiders.length < MIN_RAIDERS) return;
    const at = { x: Math.round(raiders.reduce((n, o) => n + o.pos.x, 0) / raiders.length), y: Math.round(raiders.reduce((n, o) => n + o.pos.y, 0) / raiders.length) };
    const armed = mine.filter((o) => groundUnit(o) && rangeOf(o) > 0 && o.slots.dozer === undefined);
    if (armed.some((u) => raiders.some((r) => d2(u.pos, r.pos) <= COVER_RADIUS * COVER_RADIUS))) return;
    const idle = armed.filter((u) => IDLE_STATES.has(stateOf(u)) && !ctx.backedOff(u.id) && !ctx.reserved(u.id)).sort((a, b) => d2(a.pos, at) - d2(b.pos, at) || a.id - b.id).slice(0, MAX_SENT);
    if (idle.length === 0) return;
    ctx.issue({ type: 'attackMove', player: ai.player, objects: idle.map((u) => u.id), to: at });
    ai.emit({ type: 'aiRule', player: ai.player, rule: 'homeDefence', source: idle[0]!.id });
    this.holdUntil = tick + HOLD_TICKS;
  }

  writeHash(h: HashWriter): void {
    if (this.holdUntil === 0) return;
    h.u32(this.holdUntil);
  }

  /** One order, not a mission: nothing is reserved. */
  holds(_id: ObjectId): boolean { return false; }
  missions(): readonly PassMission[] { return []; }
}

persistClasses(HomeDefencePass);
