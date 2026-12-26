// Owner: WP-D (The original UI and shell). The `.wnd` UI as one `UiView` (decision L-D7, `?ui=wnd`): it loads the skin's layouts, schemes and fonts through the bridge's data
// port, draws the shell and the in-game bar from the bridge's state, and hides the HTML views it replaces (CSS on `html[data-ui=wnd]`, `[data-wnd-shell]`, `[data-wnd-bar]`).
// The HTML dev bar (pause, speed, debug, scenarios, tuning) stays one key away: the backquote key shows it over the original UI.
import { lodFor } from '@threat-command/client/look/params';
import type { UiFrameState, UiHost, UiView } from '../host';
import { ModChip } from '../modChip';
import { WndArt } from './art';
import { WndControlBar } from './controlBar';
import { WndLoader } from './loader';
import { qaHooks } from './qa';
import { WndShell } from './shell';
import { shellLink } from './shellLink';

export class WndUi implements UiView {
  readonly root: HTMLDivElement;
  readonly loader: WndLoader;
  readonly shell: WndShell;
  readonly bar: WndControlBar;
  /** The mod the game plays (docs/plans/mod-app.md 3.6): a small chip in the view's top right corner, over the battlefield and clear of EA's control bar art. */
  readonly modChip: ModChip;
  art: WndArt = new WndArt(null, null, null);
  private artKey: unknown[] = [];
  /** The detail chosen in an earlier session is re-applied once, with the skin's own preset numbers, when the layouts (and the presets with them) have loaded. */
  private detailRestored = false;
  private readonly onResize = (): void => this.relayout();
  /**
   * Escape in a game, ahead of the game's own key handler (capture phase on window): it opens and closes the quit menu (`MSG_META_OPTIONS` -> `ToggleQuitMenu`), backs out
   * of the options menu, or, with a placement, an aim, a guard, rally or attack-move click armed, is left to the game, which cancels that mode. While a menu is up in a game
   * the game gets no key at all (EA pauses and turns input off). A key typed into another panel (the tuning panel's fields) is not ours.
   */
  private readonly onKeyCapture = (e: KeyboardEvent): void => {
    const t = e.target;
    if (t instanceof HTMLElement && t !== document.body && t !== document.documentElement && t.closest('.wnd-ui') === null && !(t instanceof HTMLCanvasElement)) return;
    if (this.shell.state.screen !== 'game' || !this.bar.active) return;
    if (e.key === 'Escape') {
      if (e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      const a = this.shell.escape(this.host.bridge.modes?.active() ?? false);
      if (a === 'cancelMode' || a === 'none') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (this.shell.state.overlay !== null) e.stopImmediatePropagation();
  };

  constructor(readonly host: UiHost) {
    const d = document.documentElement;
    d.dataset.ui = 'wnd';
    d.dataset.uiScale = host.scale;
    this.root = document.createElement('div');
    this.root.className = 'wnd-ui';
    host.bridge.root.append(this.root);
    this.loader = new WndLoader(host.bridge.data);
    this.bar = new WndControlBar(this.root, host.bridge, this.loader, host.scale);
    this.shell = new WndShell(this.root, host, this.loader, host.scale);
    // inside the `.wnd` root, so the key handler below counts it as this UI's own
    this.modChip = new ModChip(host.bridge.mods, 'wnd-modchip');
    this.root.append(this.modChip.el);
    this.bar.onOptions = () => this.shell.toggleQuitMenu();
    this.shell.onOpenQuit = () => this.bar.togglePromotion(false);
    shellLink.listen((e) => this.shell.onLink(e));
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyCapture, { capture: true });
    qaHooks(this);
  }

  private relayout(): void {
    this.bar.relayout();
    this.shell.relayout();
  }

  /** Once per render frame (UiHost.frame). */
  frame(state: UiFrameState, _dt: number): void {
    void this.loader.load();
    const key = [state.art.book, state.art.images, this.loader.fonts];
    if (key.some((k, i) => k !== this.artKey[i])) {
      this.artKey = key;
      this.art = new WndArt(state.art.book, state.art.images, this.loader.fonts);
    }
    if (!this.loader.loaded) return;
    if (!this.detailRestored) {
      this.detailRestored = true;
      const look = this.host.bridge.look;
      const id = look?.restoreDetail;
      if (look !== undefined && id !== undefined && id !== null) look.setLod(lodFor(id, this.loader.lod?.presets ?? null));
    }
    this.shell.frame(state, this.art);
    this.bar.frame(state, this.art);
    // in a game with no menu over it (the quit menu pauses the game and covers the view)
    this.modChip.frame(this.bar.active && state.skirmishLive && this.shell.state.screen === 'game' && this.shell.state.overlay === null);
    const d = document.documentElement;
    if (this.bar.active) d.dataset.wndBar = '1'; else delete d.dataset.wndBar;
  }

  dispose(): void {
    shellLink.listen(null);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyCapture, { capture: true });
    this.bar.dispose();
    this.shell.dispose();
    this.modChip.dispose();
    this.root.remove();
    const d = document.documentElement;
    delete d.dataset.ui; delete d.dataset.wndBar; delete d.dataset.wndShell;
  }
}

export function createWndUi(host: UiHost): UiView {
  return new WndUi(host);
}
