// The tuning stack (Milestone 7 WP-B, plan 9.2 and 9.5): the overlays the panel works on, in application order, with switch, enable,
// disable, reorder and Vanilla (the empty stack). The ACTIVE overlay is always the top layer, so the panel's edits apply last and are never
// shadowed by a lower preset. What the game runs is the stack last SENT (`overlay.apply` carries the whole desired stack), which the
// controller tracks separately so the panel can say "not in the game yet". Pure, no DOM; localStorage is a per-viewer convenience only
// (every access wrapped in try/catch, the panel works without it).

import { OVERLAY_SCHEMA } from '@threat-command/packs';
import type { OverlayV1 } from '@threat-command/packs';
import { newOverlay, slugId } from './model';

export interface StackLayer { overlay: OverlayV1; enabled: boolean }
/** Bottom to top. The top layer is the active overlay. */
export interface TuningStack { readonly layers: readonly StackLayer[] }

/** The empty stack, named for the game it is the stock of ("Vanilla 2050"). */
export const vanillaLabel = (game: string): string => `Vanilla ${game}`;
/** The HUD's short name for the empty stack (plan 9.5). */
export const VANILLA_HUD = 'Vanilla';

export const emptyStack = (): TuningStack => ({ layers: [] });

/** The overlays that apply, bottom to top: the enabled layers. */
export const effective = (s: TuningStack): OverlayV1[] => s.layers.filter((l) => l.enabled).map((l) => l.overlay);

/** The top layer (the one edits go into), or null for Vanilla. */
export const activeOf = (s: TuningStack): OverlayV1 | null => s.layers[s.layers.length - 1]?.overlay ?? null;

/** `Vanilla`, or the label of the top overlay that applies, with `+N` for the others under it. */
export function stackLabel(stack: readonly OverlayV1[]): string {
  const top = stack[stack.length - 1];
  if (top === undefined) return VANILLA_HUD;
  return stack.length > 1 ? `${top.label} +${stack.length - 1}` : top.label;
}

/** Two stacks are the same when their documents are (the order of the overlays counts). */
export const sameStack = (a: readonly OverlayV1[], b: readonly OverlayV1[]): boolean => a.length === b.length && JSON.stringify(a) === JSON.stringify(b);

/** Only `overlay` (a preset switch). */
export const switchTo = (overlay: OverlayV1): TuningStack => ({ layers: [{ overlay, enabled: true }] });

/** `overlay` on top (it becomes the active one); a layer with the same id moves rather than doubling (`duplicate-overlay`). */
export function push(s: TuningStack, overlay: OverlayV1): TuningStack {
  return { layers: [...s.layers.filter((l) => l.overlay.id !== overlay.id), { overlay, enabled: true }] };
}

export const remove = (s: TuningStack, id: string): TuningStack => ({ layers: s.layers.filter((l) => l.overlay.id !== id) });

export const setEnabled = (s: TuningStack, id: string, enabled: boolean): TuningStack => ({ layers: s.layers.map((l) => (l.overlay.id === id ? { ...l, enabled } : l)) });

/** Moves a layer up (+1, towards the top) or down (-1). The top layer is the active one, so moving changes which overlay edits go into. */
export function move(s: TuningStack, id: string, delta: 1 | -1): TuningStack {
  const i = s.layers.findIndex((l) => l.overlay.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= s.layers.length) return s;
  const layers = [...s.layers];
  [layers[i], layers[j]] = [layers[j] as StackLayer, layers[i] as StackLayer];
  return { layers };
}

/** Replaces the active (top) overlay after an edit, and enables it: an edit is meant to apply. */
export function replaceActive(s: TuningStack, overlay: OverlayV1): TuningStack {
  if (s.layers.length === 0) return { layers: [{ overlay, enabled: true }] };
  return { layers: [...s.layers.slice(0, -1), { overlay, enabled: true }] };
}

/** An id not used by the stack or the known presets: `base`, `base-2`, `base-3` ... */
export function freeId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const root = slugId(base) || 'tuning';
  if (!used.has(root)) return root;
  for (let n = 2; ; n++) { const id = `${root.slice(0, 60)}-${n}`; if (!used.has(id)) return id; }
}

/**
 * The panel's stack state: the working stack, the presets it knows (opened, saved, listed by the dev store), and the stack last sent to the
 * game. Every method that changes what the game should run returns the stack to send, which the panel hands to `overlay.apply` as is.
 */
export class StackController {
  stack: TuningStack = emptyStack();
  /** Known presets by id (the switch menu): opened files, saves, and the dev store's list. */
  readonly library = new Map<string, OverlayV1>();
  /** The stack last handed to `overlay.apply` (the game starts on the setup's stack: Vanilla unless the app says otherwise). */
  sent: readonly OverlayV1[] = [];

  /** `ruleset` is what a new overlay targets: the game's rules pack and the schema range of the ruleset the game runs. */
  constructor(private readonly ruleset: { pack: string; schema: string }) {}

  get active(): OverlayV1 | null { return activeOf(this.stack); }
  get working(): OverlayV1[] { return effective(this.stack); }
  /** The working stack differs from what the game runs. */
  get dirty(): boolean { return !sameStack(this.working, this.sent); }

  /** **Vanilla**: the empty stack, sent at once (plan 9.5). The presets stay in the library to switch back to. */
  vanilla(): OverlayV1[] {
    for (const l of this.stack.layers) this.library.set(l.overlay.id, l.overlay);
    this.stack = emptyStack();
    return this.send();
  }

  /** Switches to one preset (it becomes the whole stack) and returns the stack to send. */
  switchTo(id: string): OverlayV1[] {
    const o = this.library.get(id) ?? this.stack.layers.find((l) => l.overlay.id === id)?.overlay;
    if (!o) throw new RangeError(`no preset ${id}`);
    for (const l of this.stack.layers) this.library.set(l.overlay.id, l.overlay);
    this.stack = switchTo(o);
    return this.send();
  }

  /** The stack to send now (what Apply sends), recorded as sent. */
  send(): OverlayV1[] {
    const s = this.working;
    this.sent = s;
    return s;
  }

  /** A new empty overlay on top, active. */
  create(label = 'Untitled tuning'): OverlayV1 {
    const id = freeId(label, [...this.library.keys(), ...this.stack.layers.map((l) => l.overlay.id)]);
    const o = newOverlay(id, label, this.ruleset.pack, this.ruleset.schema);
    this.stack = push(this.stack, o);
    return o;
  }

  /** The overlay edits go into, made on first use (an edit on Vanilla starts a new overlay). */
  ensureActive(): OverlayV1 {
    return this.active ?? this.create();
  }

  /** Puts the edited active overlay back (it stays on top and is enabled). */
  setActive(overlay: OverlayV1): void {
    this.stack = replaceActive(this.stack, overlay);
  }

  /** An overlay opened from a file or the dev store: known from now on, and on top of the stack. */
  open(overlay: OverlayV1): void {
    this.library.set(overlay.id, overlay);
    this.stack = push(this.stack, overlay);
  }

  /** Renames the active overlay (Save as): a new id and label; the old id stays in the library under its old name. */
  renameActive(label: string): OverlayV1 {
    const a = this.active;
    if (!a) throw new RangeError('nothing to save: the stack is Vanilla');
    const taken = [...this.library.keys(), ...this.stack.layers.map((l) => l.overlay.id)].filter((id) => id !== a.id);
    const next: OverlayV1 = { ...a, id: freeId(label, taken), label: label.trim() || a.label };
    this.stack = { layers: [...this.stack.layers.slice(0, -1), { overlay: next, enabled: true }] };
    return next;
  }

  /** Records a saved overlay in the library. */
  remember(overlay: OverlayV1): void { this.library.set(overlay.id, overlay); }

  setEnabled(id: string, on: boolean): void { this.stack = setEnabled(this.stack, id, on); }
  move(id: string, delta: 1 | -1): void { this.stack = move(this.stack, id, delta); }
  remove(id: string): void {
    const l = this.stack.layers.find((x) => x.overlay.id === id);
    if (l) this.library.set(id, l.overlay);
    this.stack = remove(this.stack, id);
  }

  /** A new world started on `stack` (its setup's overlays): that is what the game runs now. */
  worldStarted(stack: readonly OverlayV1[]): void { this.sent = [...stack]; }
}

// ---------------------------------------------------------------------------------------------------------
// Per-viewer memory (a convenience: a private window, blocked storage or a thumbnail capture just starts empty)

export interface KeyValueStore { getItem(k: string): string | null; setItem(k: string, v: string): void }
const STACK_KEY = 'gen.tuning.stack/1';
const PAUSE_KEY = 'gen.tuning.pauseWhileTuning/1';

const looksLikeOverlay = (v: unknown): v is OverlayV1 =>
  typeof v === 'object' && v !== null && (v as OverlayV1).schema === OVERLAY_SCHEMA && typeof (v as OverlayV1).id === 'string' && Array.isArray((v as OverlayV1).patches);

export function saveLastStack(store: KeyValueStore | null, s: TuningStack): void {
  try { store?.setItem(STACK_KEY, JSON.stringify(s.layers)); } catch { /* storage unavailable: nothing to remember */ }
}

export function loadLastStack(store: KeyValueStore | null): TuningStack {
  try {
    const raw = store?.getItem(STACK_KEY);
    if (!raw) return emptyStack();
    const layers = JSON.parse(raw) as unknown;
    if (!Array.isArray(layers)) return emptyStack();
    return { layers: layers.filter((l): l is StackLayer => typeof l === 'object' && l !== null && looksLikeOverlay((l as StackLayer).overlay)).map((l) => ({ overlay: l.overlay, enabled: l.enabled !== false })) };
  } catch {
    return emptyStack();
  }
}

export function savePausePreference(store: KeyValueStore | null, on: boolean): void {
  try { store?.setItem(PAUSE_KEY, on ? '1' : '0'); } catch { /* ignore */ }
}

/** Default off (plan 9.1: opening the panel does not pause); the toggle is remembered. */
export function loadPausePreference(store: KeyValueStore | null): boolean {
  try { return store?.getItem(PAUSE_KEY) === '1'; } catch { return false; }
}
