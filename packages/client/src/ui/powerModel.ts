// Power buttons as data (Milestone 6b plan 7): what a special-power button needs from the player once clicked (a target of which kind), which Strategy Center plan a
// button selects, and how a ready power is drawn. Pure. The legality of the click is the sim's (`powerStatus`, `powerTargetVerdict`); nothing here decides it.
import { ownTargetsOf } from '@threat-command/packs/sim';
import type { BattlePlanKind, PowerView } from '@threat-command/sim';

/** The target half of a power button: EA `CommandButton` options `NEED_TARGET_POS`, `NEED_TARGET_*_OBJECT` (ControlBarCommand.cpp, `GUI_COMMAND_SPECIAL_POWER`). */
export type TargetSpec =
  | { kind: 'none' }
  /** Null Directive pilot P4: the hack names an enemy player and a category (or cash), picked from a list, not on the map. */
  | { kind: 'enemyPlayer' }
  /** FI-6a-10: the power's target is a drawn line, press at A and release at B, at most `max` long (the button option `needTargetLine:<max>`). See `lineTarget.ts`. */
  | { kind: 'line'; max: number }
  /** FI-7 A3: the button has no cursor; pressing it sends the current selection, at most `max` of the selected objects (the button option `needSelection:<max>`). */
  | { kind: 'selection'; max: number }
  | { kind: 'target'; position: boolean; enemy: boolean; neutral: boolean; ally: boolean };

export function targetSpecOf(options: readonly string[]): TargetSpec {
  if (options.includes('needTargetEnemyPlayer')) return { kind: 'enemyPlayer' };
  for (const o of options) {
    const m = /^needTargetLine:(\d+(?:\.\d+)?)$/.exec(o);
    if (m !== null && Number(m[1]) > 0) return { kind: 'line', max: Number(m[1]) };
  }
  for (const o of options) {
    const m = /^needSelection:(\d+)$/.exec(o);
    if (m !== null && Number(m[1]) > 0) return { kind: 'selection', max: Number(m[1]) };
  }
  const position = options.includes('needTargetPos');
  const enemy = options.includes('needTargetEnemyObject');
  const neutral = options.includes('needTargetNeutralObject');
  // FI-7 K2: an own-object button (`needTargetOwnObject:<ids>`) shows the cursor as an ally target; the sim's verdict then accepts only the caster's own objects of the listed templates
  const ally = options.includes('needTargetAllyObject') || ownTargetsOf(options) !== null;
  return position || enemy || neutral || ally ? { kind: 'target', position, enemy, neutral, ally } : { kind: 'none' };
}

/** The Strategy Center plan a button selects: `OPTION_ONE` Bombardment, `OPTION_TWO` Hold the Line, `OPTION_THREE` Search and Destroy (EA `ControlBarCommand.cpp`). */
export function battlePlanOf(options: readonly string[]): BattlePlanKind | null {
  if (options.includes('optionOne')) return 'bombardment';
  if (options.includes('optionTwo')) return 'holdTheLine';
  if (options.includes('optionThree')) return 'searchAndDestroy';
  return null;
}

export const PLAN_LABELS: Readonly<Record<BattlePlanKind, string>> = { bombardment: 'Bombardment', holdTheLine: 'Hold the Line', searchAndDestroy: 'Search and Destroy' };

/**
 * What the hack picker needs (Null Directive pilot P4), read by the sim worker from the selected host's `power.hackPower` module and its hackers: the categories to offer, the length rule,
 * the hackers inside right now, the cash share and the enemy players still in the game.
 */
export interface HackFacts {
  categories: string[];
  secondsPerHacker: number;
  maxSeconds: number;
  /** Hundredths of a percent of the target's money per second of the hack. */
  cashBasisPointsPerSecond: number;
  hackers: number;
  enemies: number[];
}

/** The hack the hackers inside would launch now: its length in seconds (capped) and the percent of the target's money a cash hack takes. */
export function hackNumbers(f: HackFacts): { seconds: number; cashPercent: number } {
  const seconds = Math.min(f.maxSeconds, f.hackers * f.secondsPerHacker);
  return { seconds, cashPercent: (f.cashBasisPointsPerSecond * seconds) / 100 };
}

/** The tooltip of the hack button: the length now, the cap, the cash share. */
export function hackTip(f: HackFacts): string {
  const { seconds, cashPercent } = hackNumbers(f);
  return `${f.hackers} hacker${f.hackers === 1 ? '' : 's'} inside: a ${seconds} s hack (at most ${f.maxSeconds} s). A cash hack takes ${cashPercent} percent of their money.`;
}

/** What the sim worker adds to a power button so the client needs no ruleset: the options, the power id and the targeting radius of its def. */
export interface PowerButtonFacts {
  /** Null Directive pilot P4: present on the hack button. */
  hack?: HackFacts;
  /** The special-power template id; null for a button that names none. */
  power: string | null;
  options: string[];
  /** `SpecialPowerDef.radiusCursorRadius`; 0 for a power without one. */
  radius: number;
  /** `SpecialPowerDef.power`: the module token of the power (the capture, the hacks ...), which the click rules read to tell a capture button from a strike; null when the button names no power. */
  mode?: string | null;
  /** `SpecialPowerDef.requiredScience`: the science the power needs before it can be used (a 2050 promotion card); null or absent when it needs none. */
  science?: string | null;
}

/** What a click on a power button does. */
export type PowerClick =
  | { kind: 'power'; power: string; target: TargetSpec; radius: number; shortcut: boolean; hack?: HackFacts }
  | { kind: 'battlePlan'; plan: BattlePlanKind };

/** The click of a `specialPower` / `specialPowerFromShortcut` button; `none` when the button names no power. */
export function powerClickFor(action: string, facts: Partial<PowerButtonFacts>): PowerClick | null {
  const options = facts.options ?? [];
  const plan = battlePlanOf(options);
  if (plan !== null && action === 'specialPower') return { kind: 'battlePlan', plan };
  if (facts.power === undefined || facts.power === null) return null;
  return { kind: 'power', power: facts.power, target: targetSpecOf(options), radius: facts.radius ?? 0, shortcut: action === 'specialPowerFromShortcut', ...(facts.hack === undefined ? {} : { hack: facts.hack }) };
}

/** "mm:ss" for a number of ticks (30 per second); never negative. */
export function mmss(ticks: number, perSecond = 30): string {
  const total = Math.max(0, Math.ceil(ticks / perSecond));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** How a power button shows its recharge: `percent` 0..100 of the best module, and the label under the cameo. */
export interface PowerReadout { percent: number; ready: boolean; label: string }

export function readoutOf(view: PowerView | undefined, tick: number): PowerReadout {
  if (view === undefined) return { percent: 0, ready: false, label: '' };
  const ready = !view.paused && view.readyTick <= tick;
  return { percent: ready ? 100 : Math.max(0, Math.min(100, view.percent)), ready, label: ready ? 'Ready' : view.paused ? '--:--' : mmss(view.readyTick - tick) };
}
