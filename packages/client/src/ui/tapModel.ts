// The 2050 Taps as the person sees them (FI-5d; docs/components/tap.md): the tag over each structure the person taps and over each own structure whose enemy Tap a detector found,
// the "Taps 2/3" readout, the cursor's words over a target, and the notices for `tapPlaced`, `tapDetected` and `tapEnded`. Pure: the sim worker's facts and events in, words out.
//
// Hidden information is the sim worker's (apps/game/src/sim/tapFacts.ts and the viewer filter): an enemy Tap no detector found is in no fact and no event, so nothing here can show it.
import type { SimEvent } from '@threat-command/sim';

export type TapEffect = 'shell' | 'siphon' | 'disable' | 'power';

/** The `taps` facts of the sim worker's `ui` message (apps/game/src/sim/protocol.ts `TapFacts`). */
export interface TapFactsView { mine: readonly number[]; marked: readonly number[]; count: number; limit: number; effect: TapEffect }

/** What a Tap does, in the tag over the tapped structure (one word, read at a glance over the battlefield). */
export const TAP_EFFECT_WORD: Readonly<Record<TapEffect, string>> = { shell: 'Shelling', siphon: 'Siphon', disable: 'Offline', power: 'Power' };

/** What the person's Tap does, as the notice says it. */
export const TAP_EFFECT_LINE: Readonly<Record<TapEffect, string>> = {
  shell: 'Your Command Hub shells it',
  siphon: 'It drips their cash to you',
  disable: 'It goes offline, then again after each cooldown',
  power: 'It feeds you part of its power',
};

/** What the defender does about a found Tap: any hacker, no upgrade, beside the building (docs/components/tap.md "Flush"). */
export const FLUSH_ADVICE = 'Send a hacker beside it to flush it out.';

export type TapMarkerKind = 'mine' | 'marked';

/** One tag over a structure: the person's own Tap, or an enemy Tap a detector of the person found. */
export interface TapMarker { building: number; kind: TapMarkerKind; label: string; title: string }

/** The tags to draw: the person's Taps (faction light) and the marked enemy Taps (warning). A structure is listed once per kind, ascending. */
export function tapMarkers(facts: TapFactsView | undefined): TapMarker[] {
  if (facts === undefined) return [];
  const word = TAP_EFFECT_WORD[facts.effect];
  const mine = facts.mine.map((building): TapMarker => ({ building, kind: 'mine', label: `Tap · ${word}`, title: `Your Tap. ${TAP_EFFECT_LINE[facts.effect]}.` }));
  const marked = facts.marked.map((building): TapMarker => ({ building, kind: 'marked', label: 'Tapped', title: `Enemy Tap inside. ${FLUSH_ADVICE}` }));
  return [...mine, ...marked];
}

/** The readout beside the clock: shown while the person holds a Tap. `full`: no Tap is left. */
export interface TapCounter { show: boolean; text: string; full: boolean; title: string }

export function tapCounter(facts: TapFactsView | undefined): TapCounter {
  if (facts === undefined || facts.count <= 0) return { show: false, text: '', full: false, title: '' };
  const full = facts.count >= facts.limit;
  return { show: true, text: `Taps ${facts.count}/${facts.limit}`, full, title: full ? `All ${facts.limit} Taps in use. One ends when its building dies or is flushed.` : `${facts.limit - facts.count} more Tap${facts.limit - facts.count === 1 ? '' : 's'} available.` };
}


/** The cursor's words over a Tap target: how many are left, or why not. */
export function tapCursorText(reason: string | null, facts: TapFactsView | undefined): string {
  if (reason === 'maxSimultaneous') return `Tap: all ${facts?.limit ?? 3} in use`;
  if (reason !== null) return 'Tap: not possible';
  if (facts === undefined) return 'Tap';
  const left = Math.max(0, facts.limit - facts.count);
  return `Tap (${left} of ${facts.limit} left)`;
}

/** Names the notices need: a structure's name from its id (the snapshot's template), a player's name. */
export interface TapNames { building(id: number): string; player(p: number): string }

/** A notice for one Tap event the person was told, or null. `tone`: `warn` for the defender's news, `info` otherwise. */
export interface TapNotice { text: string; ms: number; tone: 'info' | 'warn' }

export function tapNotice(e: SimEvent, viewer: number, facts: TapFactsView | undefined, n: TapNames): TapNotice | null {
  switch (e.type) {
    case 'tapPlaced':
      if (e.by !== viewer) return null;
      return { text: `Tap placed in ${n.building(e.building)}. ${facts === undefined ? '' : `${TAP_EFFECT_LINE[facts.effect]}.`}`.trim(), ms: 5000, tone: 'info' };
    case 'tapDetected':
      if (e.owner !== viewer) return null;
      return { text: `Enemy Tap found in your ${n.building(e.building)}. ${FLUSH_ADVICE}`, ms: 8000, tone: 'warn' };
    case 'tapEnded':
      if (e.by === viewer) {
        if (e.reason === 'flushed') return { text: `Your Tap in ${n.building(e.building)} was flushed out.`, ms: 5000, tone: 'warn' };
        if (e.reason === 'released') return { text: `Your hacker came out of ${n.building(e.building)}.`, ms: 4000, tone: 'info' };
        return { text: `Your Tap in ${n.building(e.building)} ended with the building.`, ms: 4000, tone: 'info' };
      }
      if (e.owner === viewer && e.reason === 'flushed') return { text: `Enemy Tap flushed from your ${n.building(e.building)}.`, ms: 5000, tone: 'info' };
      return null;
    default:
      return null;
  }
}
