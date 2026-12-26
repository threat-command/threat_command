// The Fray Chop Shop's Sell Scrap toggle (FI-6c-AI, docs/plans/fi-6c-ai.md R8; the engine is supply/exchange.ts, docs/components/exchange.md).
// One press of the power turns the sale on and the next turns it off. While on, the sim sells the side's scrap above its reserve, 10 a second, at 0.3 money each.
//
// The rule, with hysteresis (the seam pass of doctrine/passes.ts):
//   on   when the side holds at least `SELL_ON_SCRAP` (700: the 300 reserve plus 400);
//   off  when it holds at most `SELL_OFF_SCRAP` (400) while the side owns a unit whose weapon spends scrap (a Sling: 40 for a bunker-buster at a structure; its ordinary shell is free), so the scrap for its busters is kept: 400 is ten of them, two Ops Centers' worth.
// At most one press per `PRESS_GAP_TICKS` (30 s) for the side, so scrap that swings across a threshold cannot make the toggle chatter.
//
// The toggle is read from the sim (the Chop Shop's exchange component, `selling()`), not kept here, so a capture, a rebuild or a refused press cannot leave the pass believing the wrong state.
// The press is an order of the Chop Shop's own no-target power module (one for each Chop Shop; the sim lists them in ascending object id). The pass draws nothing and scans the side's objects and power modules in ascending id order.
// Its one piece of state is the tick of its last press (saved; hashed while set).

import { SPECIAL_POWER_NEUTRAL } from '@threat-command/packs/sim';
import { TICKS_PER_SECOND } from '../../contracts';
import type { HashWriter, ObjectView, PowerSlot } from '../../contracts';
import { bunkerBusterOf, scrapPerShotOf } from '../../combat/data';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction, silenceBlocksPower } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** The sale turns on at this much scrap (the reserve of 300 plus 400). */
export const SELL_ON_SCRAP = 700;
/** The sale turns off at this much scrap or less, while the side owns a scrap-firing unit. */
export const SELL_OFF_SCRAP = 400;
/** At most one press in this many ticks (30 s). */
export const PRESS_GAP_TICKS = 30 * TICKS_PER_SECOND;

/** The special-power mechanic of the toggle (`specialPowers.json` `power`, after the neutral mapping of the sim). */
const SELL_SCRAP_KIND = 'sellScrap';
const kindOf = (power: string): string => (Object.hasOwn(SPECIAL_POWER_NEUTRAL, power) ? SPECIAL_POWER_NEUTRAL[power]! : power);

/** The side's power modules that are the sale's toggle, in ascending object id. */
function sellScrapModules(ai: AiPlayer): readonly PowerSlot[] {
  const out: PowerSlot[] = [];
  for (const def of ai.w.content.specialPowers.values()) {
    if (kindOf(def.power) === SELL_SCRAP_KIND) out.push(...ai.w.powers.modulesOf(ai.player, def.id));
  }
  return out;
}

/** Whether the object is disabled (a disabled module is refused, as in powers.ts). */
const disabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;

/** The sale's state as the sim holds it: the Chop Shop's exchange component is on, or undefined for an object without one. */
function sellingOf(o: ObjectView): boolean | undefined {
  const ex = o.components.find((c) => c.type === 'exchange') as unknown as { selling(): boolean } | undefined;
  return ex?.selling();
}

/** Whether the side owns a finished object with a weapon that costs scrap (itself, or through its bunker-buster) in its default weapon set. */
function ownsScrapGun(ai: AiPlayer): boolean {
  return ai.tv.mine.some((o) => {
    if (!isAlive(o) || isUnderConstruction(o)) return false;
    const sets = o.template.weaponSets ?? [];
    const set = sets.find((s) => s.key === '') ?? sets[0];
    return set?.weapons.some((w) => {
      const def = ai.w.content.weapons?.get(w.ref);
      if (def === undefined) return false;
      const busterId = bunkerBusterOf(def);
      const buster = busterId === null ? undefined : ai.w.content.weapons?.get(busterId);
      return scrapPerShotOf(def) > 0 || (buster !== undefined && scrapPerShotOf(buster) > 0);
    }) === true;
  });
}

/** The Sell Scrap toggle rule: one pass of the seam, a class with no arguments (passes.ts). */
export class ScrapSale implements DoctrinePass {
  readonly name = 'scrapSale';
  /** The tick of the last press, or null before the first (saved; hashed while set). */
  private lastPress: number | null = null;

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    if (this.lastPress !== null && tick - this.lastPress < PRESS_GAP_TICKS) return;
    const scrap = ai.w.players[ai.player]?.scrap ?? 0;
    const wantOn = scrap >= SELL_ON_SCRAP;
    const wantOff = scrap <= SELL_OFF_SCRAP;
    if (!wantOn && !wantOff) return;
    let gun: boolean | undefined;
    for (const slot of sellScrapModules(ai)) {
      const obj = ai.tv.mineById.get(slot.object.id);
      if (obj === undefined || !isAlive(obj) || isUnderConstruction(obj) || disabled(obj) || silenceBlocksPower(obj, slot.def.id) || !slot.isReady() || ctx.backedOff(obj.id)) continue;
      const selling = sellingOf(obj);
      if (selling === undefined) continue;
      const press = selling ? wantOff && (gun ??= ownsScrapGun(ai)) : wantOn;
      if (!press) continue;
      ctx.issue({ type: 'specialPower', player: ai.player, objects: [obj.id], power: slot.def.id });
      this.lastPress = tick;
      return;
    }
  }

  writeHash(h: HashWriter): void {
    if (this.lastPress !== null) h.u32(this.lastPress);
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

persistClasses(ScrapSale);
