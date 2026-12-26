// Kiln's Overdrive toggle on the Fusion Furnace (docs/plans/2050-long-term-income.md section 4; the engine is supply/exchange/heat.ts, docs/components/exchange.md).
// While on, a furnace pays 16 money a second and gains 5 heat a second; at the cap it burns itself and the Kiln heat objects next to it. The side runs it as a cycle, with hysteresis (a pass of the seam, passes.ts):
//
//   on   when the furnace is below `ON_BELOW` (30%) of its heat cap, the owner holds the upgrade, fewer than `LIMIT` (3) furnaces are on, and the press is allowed (refusal() is null);
//   off  when it is at `OFF_AT` (80%) of its cap or more. A furnace gains one second's heat (5 points, 5% of a cap of 100) between two ticks the pass can act on, so it stops below 85% and never reaches the cap.
//
// A furnace is pressed at most once in `PRESS_GAP_TICKS` (5 s) when turning on; turning off is never held back. The toggle and the heat are read from the sim (the furnace's exchange and heat components),
// not kept here, so a capture, a rebuild or a refused press cannot leave the pass believing the wrong state. The pass draws nothing and visits the furnaces in ascending object id. Its one piece of
// state is the tick of each furnace's last press to turn on (saved; hashed while any is set).

import { SPECIAL_POWER_NEUTRAL } from '@threat-command/packs/sim';
import { TICKS_PER_SECOND } from '../../contracts';
import type { HashWriter, ObjectId, ObjectView, PowerSlot } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction, silenceBlocksPower } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** A furnace below this share of its heat cap may be turned on. */
export const ON_BELOW = 0.3;
/** A furnace at this share of its heat cap or more is turned off. */
export const OFF_AT = 0.8;
/** The most furnaces the side runs at once (the toggle's own limit refuses a fourth). */
export const LIMIT = 3;
/** A furnace is turned on at most once in this many ticks (5 s). */
export const PRESS_GAP_TICKS = 5 * TICKS_PER_SECOND;

/** The special-power mechanic of the toggle (`specialPowers.json` `power`, after the neutral mapping of the sim). */
const OVERDRIVE_KIND = 'overdrive';
const kindOf = (power: string): string => (Object.hasOwn(SPECIAL_POWER_NEUTRAL, power) ? SPECIAL_POWER_NEUTRAL[power]! : power);

interface Switch { selling(): boolean; refusal(): string | null }
interface HeatView { heat: number; cap(): number }

const disabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;

/** The side's power modules that are the Overdrive toggle, in ascending object id. */
function overdriveModules(ai: AiPlayer): PowerSlot[] {
  const out: PowerSlot[] = [];
  for (const def of ai.w.content.specialPowers.values()) {
    if (kindOf(def.power) === OVERDRIVE_KIND) out.push(...ai.w.powers.modulesOf(ai.player, def.id));
  }
  return out.sort((a, b) => a.object.id - b.object.id);
}

/** The Overdrive cycle: one pass of the seam, a class with no arguments (passes.ts). */
export class Overdrive implements DoctrinePass {
  readonly name = 'overdrive';
  /** The tick of each furnace's last press to turn on, by object id (saved; hashed while any is set). */
  private lastOn = new Map<ObjectId, number>();

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const modules = overdriveModules(ai);
    if (modules.length === 0) return;
    const ready: { slot: PowerSlot; obj: ObjectView; sw: Switch; share: number }[] = [];
    let running = 0;
    for (const slot of modules) {
      const obj = ai.tv.mineById.get(slot.object.id);
      if (obj === undefined || !isAlive(obj) || isUnderConstruction(obj)) continue;
      const sw = obj.components.find((c) => c.type === 'exchange') as unknown as Switch | undefined;
      const heat = obj.components.find((c) => c.type === 'heat') as unknown as HeatView | undefined;
      if (sw === undefined || heat === undefined) continue;
      if (sw.selling()) running++;
      if (disabled(obj) || silenceBlocksPower(obj, slot.def.id) || !slot.isReady() || ctx.backedOff(obj.id)) continue;
      ready.push({ slot, obj, sw, share: heat.heat / heat.cap() });
    }
    for (const f of ready) {
      if (f.sw.selling()) {
        if (f.share < OFF_AT) continue;
        ctx.issue({ type: 'specialPower', player: ai.player, objects: [f.obj.id], power: f.slot.def.id });
        running--;
      } else {
        if (f.share >= ON_BELOW || running >= LIMIT || f.sw.refusal() !== null) continue;
        const last = this.lastOn.get(f.obj.id);
        if (last !== undefined && tick - last < PRESS_GAP_TICKS) continue;
        ctx.issue({ type: 'specialPower', player: ai.player, objects: [f.obj.id], power: f.slot.def.id });
        this.lastOn.set(f.obj.id, tick);
        running++;
      }
    }
  }

  writeHash(h: HashWriter): void {
    if (this.lastOn.size === 0) return;
    h.u32(this.lastOn.size);
    for (const id of [...this.lastOn.keys()].sort((a, b) => a - b)) {
      h.i32(id);
      h.u32(this.lastOn.get(id) as number);
    }
  }

  /** The pass reserves no unit: a press is one order to a structure. */
  holds(): boolean {
    return false;
  }

  /** A press is instantaneous, so the pass has no open mission. */
  missions(): readonly PassMission[] {
    return [];
  }
}

persistClasses(Overdrive);
