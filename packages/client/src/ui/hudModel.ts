// The readouts of the HUD as data: money, the power bar, rank stars and the radar panel. Pure; all of it comes from the player block of
// the snapshot (the sim's integers), none of it is computed from game rules here.
import type { PlayerBlock } from '@threat-command/sim';

/** `$10,000`. */
export function formatMoney(n: number): string {
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(Math.trunc(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

export interface PowerReadout {
  production: number;
  consumption: number;
  /** 0..1 of the bar that is filled: consumption against the larger of the two, so a surplus leaves the bar partly empty. */
  fill: number;
  /** Where the production mark sits, 0..1 of the bar. */
  productionMark: number;
  /** `brownOut` is the sim's flag (production below consumption), not recomputed here. */
  state: 'ok' | 'brownOut' | 'none';
  text: string;
  /** The tier of a tiered brown-out (the Null Directive's power upkeep), 0 for everyone else. */
  tier: number;
  /** The words for the tier ("Brownout 2: units fire slower"), '' at tier 0. */
  tierNote: string;
}

/** The words of each brown-out tier of a faction with `brownoutTiers` (docs/components/power-upkeep.md), indexed by tier. */
export const BROWNOUT_TIER_NOTES: readonly string[] = ['', 'Brownout 1: production slows', 'Brownout 2: units fire slower', 'Brownout 3: defences offline'];
export const brownoutTierNote = (tier: number | undefined): string => BROWNOUT_TIER_NOTES[tier ?? 0] ?? '';

/**
 * The notice for a hack (`hackIncoming`, told only to the two players in it), or null when the viewer is neither. A cash hack shuts nothing down: the money is gone the moment it lands, so the
 * notice says what was taken (`moved`: the viewer's own `moneyChanged` with reason `hack` of the same tick) and never a time.
 */
export function hackNote(
  e: { by: number; target: number; category: string; durationTicks: number },
  viewer: number, label: string, targetName: string, moved: number,
): { text: string; ms: number } | null {
  if (e.category === 'cash') {
    const sum = `$${Math.trunc(Math.abs(moved)).toLocaleString('en-US')}`;
    if (e.target === viewer) return { text: moved === 0 ? 'Cash hack: they broke in and found nothing to take' : `Cash hack: ${sum} stolen from you`, ms: 6000 };
    if (e.by === viewer) return { text: moved === 0 ? `Hack on ${targetName}: no cash to take` : `Hack on ${targetName}: ${sum} taken`, ms: 5000 };
    return null;
  }
  const secs = Math.round((e.durationTicks / 30) * 10) / 10;
  if (e.target === viewer) return { text: `Incoming hack: ${label.toLowerCase()} offline for ${secs} s`, ms: 6000 };
  if (e.by === viewer) return { text: `Hack launched on ${targetName}: ${label.toLowerCase()}, ${secs} s`, ms: 4000 };
  return null;
}

/**
 * The notice for the Null Directive's Blackout (`blackoutStarted` / `blackoutEnded`, docs/components/blackout.md), or null when the viewer is not in it. A victim is told for as long as the cut lasts
 * (the sim's own `durationTicks`, never a client timer) and again when the power returns; the launcher is told it went out, and when it ended.
 */
export function blackoutNote(
  e: { type: string; by?: number; target?: number; victims?: readonly number[]; durationTicks?: number },
  viewer: number,
): { text: string; ms: number } | null {
  if (e.type === 'blackoutStarted') {
    const ms = Math.round(((e.durationTicks ?? 0) / 30) * 1000);
    const secs = Math.round((((e.durationTicks ?? 0) / 30) * 10)) / 10;
    if (e.victims?.includes(viewer) === true) return { text: `Blackout: your power is cut for ${secs} s (defences, production and radar are off)`, ms };
    if (e.by === viewer) return { text: `Blackout launched: enemy power cut for ${secs} s`, ms: Math.max(ms, 3000) };
    return null;
  }
  if (e.type === 'blackoutEnded') {
    if (e.target === viewer) return { text: 'Power restored: systems back online', ms: 3000 };
    // one line for every victim: their cuts end together, and a mission's script player has no name to say
    if (e.by === viewer) return { text: 'Your Blackout ended: enemy power is back', ms: 2500 };
  }
  return null;
}

/** What the 2050 game says when one of the viewer's gatherers takes the last box of a dock (solar.io: three Ferries sat idle for minutes and nothing said why), else null. */
export const dockExhaustedNote = (stock: number, gathererOwner: number | undefined, viewer: number): string | null =>
  stock === 0 && gathererOwner === viewer ? 'Supply dock exhausted: gatherers go on to the next one in reach' : null;

export function powerReadout(p: Pick<PlayerBlock, 'energyProduction' | 'energyConsumption' | 'brownOut'> & { brownoutTier?: number }): PowerReadout {
  const { energyProduction: production, energyConsumption: consumption } = p;
  const scale = Math.max(production, consumption, 1);
  const state = p.brownOut ? 'brownOut' : production === 0 && consumption === 0 ? 'none' : 'ok';
  return {
    production, consumption, fill: Math.min(1, consumption / scale), productionMark: Math.min(1, production / scale), state,
    text: `${consumption} / ${production}`, tier: p.brownoutTier ?? 0, tierNote: brownoutTierNote(p.brownoutTier),
  };
}

/** Rank 1..5 as filled stars out of 5. */
export function rankStars(rank: number): { filled: number; total: number } {
  return { filled: Math.max(0, Math.min(5, Math.trunc(rank))), total: 5 };
}

/** The radar panel is dark without a radar (the sim's `radar` flag already accounts for a brown-out). */
export const radarPanelState = (p: Pick<PlayerBlock, 'radar'>): 'on' | 'off' => (p.radar ? 'on' : 'off');

/**
 * The radar plate's words. Zero Hour's radar goes offline while the player is underpowered (solar.io, 2026-10-24: "RADAR OFFLINE" with power 3/0 was faithful, but the plate
 * must say why), so a dark radar of a browned-out player reads "RADAR OFFLINE - LOW POWER"; one that is dark with power fine has no radar building standing.
 */
export function radarLabel(p: Pick<PlayerBlock, 'radar' | 'brownOut'>): string {
  if (p.radar) return 'RADAR ONLINE';
  return p.brownOut ? 'RADAR OFFLINE \u2014 LOW POWER' : 'RADAR OFFLINE';
}

/**
 * The HUD's one-line message. A message may carry a `tag`: `clearToast(state, tag)` removes it only while it is still the one on screen, so the hint of a mode
 * ("Placing ...") goes when the mode ends and never takes a later message (a refusal, a promotion) down with it.
 */
export interface ToastState { text: string; tag: string | null }
export const NO_TOAST: ToastState = { text: '', tag: null };
export const sayToast = (text: string, tag: string | null = null): ToastState => (text === '' ? NO_TOAST : { text, tag });
export const clearToast = (state: ToastState, tag: string): ToastState => (state.tag === tag ? NO_TOAST : state);
