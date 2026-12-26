// Options → Keys (2050 review step 6, K6): every action the 2050 key table binds, grouped as the keymap groups them, with its keys as caps. Click a cap, press the new key.
// A key the browser or the game keeps is refused with the reason; a key another action has asks first, then swaps; a numbered family (control groups, camera views) is a
// table. The layout (WASD or the arrow keys) replaces the old "WASD camera" switch. Edits are held until Accept, as on the Options screen; Reset puts the layout's defaults back.
//
// The lists come from the keymap (`@threat-command/client/input/keyEdit`), never a copy, so an action added to the table shows here with no edit. While a key is being
// captured every press is the screen's: a window listener registered before the in-game bar's takes it before the bar, the game or the quick-save keys can.
import { ACTIONS, chordLabel } from '@threat-command/client/input/keymap';
import type { Action, Chord, Keymap } from '@threat-command/client/input/keymap';
import {
  changedActions, chordFromEvent, chordsOverlap, defaultChordsOf, draftFrom, draftKeymap, keySections, layoutLine, proposeKey, resetKeys, withDefault, withKey, withLayout, withSwap, withoutKey,
} from '@threat-command/client/input/keyEdit';
import type { KeyDraft, KeyProposal, KeySection } from '@threat-command/client/input/keyEdit';
import { button, h, segmented } from '../dom';
import type { Child } from '../dom';
import { keysEl } from '../helpView';

/** What the screen needs of the game: the keys in force, and Accept. */
export interface KeysPort {
  /** The layout (the WASD camera) and the player's own keys as stored (`gen.settings.keys.2050`). */
  read(): { wasd: boolean; overrides: Readonly<Record<string, readonly string[]>> };
  /** Keeps both and puts them in force (the next key press uses them). */
  write(wasd: boolean, overrides: Readonly<Record<string, readonly string[]>>): void;
}

const GAME = '2050';
type Conflict = Extract<KeyProposal, { kind: 'conflict' }>;
interface At { readonly action: Action; readonly index: number }
type Prompt = { kind: 'listen'; at: At; refused: string | null } | { kind: 'conflict'; at: At; p: Conflict };

const labelOf = (a: Action): string => ACTIONS[a].label;

/** A key cap's content: the modifiers a step quieter than the key. */
function capText(c: Chord): Child[] {
  const mods = [c.ctrl ? 'Ctrl' : null, c.shift === true ? 'Shift' : null, c.alt === true ? 'Alt' : null].filter((m): m is string => m !== null);
  const key = chordLabel({ key: c.key, ctrl: false, shift: false });
  return [mods.length === 0 ? null : h('span', { class: 'sh-keycap__mod', text: `${mods.join('+')}+` }), key];
}

export class KeysScreen {
  readonly el: HTMLElement;
  isOpen = false;
  private draft: KeyDraft = { wasd: true, overrides: {} };
  private prompt: Prompt | null = null;
  /** A sentence about the last change (a swap, a layout that dropped a key), shown in the foot until the next one. */
  private note = '';
  /** The player's changes a layout switch dropped, put back if the other layout is picked again (while the screen is open). */
  private parked: Record<string, readonly string[]> = {};
  private sections: KeySection[] = [];
  private onDone: (accepted: boolean) => void = () => undefined;
  /** The sections flow in columns inside `body`, which scrolls (columns on a scroller of fixed height would overflow sideways). */
  private readonly cols = h('div', { class: 'sh-kmap__cols' });
  private readonly body = h('div', { class: 'sh-kmap__body' }, this.cols);
  private readonly lead = h('p', { class: 'sh-kmap__lead' });
  private readonly status = h('p', { class: 'sh-kmap__status', id: 'sh-keys-status', 'aria-live': 'polite' });
  private readonly layout: { el: HTMLElement; set(v: string): void };

  constructor(private readonly port: KeysPort, private readonly dev: boolean = import.meta.env.DEV) {
    this.layout = segmented({ name: 'keys-layout', label: 'Layout', value: 'wasd', options: [
      { value: 'wasd', label: 'WASD', title: 'W, A, S and D scroll the map; the commands take other letters' },
      { value: 'arrows', label: 'Arrow keys', title: 'The arrow keys scroll the map; every letter is free for commands' }], onChange: (v) => this.pickLayout(v === 'wasd') });
    const reset = button({ label: 'Reset keys', kind: 'ghost', icon: 'restore', act: 'keys-reset', title: 'Put every key of this layout back to its default', onClick: () => this.reset() });
    const cancel = button({ label: 'Cancel', act: 'keys-cancel', title: 'Close and keep the keys as they were', key: 'Esc', onClick: () => this.close(false) });
    const accept = button({ label: 'Accept', kind: 'primary', act: 'keys-accept', title: 'Use these keys and close', onClick: () => this.close(true) });
    this.el = h('div', { class: 'sh-kmap', id: 'sh-keys', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-keys-title' },
      h('div', { class: 'sh-kmap__panel' },
        h('header', { class: 'sh-kmap__head' },
          h('div', { class: 'sh-kmap__titles' }, h('div', { class: 'sh-kicker', text: 'Options' }), h('h1', { class: 'sh-title', id: 'sh-keys-title', text: 'Keys' })),
          h('div', { class: 'sh-kmap__layout' }, h('span', { class: 'sh-label', text: 'Layout' }), this.layout.el)),
        this.lead,
        this.body,
        h('footer', { class: 'sh-kmap__foot' }, reset, this.status, cancel, accept)));
    // registered now, not at open, so it runs before the in-game bar's listener (made later, at mount); none where there is no window (the screen tests without one)
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKey, { capture: true });
      window.addEventListener('keyup', this.onKeyUp, { capture: true });
    }
  }

  /** Opens on the keys in force. `onDone(accepted)` runs when it closes. */
  open(onDone: (accepted: boolean) => void): void {
    const now = this.port.read();
    this.draft = draftFrom(GAME, now.wasd, now.overrides, this.dev);
    this.sections = keySections(GAME, this.dev);
    this.prompt = null;
    this.note = '';
    this.parked = {};
    this.onDone = onDone;
    this.isOpen = true;
    this.el.hidden = false;
    this.paint();
    this.body.scrollTop = 0;
    (this.el.querySelector('.sh-keycap') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  /** Accept keeps the draft and puts it in force; Cancel drops it. */
  close(accept: boolean): void {
    if (!this.isOpen) return;
    if (accept) this.port.write(this.draft.wasd, this.draft.overrides);
    this.isOpen = false;
    this.prompt = null;
    this.el.hidden = true;
    this.onDone(accept);
  }

  /** The draft as the screen holds it (QA and tests). */
  get current(): KeyDraft { return this.draft; }
  /** Whether a key is being captured (QA). */
  get listening(): boolean { return this.prompt?.kind === 'listen'; }

  // ── keys

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.isOpen) return;
    const p = this.prompt;
    if (p?.kind === 'listen') {
      // the press is the new key: nothing else (the game, the bar, the browser's own use of it where the page may stop it) sees it
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.key === 'Escape' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) { this.cancelPrompt(); return; }
      const c = chordFromEvent(e);
      if (c !== null) this.pressed(p.at, c);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (p !== null) this.cancelPrompt(); else this.close(false);
      return;
    }
    // Tab, Enter and Space work the screen (their default actions); the game never sees a key while it is open
    e.stopImmediatePropagation();
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (this.isOpen && this.prompt?.kind === 'listen') { e.preventDefault(); e.stopImmediatePropagation(); }
  };

  private listen(at: At): void {
    this.prompt = { kind: 'listen', at, refused: null };
    this.note = '';
    this.paint(`${at.action}:${at.index}`);
  }

  private cancelPrompt(): void {
    const at = this.prompt?.at;
    this.prompt = null;
    this.paint(at === undefined ? null : `${at.action}:${at.index}`);
  }

  private pressed(at: At, c: Chord): void {
    const p = proposeKey(GAME, this.draft, at.action, at.index, c, this.dev);
    const name = labelOf(at.action);
    switch (p.kind) {
      case 'refused':
        this.prompt = { kind: 'listen', at, refused: `${p.reason}, so the game cannot use it. Press another key.` };
        this.paint(`${at.action}:${at.index}`);
        return;
      case 'same':
        this.prompt = null;
        this.note = `${name} is already on ${chordLabel(c)}.`;
        break;
      case 'set':
        this.draft = withKey(GAME, this.draft, at.action, at.index, p.chord, this.dev);
        this.unpark(at.action);
        this.prompt = null;
        this.note = `${name} is now ${chordLabel(p.chord)}.`;
        break;
      case 'conflict':
        this.prompt = { kind: 'conflict', at, p };
        this.paint('keys-swap');
        return;
    }
    this.paint(`${at.action}:${Math.min(at.index, (this.keymap().bindings[at.action]?.length ?? 1) - 1)}`);
  }

  private swap(at: At, p: Conflict): void {
    this.draft = withSwap(GAME, this.draft, at.action, at.index, p, this.dev);
    this.unpark(at.action, p.other);
    this.prompt = null;
    this.note = p.giveBack === null
      ? `${labelOf(at.action)} is now ${chordLabel(p.chord)}; ${labelOf(p.other)} has no key there any more.`
      : `${labelOf(at.action)} is now ${chordLabel(p.chord)} and ${labelOf(p.other)} is ${chordLabel(p.giveBack)}.`;
    this.paint(`${at.action}:${at.index}`);
  }

  private remove(at: At): void {
    this.draft = withoutKey(GAME, this.draft, at.action, at.index, this.dev);
    this.unpark(at.action);
    this.prompt = null;
    const left = this.keymap().bindings[at.action]?.length ?? 0;
    this.note = left === 0 ? `${labelOf(at.action)} has no key now.` : `Removed a key of ${labelOf(at.action)}.`;
    this.paint(`${at.action}:0`);
  }

  private toDefault(at: At): void {
    const r = withDefault(GAME, this.draft, at.action, this.dev);
    this.draft = r.draft;
    this.unpark(at.action, ...r.displaced);
    this.prompt = null;
    const keys = defaultChordsOf(GAME, this.draft, at.action, this.dev).map(chordLabel).join(' or ');
    this.note = `${labelOf(at.action)} is back on ${keys || 'no key'}${r.displaced.length === 0 ? '' : `; ${r.displaced.map(labelOf).join(' and ')} gave it up`}.`;
    this.paint(`${at.action}:0`);
  }

  private pickLayout(wasd: boolean): void {
    if (wasd === this.draft.wasd) return;
    const r = withLayout(GAME, this.draft, wasd, this.dev, this.parked);
    this.draft = r.draft;
    this.parked = r.parked;
    this.prompt = null;
    const lost = [...new Set(r.dropped.map((d) => d.action))].filter((a): a is Action => a in ACTIONS).map(labelOf);
    const back = r.restored.map(labelOf);
    this.note = [
      lost.length === 0 ? '' : `${lost.join(' and ')} ${lost.length === 1 ? 'is' : 'are'} on the default here: your key clashes with this layout.`,
      back.length === 0 ? '' : `${back.join(' and ')} ${back.length === 1 ? 'has' : 'have'} your key again.`,
    ].filter(Boolean).join(' ');
    this.paint(null);
  }

  private unpark(...actions: Action[]): void {
    for (const a of actions) delete this.parked[a];
  }

  private reset(): void {
    this.draft = resetKeys(this.draft);
    this.parked = {};
    this.prompt = null;
    this.note = `Every key is back on the ${this.draft.wasd ? 'WASD' : 'arrow keys'} default.`;
    this.paint(null);
  }

  private keymap(): Keymap { return draftKeymap(GAME, this.draft, this.dev).keymap; }

  // ── drawing

  /** Draws the draft; `focus` is the cap (`action:index`) or action (`data-act`) that takes the focus after. */
  private paint(focus: string | null = null): void {
    const km = this.keymap();
    const changed = changedActions(GAME, this.draft, this.dev);
    this.layout.set(this.draft.wasd ? 'wasd' : 'arrows');
    this.lead.replaceChildren(keysEl(layoutLine(GAME, this.draft.wasd, this.dev)));
    const clash = this.prompt?.kind === 'conflict' ? this.prompt.p : null;
    this.cols.replaceChildren(...this.sections.map((s) => h('section', { class: 'sh-kmap__sec', 'data-cat': s.category },
      h('h2', { class: 'sh-section-title', text: s.title }),
      s.rows.length === 0 ? null : h('ul', { class: 'sh-kmap__rows' }, ...s.rows.map((r) => this.rowEl(km, r.action, r.label, changed, clash))),
      ...s.matrices.map((m) => h('div', { class: 'sh-kmap__grid', role: 'table', 'aria-label': s.title, style: `--cols:${m.columns.length}` },
        h('div', { class: 'sh-kmap__gh', role: 'row' }, h('span', { role: 'columnheader' }), ...m.columns.map((c) => h('span', { class: 'sh-label', role: 'columnheader', text: c }))),
        ...m.rows.flatMap((row) => this.gridRow(km, row.label, row.actions, m.columns, changed, clash)))))));
    const n = changed.size;
    this.status.textContent = this.note !== '' ? this.note
      : this.prompt !== null ? ''
      : n === 0 ? 'Click a key to change it. Command buttons take the letters no action uses.'
      : `${n} ${n === 1 ? 'action is' : 'actions are'} on your own keys, marked in orange.`;
    if (focus !== null) (this.el.querySelector(`[data-cap="${focus}"], [data-act="${focus}"]`) as HTMLElement | null)?.focus({ preventScroll: false });
  }

  private rowEl(km: Keymap, a: Action, label: string, changed: ReadonlySet<Action>, clash: Conflict | null): HTMLElement {
    const at = this.prompt?.at.action === a ? this.prompt : null;
    const li = h('li', { class: 'sh-kmap__row', 'data-action': a }, h('span', { class: 'sh-kmap__label', text: label }), this.capsEl(km, a, label, changed.has(a), clash));
    if (at !== null) { li.dataset.state = at.kind; li.append(this.promptEl(km, at, changed.has(a))); }
    return li;
  }

  /** A table row: its label, then one cell per column; the prompt of a key being changed in it follows across the whole width. */
  private gridRow(km: Keymap, label: string, actions: readonly Action[], columns: readonly string[], changed: ReadonlySet<Action>, clash: Conflict | null): HTMLElement[] {
    const at = this.prompt !== null && actions.includes(this.prompt.at.action) ? this.prompt : null;
    const row = h('div', { class: 'sh-kmap__gr', role: 'row' },
      h('span', { class: 'sh-kmap__glabel', role: 'rowheader', text: label }),
      ...actions.map((a, i) => h('span', { class: 'sh-kmap__cell', role: 'cell', 'data-action': a, 'data-col': columns[i] ?? '' }, this.capsEl(km, a, labelOf(a), changed.has(a), clash))));
    if (at === null) return [row];
    row.dataset.state = at.kind;
    return [row, this.promptEl(km, at, changed.has(at.at.action))];
  }

  /** An action's caps; while a conflict is asked about, the other action's clashing cap is marked. */
  private capsEl(km: Keymap, a: Action, label: string, changed: boolean, clash: Conflict | null): HTMLElement {
    const chords = km.bindings[a] ?? [];
    // the orange edge goes on the keys the player chose; an action that only lost a key has all its caps marked
    const defaults = changed ? defaultChordsOf(GAME, this.draft, a, this.dev) : [];
    const own = chords.map((c) => changed && !defaults.some((d) => chordsOverlap(c, d)));
    const mark = (i: number): boolean => changed && (own.some(Boolean) ? own[i] === true : true);
    const listening = this.prompt?.kind === 'listen' || this.prompt?.kind === 'conflict' ? this.prompt.at : null;
    const wrap = h('span', { class: 'sh-kmap__caps' });
    const cap = (i: number, c: Chord | null, add = false): HTMLButtonElement => {
      const live = listening !== null && listening.action === a && listening.index === i;
      const cls = ['sh-keycap', c !== null && mark(i) ? 'sh-keycap--changed' : '', c === null && !add ? 'sh-keycap--none' : '', add ? 'sh-keycap--add' : '', live ? 'sh-keycap--listen' : '', clash !== null && clash.other === a && c !== null && chordsOverlap(c, clash.chord) ? 'sh-keycap--clash' : ''].filter(Boolean).join(' ');
      const said = c === null ? (add ? `${label}: add another key` : `${label}: no key. Set one`) : `${label}: ${chordLabel(c)}${mark(i) ? ', changed' : ''}. Change it`;
      const pressed = live && this.prompt?.kind === 'conflict' ? this.prompt.p.chord : null;
      const kids: Child[] = pressed !== null ? capText(pressed) : live ? ['Press a key'] : c === null ? [add ? '+' : 'No key'] : capText(c);
      const tip = c === null ? (add ? `${label}: add a second key` : `${label} has no key: click to set one`) : `${label}: click to change this key`;
      return h('button', { type: 'button', class: cls, 'data-cap': `${a}:${i}`, 'aria-label': said, title: tip, 'data-key': c === null ? undefined : chordLabel(c), onclick: () => this.listen({ action: a, index: i }) }, ...kids);
    };
    chords.forEach((c, i) => wrap.append(cap(i, c)));
    if (chords.length === 0) wrap.append(cap(0, null));
    else if (chords.length < 2) wrap.append(cap(chords.length, null, true));
    return wrap;
  }

  /** The line under a key being changed: what to do, why a key was refused, or the swap a conflict asks about. */
  private promptEl(km: Keymap, p: Prompt, changed: boolean): HTMLElement {
    const a = p.at.action;
    const name = labelOf(a);
    const cancel = button({ label: 'Cancel', kind: 'ghost', act: 'keys-prompt-cancel', title: `Keep ${name}'s key as it is`, key: 'Esc', onClick: () => this.cancelPrompt() });
    cancel.append(h('kbd', { text: 'Esc' }));
    if (p.kind === 'conflict') {
      const other = labelOf(p.p.other);
      const take = button({ label: p.p.giveBack === null ? 'Take the key' : 'Swap keys', kind: 'primary', act: 'keys-swap',
        title: p.p.giveBack === null ? `${name} takes ${chordLabel(p.p.chord)}; ${other} is left without it` : `${name} takes ${chordLabel(p.p.chord)} and ${other} takes ${chordLabel(p.p.giveBack)}`, onClick: () => this.swap(p.at, p.p) });
      const again = button({ label: 'Another key', act: 'keys-again', title: `Press a different key for ${name}`, onClick: () => this.listen(p.at) });
      return h('div', { class: 'sh-kmap__prompt', 'data-kind': 'conflict', role: 'alert' },
        h('p', { class: 'sh-kmap__ask sh-kmap__ask--warn' }, keysEl(chordLabel(p.p.chord)), ` is already ${other}'s key.`),
        h('p', { class: 'sh-kmap__sub' }, p.p.giveBack === null ? `Take it for ${name}, and ${other} is left without it.` : `Swap them: ${name} takes it and ${other} takes `, p.p.giveBack === null ? null : keysEl(chordLabel(p.p.giveBack)), p.p.giveBack === null ? null : '.'),
        h('div', { class: 'sh-kmap__acts' }, take, again, cancel));
    }
    const has = p.at.index < (km.bindings[a]?.length ?? 0);
    const defaults = defaultChordsOf(GAME, this.draft, a, this.dev);
    const acts: HTMLElement[] = [];
    if (has) acts.push(button({ label: 'Remove key', kind: 'ghost', icon: 'trash', act: 'keys-remove', title: `Take this key away from ${name}`, onClick: () => this.remove(p.at) }));
    if (changed) {
      const back = button({ label: 'Default', kind: 'ghost', icon: 'restore', act: 'keys-default', title: `Put ${name} back on its default key`, onClick: () => this.toDefault(p.at) });
      if (defaults.length > 0) back.append(keysEl(defaults.map(chordLabel).join(' or ')));
      acts.push(back);
    }
    acts.push(cancel);
    return h('div', { class: 'sh-kmap__prompt', 'data-kind': p.refused === null ? 'listen' : 'refused', role: p.refused === null ? 'status' : 'alert' },
      h('p', { class: `sh-kmap__ask${p.refused === null ? '' : ' sh-kmap__ask--err'}` }, p.refused ?? `Press the new key for ${name}.`),
      h('div', { class: 'sh-kmap__acts' }, ...acts));
  }
}
