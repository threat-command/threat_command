// The end-of-game screen (Milestone 6 plan 7.4 item 5): Victory or Defeat, the game time, one row of numbers per player and two buttons. The numbers come from
// `StatsTracker` (units and structures built, lost and killed, money earned); this file only lays them out. In `?ui=wnd` the same call also reaches the original
// victory, defeat and score screens through `wnd/shellLink.ts` (WP-D).
import type { PlayerStats } from '@threat-command/client/ui/endStats';
import { gameClock } from '@threat-command/client/ui/endStats';
import type { Outcome } from '@threat-command/client/ui/endStats';
import type { VictoryCause } from '@threat-command/sim';
import { shellLink } from './wnd/shellLink';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  e.append(...kids);
  return e;
};

export interface EndRow { player: number; name: string; color: string; stats: PlayerStats; winner: boolean; you: boolean }

/** WP-4F: a game's own theme (ui/theme2050) draws the score screen in place of this one; the App's call still comes here and is handed on with the same rows. */
/** `cause` (ways to win): how the match ended for this screen, absent for the last alliance standing; only the theme's screen words it. */
export interface ThemedEndScreen { show(outcome: Outcome, tick: number, rows: readonly EndRow[], cause?: VictoryCause): void; hide(): void }

export class EndScreen {
  readonly root: HTMLElement;
  /** The theme's score screen, when the game has one. */
  themed: ThemedEndScreen | null = null;
  private readonly title = el('h1', 'en-title');
  private readonly sub = el('div', 'en-sub');
  private readonly table = el('table', 'en-table');

  constructor(parent: HTMLElement, private readonly h: { onWatch(): void; onSetup(): void }) {
    const watch = el('button', 'en-btn secondary', 'Watch');
    watch.type = 'button';
    watch.id = 'en-watch';
    watch.addEventListener('click', () => { this.hide(); h.onWatch(); });
    const setup = el('button', 'en-btn', 'Return to setup');
    setup.type = 'button';
    setup.id = 'en-setup';
    setup.addEventListener('click', () => { this.hide(); h.onSetup(); });
    this.root = el('div', 'end', el('div', 'en-panel', this.title, this.sub, this.table, el('div', 'en-buttons', watch, setup)));
    this.root.id = 'end';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.hidden = true;
    parent.append(this.root);
  }

  show(outcome: Outcome, tick: number, rows: readonly EndRow[], cause?: VictoryCause): void {
    if (this.themed !== null) { this.themed.show(outcome, tick, rows, cause); return; }
    this.root.classList.toggle('victory', outcome === 'victory');
    this.root.classList.toggle('defeat', outcome === 'defeat');
    this.title.textContent = outcome === 'victory' ? 'Victory' : 'Defeat';
    this.sub.textContent = `Game time ${gameClock(tick)}`;
    const head = el('tr', '', ...['Player', 'Units built', 'Lost', 'Killed', 'Structures built', 'Lost', 'Killed', 'Money earned'].map((t) => el('th', '', t)));
    const body = rows.map((r) => {
      const s = r.stats;
      const name = el('td', 'en-name', el('span', 'en-swatch'), `${r.name}${r.you ? ' (you)' : ''}${r.winner ? ' - winner' : ''}`);
      (name.firstElementChild as HTMLElement).style.background = r.color;
      return el('tr', r.you ? 'you' : '', name, ...[s.unitsBuilt, s.unitsLost, s.unitsKilled, s.structuresBuilt, s.structuresLost, s.structuresKilled, s.moneyEarned].map((n) => el('td', 'en-num', String(n))));
    });
    this.table.replaceChildren(head, ...body);
    this.root.hidden = false;
    shellLink.post({ kind: 'end', info: { outcome, tick, rows, onWatch: () => { this.hide(); this.h.onWatch(); }, onSetup: () => { this.hide(); this.h.onSetup(); } } });
  }

  hide(): void {
    this.root.hidden = true;
    this.themed?.hide();
    if (shellLink.end !== null) shellLink.post({ kind: 'end', info: null });
  }
  get visible(): boolean { return !this.root.hidden; }
}
