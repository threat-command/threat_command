// The editor's frame (MK-9): the top bar (the map, undo and redo, save, test-play, the menu), the view bar over the 3D view (overlays, grid, AI paths, symmetry), the overlay
// legend, and the status line (what just happened, and the ground under the cursor).
import type { SymmetryMode } from '@threat-command/mapkit';
import type { OverlayMode } from '@threat-command/client/editor/overlayColors';
import type { EditorState } from '../api';
import type { UiContext } from './context';
import { button, h, Sections, segmented, setPressed, showMenu, tag } from './dom';
import type { MenuItem } from './dom';
import { sizeLabel } from './library';
import { typeName } from './palette';

export const OVERLAYS: readonly { value: OverlayMode; label: string; title: string }[] = [
  { value: 'none', label: 'Off', title: 'No overlay' },
  { value: 'passability', label: 'Pathing', title: 'Where units cannot drive: cliffs and painted blocks' },
  { value: 'buildability', label: 'Building', title: 'Where structures cannot stand' },
  { value: 'fairness', label: 'Fairness', title: 'Which start each place is nearest to' },
];

const SYMMETRY: readonly { value: SymmetryMode | null; label: string }[] = [
  { value: null, label: 'Off' }, { value: 'mirror-x', label: 'Mirror left and right' }, { value: 'mirror-y', label: 'Mirror top and bottom' }, { value: 'rotate-180', label: 'Turn half way round' },
];

export interface ShellActions {
  library(): void;
  generate(): void;
  save(): void;
  saveAs(): void;
  revert(): void;
  testPlay(): void;
  shortcuts(): void;
  setTheme(t: 'field' | 'paper'): void;
}

export class TopBar {
  readonly el: HTMLElement;
  private readonly title = h('h1', { class: 'ed-top__title', id: 'editor-title' });
  private readonly sub = h('div', { class: 'ed-top__sub' });
  private readonly undo: HTMLButtonElement;
  private readonly redo: HTMLButtonElement;
  private readonly editGroup: HTMLElement;
  private readonly maps: HTMLButtonElement;
  private readonly sections = new Sections();

  constructor(private readonly ctx: UiContext, private readonly act: ShellActions) {
    this.undo = button({ kind: 'ghost', icon: 'undo', title: 'Undo (Ctrl+Z)', act: 'undo', onClick: () => ctx.api.undo() });
    this.redo = button({ kind: 'ghost', icon: 'redo', title: 'Redo (Ctrl+Shift+Z)', act: 'redo', onClick: () => ctx.api.redo() });
    const more = button({ kind: 'ghost', icon: 'more', title: 'More', act: 'menu', attrs: { 'aria-haspopup': 'menu' }, onClick: (e) => this.menu(e.currentTarget as HTMLElement) });
    const saveMore = button({ kind: 'default', icon: 'chevronDown', title: 'Save as, revert', act: 'save-menu', attrs: { 'aria-haspopup': 'menu', class: 'ed-btn ed-btn--default ed-btn--icon ed-split__more' }, onClick: (e) => showMenu(e.currentTarget as HTMLElement, [
      { label: 'Save as a new map…', icon: 'copy', act: 'save-as', onSelect: () => act.saveAs() },
      { label: 'Revert to the last save', icon: 'revert', act: 'revert', onSelect: () => act.revert(), disabled: !ctx.state().dirty, reason: 'No changes since it was opened or saved' },
    ], { align: 'end', label: 'Save' }) });
    this.editGroup = h('div', { class: 'ed-top__right' },
      h('div', { class: 'ed-split' }, button({ kind: 'default', icon: 'save', label: 'Save', title: 'Save (Ctrl+S)', act: 'save', onClick: () => act.save() }), saveMore),
      button({ kind: 'primary', icon: 'play', label: 'Test-play', title: 'Play this map against the AI', act: 'test-play-setup', onClick: () => act.testPlay() }),
      more);
    this.maps = button({ kind: 'default', icon: 'library', label: 'Maps', title: 'Your maps, the core maps and drafts', act: 'library', onClick: () => act.library() });
    this.el = h('header', { class: 'ed-top' },
      h('div', { class: 'ed-top__left' },
        this.maps,
        h('div', { class: 'ed-top__map' }, this.title, this.sub)),
      h('div', { class: 'ed-top__mid' }, this.undo, this.redo),
      this.editGroup);
  }

  private menu(anchor: HTMLElement): void {
    const theme = this.ctx.ui.theme;
    const items: MenuItem[] = [
      { label: 'Generate a new map…', icon: 'generate', act: 'generate', onSelect: () => this.act.generate() },
      { label: 'Map library', icon: 'library', act: 'library', onSelect: () => this.act.library() },
      { label: 'Play in a skirmish (2050 factions)…', icon: 'play', act: 'play-skirmish', onSelect: () => this.ctx.playInSkirmish() },
      { separator: true, label: '' },
      { label: 'Field theme (dark)', icon: 'moon', act: 'theme-field', checked: theme === 'field', onSelect: () => this.act.setTheme('field') },
      { label: 'Paper theme (light)', icon: 'sun', act: 'theme-paper', checked: theme === 'paper', onSelect: () => this.act.setTheme('paper') },
      { separator: true, label: '' },
      { label: 'Keyboard shortcuts', icon: 'keyboard', act: 'shortcuts', onSelect: () => this.act.shortcuts() },
      { label: 'Main menu', icon: 'revert', act: 'main-menu', onSelect: () => this.ctx.mainMenu() },
      { label: 'Change game', icon: 'door', act: 'change-game', onSelect: () => this.ctx.changeGame() },
    ];
    showMenu(anchor, items, { align: 'end', label: 'Editor menu' });
  }

  render(s: EditorState): void {
    const gen = this.ctx.ui.screen === 'generate';
    // while generating, the sheet's own footer holds Cancel and Use this map, and the library waits until the sheet is closed
    this.editGroup.hidden = gen;
    this.maps.disabled = gen;
    this.undo.hidden = gen;
    this.redo.hidden = gen;
    this.undo.disabled = !s.canUndo;
    this.redo.disabled = !s.canRedo;
    this.undo.title = s.canUndo ? `Undo (Ctrl+Z), ${s.undoDepth} ${s.undoDepth === 1 ? 'step' : 'steps'} back available` : 'Nothing to undo';
    this.sections.when('title', JSON.stringify([gen, s.title, s.dirty, s.persisted, s.players.length, s.sizeClass]), () => {
      this.title.textContent = gen ? 'Generate a map' : s.title;
      const state = gen ? tag('Preview', 'info') : !s.persisted ? tag('Not saved', 'warn') : s.dirty ? tag('Unsaved changes', 'warn') : tag('Saved', 'ok');
      state.id = 'editor-dirty';
      this.sub.replaceChildren(state, h('span', { text: `${s.players.length} ${s.players.length === 1 ? 'player' : 'players'} · ${sizeLabel(s.sizeClass)}` }));
    });
  }
}

export class ViewBar {
  readonly el: HTMLElement;
  readonly legend = h('div', { class: 'ed-legend', 'aria-live': 'polite' });
  private readonly overlay: { set(v: OverlayMode): void };
  private readonly grid: HTMLButtonElement;
  private readonly ai: HTMLButtonElement;
  private readonly lanes: HTMLButtonElement;
  private readonly sym: HTMLButtonElement;
  private readonly sections = new Sections();

  constructor(private readonly ctx: UiContext, private readonly syncAi: () => void) {
    const ov = segmented({ name: 'overlay', label: 'Overlay', attr: 'data-overlay', value: 'none' as OverlayMode, options: OVERLAYS.map((o) => ({ value: o.value, label: o.label, title: o.title })), onChange: (v) => ctx.api.setOverlay(v) });
    this.overlay = ov;
    this.grid = button({ kind: 'ghost', icon: 'grid', label: 'Grid', title: 'Grid lines every 100 units (G)', act: 'grid', size: 'sm', onClick: () => ctx.api.setGrid(!ctx.state().grid) });
    this.ai = button({ kind: 'ghost', icon: 'path', label: 'AI paths', title: 'The routes the AI attacks along', act: 'show-ai', size: 'sm', onClick: () => { ctx.setUi({ aiPaths: !ctx.ui.aiPaths }); syncAi(); } });
    this.lanes = button({ kind: 'ghost', icon: 'lane', label: 'Lanes', title: 'The lanes the AI data is built from', act: 'show-lanes', size: 'sm', onClick: () => { ctx.setUi({ aiLanes: !ctx.ui.aiLanes }); syncAi(); } });
    this.sym = button({ kind: 'ghost', icon: 'symmetry', label: 'Symmetry', title: 'Mirror guides, and copying one half of the map onto the other', act: 'symmetry-menu', size: 'sm', attrs: { 'aria-haspopup': 'menu' }, onClick: (e) => this.symmetryMenu(e.currentTarget as HTMLElement) });
    this.el = h('div', { class: 'ed-viewbar', role: 'toolbar', 'aria-label': 'View' }, h('span', { class: 'ed-viewbar__label', text: 'Overlay' }), ov.el, h('span', { class: 'ed-viewbar__sep' }), this.grid, this.ai, this.lanes, this.sym);
  }

  private symmetryMenu(anchor: HTMLElement): void {
    const cur = this.ctx.state().symmetry;
    showMenu(anchor, [
      ...SYMMETRY.map((m) => ({ label: m.label, act: `sym-${m.value ?? 'off'}`, checked: cur === m.value, onSelect: () => this.ctx.api.setSymmetry(m.value) })),
      { separator: true, label: '' },
      {
        label: 'Copy this half onto the other', icon: 'copy' as const, act: 'apply-symmetry', disabled: cur === null, reason: 'Choose a mirror first',
        onSelect: () => { if (cur === null) return; const r = this.ctx.api.command({ op: 'map.symmetry', args: { mode: cur } }); if (!r.ok) this.ctx.toast(r.message, 'error'); else this.ctx.toast('Copied. Ctrl+Z undoes it.', 'ok'); },
      },
    ], { label: 'Symmetry' });
  }

  render(s: EditorState): void {
    this.overlay.set(s.overlay);
    setPressed(this.grid, s.grid);
    setPressed(this.ai, s.showAi);
    setPressed(this.lanes, s.showLanes);
    setPressed(this.sym, s.symmetry !== null);
    (this.sym.querySelector('.ed-btn__label') as HTMLElement).textContent = s.symmetry === null ? 'Symmetry' : (SYMMETRY.find((m) => m.value === s.symmetry)?.label ?? 'Symmetry');
    this.sections.when('legend', `${s.overlay}|${s.players.length}`, () => this.renderLegend(s));
  }

  private renderLegend(s: EditorState): void {
    const sw = (v: string, label: string): HTMLElement => h('li', {}, h('span', { class: 'ed-legend__sw', style: `background: var(${v})` }), label);
    let items: HTMLElement[] = [];
    let title = '';
    switch (s.overlay) {
      case 'passability': title = 'Pathing'; items = [sw('--ed-3d-pass-cliff', 'Too steep to drive'), sw('--ed-3d-pass-block', 'Painted blocked'), sw('--ed-3d-pass-open', 'Painted open')]; break;
      case 'buildability': title = 'Building'; items = [sw('--ed-3d-unbuildable', 'No structure can stand here')]; break;
      case 'fairness': title = 'Nearest start'; items = s.players.map((p) => sw(`--ed-3d-player-${p.index}`, `Start ${p.index}`)); break;
      default: break;
    }
    this.legend.hidden = items.length === 0;
    this.legend.replaceChildren(h('div', { class: 'ed-legend__title', text: title }), h('ul', { class: 'ed-legend__list' }, ...items),
      s.overlay === 'fairness' ? h('p', { class: 'ed-legend__note', text: 'Bands every 150 units of distance.' }) : '');
  }
}

export class StatusLine {
  readonly el: HTMLElement;
  private readonly msg = h('span', { class: 'ed-status__msg', id: 'editor-status-msg', role: 'status' });
  private readonly cursor = h('span', { class: 'ed-status__cursor' });
  private readonly right = h('span', { class: 'ed-status__right' });

  constructor() {
    this.el = h('footer', { class: 'ed-status', id: 'editor-status' }, this.msg, this.cursor, this.right);
  }

  render(s: EditorState): void {
    this.msg.textContent = s.status;
    const c = s.cursor;
    if (c === null) this.cursor.textContent = '';
    else {
      const tex = s.textures[c.texture];
      const cell = (k: string, v: string): HTMLElement => h('span', { class: 'ed-status__cell' }, h('span', { class: 'ed-status__k', text: k }), h('span', { class: 'ed-status__v', text: v }));
      this.cursor.replaceChildren(cell('X', c.x.toLocaleString('en-US')), cell('Y', c.y.toLocaleString('en-US')), cell('Height', c.height.toFixed(1)), cell('Slope', c.slope.toFixed(1)), cell('Ground', tex === undefined ? 'none' : typeName(tex.type)));
    }
    this.right.textContent = `${s.storeLabel}${s.storeWritable ? '' : ' (read-only)'} · redraw ${s.view.lastRedrawMs.toFixed(1)} ms`;
  }
}
