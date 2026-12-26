// The editor's dialogs (MK-9): Save and Save as, the test-play setup, a yes / no question, and the keyboard shortcuts; and, during a test game, the menu Escape opens. One modal
// at a time, with focus kept inside it and Escape closing it.
import type { EditorState, TestPlayOptions } from '../api';
import type { UiContext } from './context';
import { button, h, segmented, tag } from './dom';
import { icon } from './icons';
import { saveModel } from './save';
import { shareView } from './share';
import type { ShareRun } from './share';
import type { SaveMode } from './save';
import { CASH_CHOICES, defaultTestPlay, DIFFICULTIES, optionsOf, setSide, setWho } from './testPlay';
import type { TestPlayForm, TestPlayMenu, Who } from './testPlay';

/** A modal: a scrim, a titled box, focus trapped inside, Escape and the close button call `onClose`. */
export class Modal {
  readonly el: HTMLElement;
  readonly box: HTMLElement;
  private readonly body = h('div', { class: 'ed-dialog__body' });
  private readonly foot = h('footer', { class: 'ed-dialog__foot' });
  private readonly title = h('h2', { class: 'ed-dialog__title' });
  private readonly titleId = `ed-dlg-${Math.random().toString(36).slice(2, 8)}`;
  private onClose: () => void = () => undefined;
  private restoreFocus: HTMLElement | null = null;

  constructor(cls = '') {
    this.title.id = this.titleId;
    this.box = h('div', { class: `ed-dialog ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': this.titleId },
      h('header', { class: 'ed-dialog__head' }, this.title, button({ kind: 'ghost', icon: 'close', title: 'Close (Esc)', act: 'dialog-close', onClick: () => this.onClose() })),
      this.body, this.foot);
    this.el = h('div', { class: 'ed-scrim', hidden: true }, this.box);
    this.el.addEventListener('pointerdown', (e) => { if (e.target === this.el) this.onClose(); });
    this.box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.onClose(); return; }
      if (e.key !== 'Tab') return;
      const f = [...this.box.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea, [tabindex="0"]')].filter((x) => x.offsetParent !== null);
      if (f.length === 0) return;
      const first = f[0] as HTMLElement;
      const last = f[f.length - 1] as HTMLElement;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  show(o: { title: string; body: Node[]; foot: Node[]; onClose: () => void; focus?: HTMLElement | null }): void {
    this.title.textContent = o.title;
    this.body.replaceChildren(...o.body);
    this.foot.replaceChildren(...o.foot);
    this.onClose = o.onClose;
    if (this.el.hidden) this.restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.el.hidden = false;
    requestAnimationFrame(() => (o.focus ?? this.box.querySelector<HTMLElement>('.ed-dialog__body input') ?? this.box.querySelector<HTMLElement>('.ed-btn--primary'))?.focus());
  }

  hide(): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.restoreFocus?.focus();
    this.restoreFocus = null;
  }

  get open(): boolean { return !this.el.hidden; }
}

/** Save and Save as. */
export function showSave(modal: Modal, ctx: UiContext, mode: SaveMode, close: () => void): void {
  const s = ctx.state();
  const asNew = mode === 'saveAs' || !s.persisted;
  const startTitle = mode === 'saveAs' && s.persisted ? `${s.title} copy` : s.title;
  const name = h('input', { type: 'text', class: 'ed-input', id: 'ed-save-title', value: startTitle, maxlength: 80, 'data-opt': 'saveAsTitle', autocomplete: 'off' });
  const author = h('input', { type: 'text', class: 'ed-input', id: 'ed-save-author', value: s.author, autocomplete: 'off' });
  const desc = h('textarea', { class: 'ed-input ed-input--area', id: 'ed-save-desc', rows: 2 });
  desc.value = s.description;
  const err = h('p', { class: 'ed-error', role: 'alert' });
  const warnBox = h('div', { class: 'ed-callouts' });
  const facts = h('dl', { class: 'ed-facts' });
  const go = button({ kind: 'primary', label: 'Save', act: 'save-confirm', onClick: () => void submit() });
  const update = (): void => {
    const m = saveModel(ctx.state(), asNew ? 'saveAs' : 'save', name.value);
    err.textContent = m.titleError ?? '';
    err.hidden = m.titleError === null;
    name.setAttribute('aria-invalid', String(m.titleError !== null));
    go.disabled = !m.canSave;
    (go.querySelector('.ed-btn__label') as HTMLElement).textContent = m.action;
    facts.replaceChildren(
      h('dt', { text: 'Identity' }), h('dd', {}, h('code', { class: 'ed-mono', text: m.identity }), h('p', { class: 'ed-hint', text: m.identityNote })),
      h('dt', { text: 'Map id' }), h('dd', {}, asNew ? h('span', { text: m.idLine }) : h('code', { class: 'ed-mono', text: m.idLine })),
      h('dt', { text: 'Where' }), h('dd', { text: m.where }));
    warnBox.replaceChildren(...[...(m.blocker === null ? [] : [m.blocker]), ...m.warnings].map((w) => h('div', { class: `ed-callout ed-callout--${w === m.blocker ? 'error' : 'warn'}` }, icon(w === m.blocker ? 'error' : 'warning', 16), h('span', { text: w }))));
  };
  name.addEventListener('input', update);
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') void submit(); });
  async function submit(): Promise<void> {
    const cur = ctx.state();
    const m = saveModel(cur, asNew ? 'saveAs' : 'save', name.value);
    if (!m.canSave) { update(); return; }
    go.disabled = true;
    const meta: { author?: string; description?: string } = {};
    if (author.value.trim() !== cur.author) meta.author = author.value.trim();
    if (desc.value.trim() !== cur.description) meta.description = desc.value.trim();
    if (Object.keys(meta).length > 0) ctx.api.command({ op: 'meta.set', args: meta });
    const title = name.value.trim();
    try {
      if (asNew) await ctx.api.saveAs(title);
      else { if (title !== cur.title) ctx.api.command({ op: 'meta.set', args: { title } }); await ctx.api.save(); }
      close();
      const after = ctx.state();
      ctx.toast(after.saveWarning ?? `Saved ${after.title}.`, after.saveWarning === null ? 'ok' : 'error');
    } catch (e) {
      go.disabled = false;
      err.hidden = false;
      err.textContent = e instanceof Error ? e.message : String(e);
    }
  }
  update();
  modal.show({
    title: asNew ? 'Save as a new map' : 'Save map',
    body: [
      h('div', { class: 'ed-field' }, h('label', { class: 'ed-field__label', for: 'ed-save-title', text: 'Name' }), name, err),
      h('div', { class: 'ed-field' }, h('label', { class: 'ed-field__label', for: 'ed-save-author', text: 'Author' }), author),
      h('div', { class: 'ed-field' }, h('label', { class: 'ed-field__label', for: 'ed-save-desc', text: 'Description' }), desc),
      facts, warnBox,
    ],
    foot: [button({ kind: 'default', label: 'Cancel', act: 'save-cancel', onClick: close }), go],
    onClose: close, focus: name,
  });
  requestAnimationFrame(() => name.select());
}

/** The test-play setup: who plays at each start and with which side, the AI's level and the starting cash. */
export function showTestPlay(modal: Modal, ctx: UiContext, prev: TestPlayForm | null, close: () => void, started: (f: TestPlayForm, o: TestPlayOptions) => void): void {
  const s = ctx.state();
  let form = defaultTestPlay(s, prev);
  const rows = h('div', { class: 'ed-slots', role: 'table', 'aria-label': 'Starts' });
  const summary = h('p', { class: 'ed-slots__summary', role: 'status' });
  const problems = h('div', { class: 'ed-callouts' });
  const go = button({ kind: 'primary', icon: 'play', label: 'Start test game', act: 'test-play', onClick: () => void start() });
  const sides = s.testPlaySides;
  const render = (): void => {
    rows.replaceChildren(h('div', { class: 'ed-slots__row ed-slots__row--head', role: 'row' }, h('span', { role: 'columnheader', text: 'Start' }), h('span', { role: 'columnheader', text: 'Who plays' }), h('span', { role: 'columnheader', text: 'Side' })),
      ...form.slots.map((slot) => {
        const who = segmented<Who>({ name: `who-${slot.start}`, label: `Who plays start ${slot.start}`, value: slot.who, attr: 'data-slot-who',
          options: [{ value: 'you', label: 'You' }, { value: 'ai', label: 'AI' }, { value: 'off', label: 'Empty' }], onChange: (v) => { form = setWho(form, slot.start, v); render(); } });
        const side = segmented({ name: `side-${slot.start}`, label: `Side at start ${slot.start}`, value: slot.side, attr: 'data-slot-side',
          options: sides.map((x) => ({ value: x.id, label: x.label.replace(/^Test side /, 'Side '), title: x.label })), onChange: (v) => { form = setSide(form, slot.start, v); render(); } });
        if (slot.who === 'off') side.el.setAttribute('data-off', '');
        return h('div', { class: 'ed-slots__row', role: 'row', 'data-slot': slot.start },
          h('span', { role: 'cell' }, h('span', { class: 'ed-badge', style: `--c: var(--ed-3d-player-${slot.start})`, text: String(slot.start) })), h('span', { role: 'cell' }, who.el), h('span', { role: 'cell' }, side.el));
      }));
    const r = optionsOf(form);
    summary.textContent = r.ok ? r.summary : r.reason;
    summary.dataset['tone'] = r.ok ? 'ok' : 'error';
    const errs = ctx.state().validation?.errors ?? [];
    problems.replaceChildren(...(errs.length === 0 ? [] : [h('div', { class: 'ed-callout ed-callout--error' }, icon('error', 16),
      h('span', { text: `This map has ${errs.length} ${errs.length === 1 ? 'problem' : 'problems'} and cannot be played yet: ${errs[0]?.message ?? ''}` }))]));
    go.disabled = !r.ok;
  };
  const diff = segmented({ name: 'difficulty', label: 'AI level', value: form.difficulty, options: DIFFICULTIES.map((d) => ({ value: d.id, label: d.label })), onChange: (v) => { form = { ...form, difficulty: v }; diff.set(v); } });
  const cash = segmented({ name: 'cash', label: 'Starting cash', value: form.cash, options: CASH_CHOICES.map((c) => ({ value: c, label: c.toLocaleString('en-US') })), onChange: (v) => { form = { ...form, cash: v }; cash.set(v); } });
  async function start(): Promise<void> {
    const r = optionsOf(form);
    if (!r.ok) return;
    go.disabled = true;
    (go.querySelector('.ed-btn__label') as HTMLElement).textContent = 'Checking the map…';
    close();
    started(form, r.options);
  }
  render();
  modal.show({
    title: 'Test-play',
    body: [
      h('p', { class: 'ed-dialog__lead', text: 'A quick check of this map as it is now, with two plain test armies. During the game, Escape opens the menu with Return to editor. To play it with the 2050 factions, use Play in a skirmish.' }),
      rows, summary,
      h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'AI level' }), diff.el),
      h('div', { class: 'ed-field' }, h('div', { class: 'ed-field__label', text: 'Starting cash' }), cash.el),
      h('p', { class: 'ed-hint', text: 'Sides here are the two test armies; the 2050 factions play from the skirmish setup.' }),
      problems,
    ],
    foot: [button({ kind: 'default', label: 'Cancel', act: 'test-play-cancel', onClick: close }), button({ kind: 'default', icon: 'play', label: 'Play in a skirmish', act: 'play-skirmish', onClick: () => { close(); ctx.playInSkirmish(); } }), go],
    onClose: close, focus: go,
  });
}

/**
 * The outcome of an import, a restore or a backup: a line that says it in words, then one row per map with an outline tag and, when refused, the reason. Returns a function
 * that shows a newer state of the same run: the dialog is live while the maps are being checked.
 */
export function showShareReport(modal: Modal, first: ShareRun, titleOf: (ref: string) => string | null, close: () => void): (run: ShareRun) => void {
  const lead = h('div', { class: 'ed-share__lead', role: 'status' });
  const list = h('ul', { class: 'ed-share__list', 'aria-label': 'Maps' });
  const done = button({ kind: 'primary', label: 'Done', act: 'share-done', title: 'Close this list', onClick: close });
  const render = (run: ShareRun): void => {
    const v = shareView(run, titleOf);
    lead.dataset['tone'] = v.tone;
    lead.replaceChildren(v.tone === 'running' ? h('span', { class: 'ed-spinner', 'aria-hidden': 'true' }) : icon(v.tone === 'ok' ? 'ok' : v.tone === 'warn' ? 'warning' : 'error', 18), h('span', { text: v.lead }));
    list.hidden = v.rows.length === 0;
    list.replaceChildren(...v.rows.map((r) => h('li', { class: 'ed-share__row', 'data-result': r.tag.text.toLowerCase().replace(/ /g, '-') },
      h('div', { class: 'ed-share__what' },
        h('span', { class: 'ed-share__name', text: r.name, title: r.name }),
        r.sub === '' ? null : h('span', { class: 'ed-share__file', text: r.sub }),
        r.detail === '' ? null : h('p', { class: 'ed-share__detail', text: r.detail }),
        r.tech === '' ? null : h('details', { class: 'ed-details ed-share__tech' }, h('summary', { class: 'ed-details__summary' }, icon('chevronRight', 14), 'Details'), h('p', { text: r.tech }))),
      tag(r.tag.text, r.tag.tone))));
    (done.querySelector('.ed-btn__label') as HTMLElement).textContent = run.running ? 'Hide' : 'Done';
    done.title = run.running ? 'Close this list; the maps go on being checked, and a message says how it went' : 'Close this list';
  };
  render(first);
  modal.show({ title: shareView(first, titleOf).title, body: [lead, list], foot: [done], onClose: close, focus: done });
  return render;
}

/** A yes / no question. */
export function showConfirm(modal: Modal, o: { title: string; body: string; yes: string; no?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (v: boolean): void => { modal.hide(); resolve(v); };
    const yes = button({ kind: o.danger === true ? 'danger' : 'primary', label: o.yes, act: 'confirm-yes', onClick: () => done(true) });
    modal.show({ title: o.title, body: [h('p', { class: 'ed-dialog__lead', text: o.body })], foot: [button({ kind: 'default', label: o.no ?? 'Cancel', act: 'confirm-no', onClick: () => done(false) }), yes], onClose: () => done(false), focus: yes });
  });
}

const KEYS: readonly [string, string][] = [
  ['V', 'Select'], ['1 to 6', 'Terrain, Paint, Objects, Roads and water, Players and supplies, AI (again: next tool)'],
  ['[ and ]', 'Brush size'], ['W A S D or arrows', 'Move the camera'], ['Q and E', 'Turn the camera'], ['Wheel', 'Zoom'], ['Right drag', 'Turn the camera'], ['Middle drag', 'Move the camera'],
  ['G', 'Grid'], ['O', 'Next overlay'], ['Enter or double-click', 'Finish a line or area'], ['Esc', 'Cancel what is being drawn, clear the selection'], ['Delete', 'Delete the selection'],
  ['Ctrl+Z', 'Undo'], ['Ctrl+Shift+Z', 'Redo'], ['Ctrl+S', 'Save'], ['Ctrl+Shift+S', 'Save as'], ['Ctrl+Enter', 'Test-play'], ['?', 'This list'],
];

export function showShortcuts(modal: Modal, close: () => void): void {
  modal.show({
    title: 'Keyboard shortcuts',
    body: [h('dl', { class: 'ed-keys' }, ...KEYS.flatMap(([k, v]) => [h('dt', {}, ...k.split(/( or | and | to )/).map((p) => (/^( or | and | to )$/.test(p) ? p : h('kbd', { text: p })))), h('dd', { text: v })]))],
    foot: [button({ kind: 'primary', label: 'Done', act: 'shortcuts-close', onClick: close })],
    onClose: close,
  });
}

/** During a test game: a small line that says how to get the menu, and the menu itself. */
export class TestPlayChrome {
  readonly el: HTMLElement;
  private readonly chip: HTMLElement;
  private readonly menuEl: HTMLElement;
  private readonly info = h('p', { class: 'ed-playmenu__info' });

  constructor(private readonly menu: TestPlayMenu, private readonly ctx: UiContext) {
    this.chip = h('button', { type: 'button', class: 'ed-playchip', 'data-act': 'test-play-menu', title: 'Open the test-play menu (Esc)' }, icon('pause', 16), h('span', { text: 'Test game' }), h('kbd', { text: 'Esc' }));
    this.chip.addEventListener('click', () => this.menu.key('Escape', true));
    const box = h('div', { class: 'ed-dialog ed-playmenu', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Test game paused' },
      h('h2', { class: 'ed-dialog__title', text: 'Test game paused' }), this.info,
      h('div', { class: 'ed-playmenu__actions' },
        button({ kind: 'primary', icon: 'play', label: 'Resume', act: 'test-resume', onClick: () => this.menu.resume() }),
        button({ kind: 'default', icon: 'restore', label: 'Restart test game', act: 'test-restart', onClick: () => ctx.run(this.menu.restart(), 'Restarting the test game') }),
        button({ kind: 'default', icon: 'door', label: 'Return to editor', act: 'return-editor', onClick: () => this.menu.returnToEditor() })));
    this.menuEl = h('div', { class: 'ed-scrim ed-scrim--game', hidden: true }, box);
    this.el = h('div', { class: 'ed-play', hidden: true }, this.chip, this.menuEl);
    menu.onChange(() => this.render(ctx.state()));
  }

  render(s: EditorState): void {
    this.el.hidden = !s.testPlay.active;
    const open = s.testPlay.active && this.menu.open;
    if (open && this.menuEl.hidden) requestAnimationFrame(() => this.menuEl.querySelector<HTMLElement>('[data-act="test-resume"]')?.focus());
    this.menuEl.hidden = !open;
    this.info.textContent = `${s.title}, identity ${s.testPlay.logicHash?.slice(0, 12) ?? ''}. The editor comes back as you left it.`;
  }
}
