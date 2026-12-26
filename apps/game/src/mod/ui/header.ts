// Forge's 52 px header (plan 7 items 11 to 14): breadcrumb, title, "N of M units", the accent "N modified" pill (or "Vanilla"), Undo, Redo, Reset all, and the
// primary button, which here is "Back to game" (where Forge has Export .big; export is its own screen). Reset all is solar.io's whole-game restore: it sits in the
// header on every screen, in the danger tone, so it is always one click away.
import type { Shell } from './shell';
import { SCREENS } from './shell';
import { btn, fill, h, iconBtn } from './dom';

export class Header {
  readonly el: HTMLElement;
  private readonly left: HTMLElement;
  private readonly undoBtn: HTMLButtonElement;
  private readonly redoBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;

  constructor(private readonly app: Shell) {
    const menu = iconBtn('menu', 'Menu', () => { app.ui.drawer = !app.ui.drawer; app.update(); }, 'md-iconbtn md-menu-btn', 'menu');
    menu.title = 'Show the sidebar: the screens and the factions';
    this.left = h('div', { class: 'md-head-left' });
    this.undoBtn = btn({ label: 'Undo', icon: 'undo', title: 'Undo the last change', aria: 'Undo', act: 'undo', labelCls: 'md-lbl-small', onClick: () => app.undo() });
    this.redoBtn = btn({ label: 'Redo', icon: 'redo', title: 'Redo the change you undid', aria: 'Redo', act: 'redo', labelCls: 'md-lbl-small', onClick: () => app.redo() });
    this.resetBtn = btn({ label: 'Reset all', icon: 'reset', cls: 'danger', act: 'reset-all', title: `Reset every unit of ${app.meta.label} to its default values`, onClick: () => void app.confirmResetAll() });
    this.undoBtn.dataset.key = 'Ctrl+Z';
    this.redoBtn.dataset.key = 'Ctrl+Y';
    const back = btn({ label: 'Back to game', icon: 'back', cls: 'primary', act: 'back-to-game', aria: 'Back to game', labelCls: 'md-lbl-small', title: `Back to ${app.meta.label}`, onClick: () => app.backToGame() });
    this.el = h('header', { class: 'md-header' },
      h('div', { style: 'display:flex;align-items:center;gap:6px;min-width:0' }, menu, this.left),
      h('div', { class: 'md-head-right' }, this.undoBtn, this.redoBtn, h('div', { class: 'md-divider' }), this.resetBtn, back));
  }

  update(): void {
    const { app } = this;
    const s = app.s;
    const screen = SCREENS.find((x) => x.id === app.ui.screen);
    const editor = app.ui.screen === 'editor';
    const f = app.ui.query.faction;
    const crumb = f.kind === 'all' ? 'workspace' : f.kind === 'side' ? app.sideLabel(f.side).toLowerCase() : 'general';
    const n = s.modifiedCount;
    fill(this.left,
      h('div', { class: 'md-crumb', text: `${editor ? crumb : 'workspace'} /` }),
      h('h1', { class: 'md-title', text: screen?.label ?? '' }),
      editor ? h('span', { class: 'md-shown', 'data-act': 'shown-count', text: `${app.shown.length} of ${s.rows.length} units` }) : null,
      s.active === null
        ? h('span', { class: 'md-vanilla-pill', title: 'The game plays no mod', text: 'Vanilla' })
        : n > 0 ? h('span', { class: 'md-modpill', 'data-act': 'modified-pill', title: `"${s.active.label}" changes ${n} ${n === 1 ? 'field' : 'fields'}` }, '● ', h('span', { text: String(n) }), h('span', { class: 'md-lbl', text: ' modified' })) : null);
    this.undoBtn.disabled = !s.canUndo;
    this.redoBtn.disabled = !s.canRedo;
    this.resetBtn.disabled = n === 0;
  }
}
