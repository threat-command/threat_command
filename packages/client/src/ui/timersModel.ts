// The superweapon timer list as data (Milestone 6b plan 7, decision M6b-S3): the public timers of every player (own and enemy) with the mm:ss to ready. Pure: the
// `publicTimers` of each snapshot player block in, rows out. A power whose module is ready reads "Ready" (the structure is up and charged).
import { localName } from '../content/ids';
import type { DominationView, PowerView } from '@threat-command/sim';
import { mmss } from './powerModel';

export interface TimerRow {
  player: number;
  own: boolean;
  power: string;
  source: number;
  label: string;
  /** "mm:ss", "Ready", or, while the timer is paused, the "mm:ss" it is frozen at. */
  text: string;
  ready: boolean;
  paused: boolean;
  /** The pause is a brown-out (`PowerView.unpowered`), as opposed to EMP, hack or subdue. */
  unpowered: boolean;
  /** Why a paused row does not count down: "No power" or "Disabled"; null while it runs. */
  note: string | null;
  /** 0..100. */
  percent: number;
  /** Ticks to ready; 0 when ready, Infinity while paused (a paused row sorts after every running one). */
  remaining: number;
}

/** Rows ordered ready-soonest first, then by player and source id. `players` is indexed by player (index 0 is neutral); `labelOf` is the power's display name. */
export function buildTimers(players: readonly { publicTimers: readonly PowerView[] }[], tick: number, local: number, labelOf: (power: string) => string): TimerRow[] {
  const rows: TimerRow[] = [];
  players.forEach((p, player) => {
    for (const t of p.publicTimers) {
      const ready = !t.paused && t.readyTick <= tick;
      const remaining = ready ? 0 : t.paused ? Number.POSITIVE_INFINITY : t.readyTick - tick;
      const unpowered = t.paused && t.unpowered;
      // a paused module's `readyTick` moves on with the clock, so `readyTick - tick` is the time it is frozen at
      rows.push({
        player, own: player === local, power: t.power, source: t.source, label: labelOf(t.power),
        text: ready ? 'Ready' : mmss(t.paused ? Math.max(0, t.readyTick - tick) : remaining), ready, paused: t.paused, unpowered, note: !t.paused ? null : unpowered ? 'No power' : 'Disabled',
        percent: ready ? 100 : Math.max(0, Math.min(100, t.percent)), remaining,
      });
    }
  });
  return rows.sort((a, b) => a.remaining - b.remaining || a.player - b.player || a.source - b.source);
}

/** The countdown list's name for a power: the string `GUI:<special power template name>` (EA `InGameUI::drawSuperweaponTimers`); null when the install has none. `power` is the ruleset id (`pk.SuperweaponNeutronMissile`). */
export function superweaponName(power: string, lookup: (key: string) => string | null): string | null {
  return lookup(`GUI:${localName(power)}`);
}

/** What the HUD says when the no-rush window ends. */
export const NO_RUSH_OVER_TEXT = 'No-rush time is over';

/**
 * The no-rush countdown (game setup "No rush", `World.noRushTicks`): the time left as "m:ss" while the AI players are held back, or null when there is no window or it is over. Pure.
 * The sim's window is `tick < noRushTicks`, so the last tick of it shows "0:01".
 */
export function noRushLeft(tick: number, noRushTicks: number | null | undefined): { text: string; remaining: number } | null {
  if (noRushTicks === null || noRushTicks === undefined || tick >= noRushTicks) return null;
  const remaining = noRushTicks - tick;
  const total = Math.ceil(remaining / 30);
  return { text: `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`, remaining };
}

/**
 * The domination countdown (ways to win, `VictoryService.domination`): the time left of a running hold as "m:ss", rounded up as `noRushLeft` is, and whether the local player's side
 * holds the ground (`ours`: the local player is one of the holding side, or, with `friend`, any of them is the local player's ally: a person already out still has a side). Null with
 * no hold. A hold wins on its `endsAt` tick, so the step before it shows "0:01" and the HUD never reads "0:00" while the game goes on. Pure.
 */
export function dominationLeft(tick: number, view: DominationView | null | undefined, local: number, friend?: (player: number) => boolean): { text: string; remaining: number; ours: boolean; progress: number } | null {
  if (view === null || view === undefined) return null;
  const remaining = Math.max(0, view.endsAt - tick);
  const total = Math.ceil(remaining / 30);
  const span = view.endsAt - view.since;
  // how far the hold has run, 0 at its start to 1 on its last tick: the rule under the HUD row
  const progress = span <= 0 ? 1 : Math.max(0, Math.min(1, (tick - view.since) / span));
  return { text: `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`, remaining, ours: holdIsOurs(view, local, friend), progress };
}

const holdIsOurs = (view: DominationView, local: number, friend?: (player: number) => boolean): boolean => view.side.includes(local) || (friend !== undefined && view.side.some(friend));

/** What the HUD says when a hold starts and when it breaks (ways to win, Domination). `hold` is the hold's length in ticks, said as "m:ss". */
export function dominationNotice(kind: 'start' | 'break', ours: boolean, hold = 0): string {
  const total = Math.ceil(hold / 30);
  const time = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  if (kind === 'break') return ours ? 'Your hold is broken: the clock resets.' : 'The enemy\'s hold is broken.';
  return ours ? `Your side holds every objective. Keep them for ${time} to win.` : `The enemy holds every objective. Take one back within ${time}.`;
}

/** What the HUD remembers of the hold between looks: its start tick and whose it is. `undefined` before the first look, so a game loaded mid-hold does not announce it. */
export type HoldSeen = { since: number; ours: boolean } | null | undefined;

/**
 * Whether a domination hold started or broke since the HUD last looked: the line to say (`dominationNotice`), or null, and what to remember next. The first look only remembers; a hold
 * that ends because the game is over (`over`) did not break. A hold that passes to an ally keeps its start tick, so it is the same hold and says nothing. Pure.
 */
export function dominationChange(seen: HoldSeen, view: DominationView | null | undefined, local: number, over: boolean, friend?: (player: number) => boolean): { seen: HoldSeen; notice: string | null } {
  if (view === null || view === undefined) {
    return { seen: null, notice: seen === undefined || seen === null || over ? null : dominationNotice('break', seen.ours) };
  }
  const now = { since: view.since, ours: holdIsOurs(view, local, friend) };
  if (seen === undefined || over) return { seen: now, notice: null };
  if (seen !== null && seen.since === now.since && seen.ours === now.ours) return { seen, notice: null };
  return { seen: now, notice: dominationNotice('start', now.ours, view.endsAt - view.since) };
}
