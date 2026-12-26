// The start screen (Milestone 6 plan 7.4 item 4): the title and a way in. Plain DOM; the app decides what "Skirmish" does (open the setup screen, or ask for the
// game data first). In `?ui=wnd` the same calls also reach the original main menu through `wnd/shellLink.ts` (WP-D), and the CSS hides this screen while that one draws.
import { shellLink } from './wnd/shellLink';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  e.append(...kids);
  return e;
};

/** WP-4F: a game's own theme (ui/theme2050) draws its main menu in place of this screen; the App's calls still come here and are handed on. */
export interface ThemedStartScreen { show(note: string, needsData: boolean): void; hide(): void }

export class StartScreen {
  readonly root: HTMLElement;
  /** The theme's main menu, when the game has one: `show` and `hide` go to it and this screen stays hidden. */
  themed: ThemedStartScreen | null = null;
  private readonly note = el('div', 'st-note');
  private readonly skirmish = el('button', 'st-btn', 'Skirmish');
  private readonly data = el('button', 'st-btn secondary', 'Open Zero Hour folder');

  constructor(parent: HTMLElement, private readonly h: { onSkirmish(): void; onOpenFolder(): void }) {
    this.skirmish.type = 'button';
    this.skirmish.id = 'st-skirmish';
    this.data.type = 'button';
    this.data.id = 'st-folder';
    this.data.hidden = true;
    // a screen that is hidden (the 2050 page's, which its own main menu replaces) answers no click, even one sent to its button by a script
    this.skirmish.addEventListener('click', () => { if (!this.root.hidden) h.onSkirmish(); });
    this.data.addEventListener('click', () => { if (!this.root.hidden) h.onOpenFolder(); });
    this.root = el('div', 'start',
      el('div', 'st-panel', el('h1', 'st-title', 'threat_command'), el('div', 'st-sub', 'A browser-native engine for Zero Hour skirmish'), this.skirmish, this.data, this.note));
    this.root.id = 'start';
    this.root.hidden = true;
    parent.append(this.root);
  }

  /** `needsData`: the game data is not open yet, so the folder button shows. */
  show(note: string, needsData: boolean): void {
    if (this.themed !== null) { this.themed.show(note, needsData); return; }
    this.note.textContent = note;
    this.data.hidden = !needsData;
    this.root.hidden = false;
    shellLink.post({ kind: 'start', info: { note, needsData, onSkirmish: () => this.h.onSkirmish(), onOpenFolder: () => this.h.onOpenFolder() } });
  }

  hide(): void {
    this.root.hidden = true;
    this.themed?.hide();
    if (shellLink.start !== null) shellLink.post({ kind: 'start', info: null });
  }
  get visible(): boolean { return !this.root.hidden; }
}
