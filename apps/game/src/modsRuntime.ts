// The game's half of the mod app (docs/plans/mod-app.md 3.6): which mods a game starts with, the mod app's saves (shown, never applied to a running game), and the dialog when a saved mod no longer applies.
// Everything here is pure or takes its store and channel as arguments, so `modsStart.test.ts` drives it with in-memory fakes. The App (`app.ts`) owns the wiring.
import type { OverlayV1 } from '@threat-command/packs';
import { DevModStore } from '@threat-command/client/mods/devModStore';
import { IdbModStore } from '@threat-command/client/mods/idbModStore';
import { activeProfile } from '@threat-command/client/mods/modState';
import { startStack } from '@threat-command/client/mods/startStack';
import { LayeredModStore } from '@threat-command/client/mods/store';
import type { ModStore } from '@threat-command/client/mods/store';
import { sameStack } from '@threat-command/client/tuning/presets';
import type { ModsInGame, ModsStatus } from './modsStatus';

/** The BroadcastChannel the mod app posts `{ game, rev }` on after each save. */
export const MODS_CHANNEL = 'gen.mods';

/** `?mods=off`: the page starts every game on stock content and applies nothing live (QA and the comparison with a mod). */
export const modsOff = (search: string): boolean => new URLSearchParams(search).get('mods') === 'off';

/** The store the page and the mod app both construct, so they always agree on where to read (dev store when the service keeps mods, else this browser). */
export const newModStore = (): ModStore => new LayeredModStore(new DevModStore(), new IdbModStore());

export type ModsRead =
  | { ok: true; stack: OverlayV1[]; /** the active mod's label, null for Vanilla */ label: string | null; changes: number; rev: number }
  | { ok: false; label: string | null; message: string; rev: number };

/**
 * What the game should start with for `game`, whose ruleset pack is `rulesPack` (the content set's `layout.rules`). No stored mods, a Vanilla `active`, and a store this browser cannot
 * open are all the empty stack. A stored document that cannot be read, an `active` that names no profile, and a profile made for another game's pack are `ok: false` with the reason:
 * the game does not start on them silently, it asks the player (`showRefuseDialog`).
 */
export async function readMods(store: ModStore, game: string, rulesPack: string): Promise<ModsRead> {
  if (!(await store.available().catch(() => false))) return { ok: true, stack: [], label: null, changes: 0, rev: 0 };
  let state;
  try {
    state = await store.load(game);
  } catch (e) {
    return { ok: false, label: null, message: e instanceof Error ? e.message : String(e), rev: 0 };
  }
  const rev = state?.rev ?? 0;
  const s = startStack(state, rulesPack);
  if (!s.ok) {
    const label = state === null ? null : (activeProfile(state)?.overlay.label ?? state.active);
    return { ok: false, label, message: s.message, rev };
  }
  const changes = s.stack.reduce((n, o) => n + o.patches.length, 0);
  return { ok: true, stack: s.stack, label: s.label, changes, rev };
}

/** The options screens' status from the last read (null: not read yet, which reads as Vanilla). */
export function statusOf(read: ModsRead | null, game: string, off: boolean, restartNeeded: boolean): ModsStatus {
  if (off) return { game, off: true, mod: null, changes: 0, restartNeeded: false, problem: null };
  if (read === null) return { game, off: false, mod: null, changes: 0, restartNeeded: false, problem: null };
  if (!read.ok) return { game, off: false, mod: read.label, changes: 0, restartNeeded: false, problem: read.message };
  return { game, off: false, mod: read.label, changes: read.changes, restartNeeded, problem: null };
}

/**
 * What the running game plays, for the HUD's mod chip: the label and patches of the stack in force (its top overlay), and whether the saved mod differs from it, which means the
 * next game plays the saved one (a mod edit never changes a running game). Only a real skirmish that took the saved mod at its
 * start compares (`tracksSaved`): a scenario or a QA scene shows what it runs and says nothing about the next game.
 */
export function modsInGameOf(inForce: readonly OverlayV1[], read: ModsRead | null, o: { tracksSaved: boolean }): ModsInGame {
  const top = inForce[inForce.length - 1];
  const changes = inForce.reduce((n, ov) => n + ov.patches.length, 0);
  const differs = read !== null && read.ok && !sameStack(read.stack, inForce);
  return { label: top?.label ?? null, changes, nextGame: o.tracksSaved && differs };
}

/**
 * True when a mod changes the game: the stack it started on has a patch, or a load's log applies one live (a tuning change made before the save).
 */
export function isModded(start: readonly OverlayV1[], log: readonly { command: { type: string; stack?: readonly OverlayV1[] } }[] = []): boolean {
  const patched = (stack: readonly OverlayV1[]): boolean => stack.some((o) => o.patches.length > 0);
  return patched(start) || log.some((c) => c.command.type === 'overlay.apply' && patched(c.command.stack ?? []));
}

/** The toast when the mod app saves while a game runs: a mod edit never changes a running game (solar.io, 2026-11-15), it plays from the next game start. */
export const MOD_NEXT_GAME_TOAST = 'Mod saved. It applies from the next game.';

/**
 * What a running real skirmish says when the mod app saves (the game itself is never touched): null when the saved mod is what the game already plays, the refusal text when the saved
 * mod cannot be read, else the next-game toast.
 */
export function modsSavedNotice(read: ModsRead, inForce: readonly OverlayV1[]): string | null {
  if (!read.ok) return `Mod saved, but it does not apply: ${read.message}`;
  return sameStack(read.stack, inForce) ? null : MOD_NEXT_GAME_TOAST;
}

/** The dialog text when a mod no longer applies. */
export const refuseText = (label: string | null, message: string): string =>
  `Your mod${label === null ? '' : ` "${label}"`} no longer applies: ${message}`;

/** What the first lines of a sim refusal ("the overlays do not apply:\n<issues>") say, for the dialog: the first issues, at most two lines. */
export function firstIssues(error: string): string {
  const lines = error.split('\n').map((l) => l.trim()).filter((l) => l !== '');
  const body = /^the overlays do not apply:?$/i.test(lines[0] ?? '') ? lines.slice(1) : lines;
  const head = body.slice(0, 2).join('; ');
  return body.length > 2 ? `${head}; and ${body.length - 2} more` : head;
}

/** The part of a sim error that marks a mod the sim refused at the start. */
export const isOverlayRefusal = (error: unknown): boolean => error instanceof Error && /the overlays do not apply/.test(error.message);

/** The minimal channel surface: a real `BroadcastChannel` and a test fake both have it. */
export interface ChannelLike {
  onmessage: ((e: { data: unknown }) => void) | null;
  close(): void;
}

/**
 * Hears the mod app's saves for `game`: `onSaved(rev)` runs for a message `{ game, rev }` of this game whose `rev` is newer than the last one heard (a reload of the same revision
 * is not a change). Returns the stop function. Without BroadcastChannel (an old browser) it does nothing.
 */
export function listenForMods(game: string, onSaved: (rev: number) => void, open: () => ChannelLike | null = () => (typeof BroadcastChannel === 'undefined' ? null : (new BroadcastChannel(MODS_CHANNEL) as ChannelLike))): () => void {
  const ch = open();
  if (ch === null) return () => undefined;
  let last = -1;
  ch.onmessage = (e) => {
    const d = e.data as { game?: unknown; rev?: unknown } | null;
    if (typeof d !== 'object' || d === null || d.game !== game || typeof d.rev !== 'number' || !Number.isFinite(d.rev) || d.rev <= last) return;
    last = d.rev;
    onSaved(d.rev);
  };
  return () => { ch.onmessage = null; ch.close(); };
}

export type RefuseChoice = 'vanilla' | 'open';

/**
 * "Your mod '<label>' no longer applies: <issues>" with Start Vanilla and Open mod app. Resolves with the player's choice; the dialog is removed first. Plain DOM with inline styles, so it
 * needs no stylesheet and looks the same over either game's shell.
 */
export function showRefuseDialog(parent: HTMLElement, o: { label: string | null; message: string }): Promise<RefuseChoice> {
  return new Promise((resolve) => {
    const doc = parent.ownerDocument ?? document;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text?: string): HTMLElementTagNameMap[K] => {
      const e = doc.createElement(tag);
      e.style.cssText = css;
      if (text !== undefined) e.textContent = text;
      return e;
    };
    const scrim = el('div', 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;background:rgba(6,8,12,0.72);font:14px/1.45 system-ui,sans-serif;color:#e8edf3');
    scrim.id = 'mods-refused';
    scrim.setAttribute('role', 'alertdialog');
    scrim.setAttribute('aria-modal', 'true');
    scrim.setAttribute('aria-labelledby', 'mods-refused-title');
    const box = el('div', 'width:min(520px,calc(100vw - 32px));padding:22px 24px;border:1px solid #3b4656;border-radius:10px;background:#141a22;box-shadow:0 18px 60px rgba(0,0,0,0.6)');
    const title = el('h2', 'margin:0 0 8px;font-size:17px;font-weight:650', 'Your mod no longer applies');
    title.id = 'mods-refused-title';
    const body = el('p', 'margin:0 0 18px;color:#c3ccd8;overflow-wrap:anywhere', refuseText(o.label, o.message));
    const row = el('div', 'display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap');
    const done = (c: RefuseChoice): void => { scrim.remove(); resolve(c); };
    const btn = (label: string, act: string, primary: boolean, c: RefuseChoice): HTMLButtonElement => {
      const b = el('button', `height:34px;padding:0 16px;border-radius:7px;font:inherit;font-weight:650;cursor:pointer;border:1px solid ${primary ? '#e0a23a' : '#3b4656'};background:${primary ? '#e0a23a' : '#1c2430'};color:${primary ? '#1a1205' : '#e8edf3'}`, label);
      b.type = 'button';
      b.dataset.act = act;
      b.addEventListener('click', () => done(c));
      return b;
    };
    const open = btn('Open mod app', 'mods-open', false, 'open');
    const vanilla = btn('Start Vanilla', 'mods-vanilla', true, 'vanilla');
    row.append(open, vanilla);
    box.append(title, body, row);
    scrim.append(box);
    parent.append(scrim);
    vanilla.focus();
  });
}
