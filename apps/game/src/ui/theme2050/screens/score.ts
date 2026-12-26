// The 2050 score screen (WP-4F): Victory or Defeat over the battlefield (the game keeps drawing behind it), the game time, and a table of every player's figures with the best of each
// column marked; then Main menu, Back to setup, Play again (the same setup) or Keep watching. The figures are the App's (`StatsTracker`), joined with the setup in scoreModel.ts.
import type { Outcome } from '@threat-command/client/ui/endStats';
import type { SkirmishSlotSetup } from '../../../sim/protocol';
import { button, h } from '../dom';
import { emblem } from '../glyphs';
import { FACTION_LABEL } from '../factions';
import { COLUMNS, formatValue, headline, LOST_NOTE, lostOverBuilt, scoreRows } from '../scoreModel';
import { unitHonors } from './mvp';
import type { EndRowLike } from '../scoreModel';
import type { VictoryCause } from '@threat-command/sim';
import type { CurrentMatchState } from '../../../replay/port';

/** `saveReplay` (save/load stage 3): writes the match's recording to a file the player keeps and resolves with the file's name; throws with the reason it cannot. */
export interface ScoreActions { menu(): void; setup(): void; again(): void; watch(): void; replays?(): void; saveReplay?(): Promise<string> }

export class ScoreScreen {
  readonly el: HTMLElement;
  private readonly title = h('h1', { class: 'sh-score__title' });
  private readonly sub = h('p', { class: 'sh-score__sub' });
  /** An extra line under the result (the guided first game's or a challenge's), hidden when there is none. */
  private readonly note = h('p', { class: 'sh-score__note', 'data-note': 'note' });
  private readonly table = h('table', { class: 'sh-score__table', id: 'sh-score-table' });
  private readonly honors = h('div', { class: 'sh-mvp' });
  private readonly menuBtn: HTMLButtonElement;
  /** Save replay, and the line that says where the file went (or why there is none). */
  private readonly saveBtn: HTMLButtonElement | null;
  private readonly saved = h('p', { class: 'sh-score__saved', role: 'status', 'aria-live': 'polite' });

  constructor(act: ScoreActions) {
    this.menuBtn = button({ label: 'Main menu', kind: 'primary', act: 'score-menu', title: 'End the game and go back to the main menu', onClick: () => act.menu() });
    const save = act.saveReplay;
    this.saveBtn = save === undefined ? null : button({
      label: 'Save replay', act: 'score-save-replay', title: 'Save a recording of this match to a .tcreplay file you keep. Replays keeps only the latest matches; open the file there to watch it again.',
      onClick: () => void this.saveReplay(save),
    });
    this.saved.hidden = true;
    this.el = h('section', { class: 'sh-score', id: 'sh-score', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-score-title' },
      h('div', { class: 'sh-score__panel' },
        h('header', { class: 'sh-score__head' }, h('div', { class: 'sh-kicker', text: 'Skirmish over' }), this.title, this.sub, this.note),
        h('div', { class: 'sh-score__tablewrap' }, this.table, this.honors),
        this.saved,
        h('footer', { class: 'sh-sheet__foot' },
          button({ label: 'Keep watching', act: 'score-watch', title: 'Close the scores and go on watching the battlefield', onClick: () => act.watch() }),
          act.replays === undefined ? null : button({ label: 'Replays', act: 'score-replays', title: 'Browse recordings of finished skirmishes', onClick: act.replays }),
          this.saveBtn,
          h('span', { class: 'sh-grow' }),
          button({ label: 'Back to setup', act: 'score-setup', title: 'End the game and open the skirmish setup, to change the players or the map', onClick: () => act.setup() }),
          button({ label: 'Play again', act: 'score-again', title: 'Play the same setup again on the same map, from the start', onClick: () => act.again() }),
          this.menuBtn)));
    this.title.id = 'sh-score-title';
  }

  /** `cause` (ways to win): how the match ended, worded under the title (`headline`); absent keeps the game time alone. The line under the result: text, or a built line (a challenge's medal chip). A text's first sentence leads (what happened), the rest follows in the quieter ink (what is next). */
  show(outcome: Outcome, tick: number, rows: readonly EndRowLike[], slots: readonly SkirmishSlotSetup[] | null, cause?: VictoryCause, note: string | Node | null = null): void {
    if (typeof note === 'string') {
      const cut = note.indexOf('. ');
      if (cut < 0) this.note.textContent = note;
      else this.note.replaceChildren(h('strong', { class: 'sh-score__notelead', text: note.slice(0, cut + 1) }), ' ', h('span', { text: note.slice(cut + 2) }));
    } else if (note === null) this.note.textContent = '';
    else this.note.replaceChildren(note);
    this.note.hidden = note === null;
    const head = headline(outcome, tick, cause);
    this.el.dataset.outcome = head.tone;
    this.title.textContent = head.title;
    this.sub.textContent = head.sub;
    const groups = [...new Set(COLUMNS.map((c) => c.group))];
    const thead = h('thead', {},
      h('tr', { class: 'sh-score__groups' }, h('th', { colspan: 2 }), ...groups.map((g) => h('th', { colspan: COLUMNS.filter((c) => c.group === g).length, scope: 'colgroup', text: g }))),
      h('tr', {}, h('th', { scope: 'col', text: 'Player' }), h('th', { scope: 'col', text: 'Faction' }), ...COLUMNS.map((c) => h('th', { scope: 'col', class: 'sh-num', text: c.label }))));
    const body = h('tbody', {}, ...scoreRows(rows, slots).map((r) => h('tr', { class: `${r.you ? 'sh-score__you' : ''}${r.winner ? ' sh-score__winner' : ''}`.trim(), 'data-player': String(r.player), 'data-faction': r.faction ?? undefined },
      h('th', { scope: 'row' }, h('span', { class: 'sh-score__who' }, h('span', { class: 'sh-swatch', style: `background:${r.color}` }), h('span', { text: r.who }),
        r.winner ? h('span', { class: 'sh-score__badge', text: 'Winner' }) : null, r.team > 0 ? h('span', { class: 'sh-score__team', text: `Team ${r.team}` }) : null)),
      h('td', { class: 'sh-score__faction' }, r.faction === null ? '' : h('span', {}, emblem(r.faction, 15), h('span', { text: FACTION_LABEL[r.faction] }))),
      ...COLUMNS.map((c, k) => h('td', { class: `sh-num${r.best[k] === true ? ' sh-best' : ''}`, text: formatValue(c, r.values[k] ?? 0) })))));
    // the line that explains a Lost above its Built, only on a table that has one
    this.table.replaceChildren(...(lostOverBuilt(rows) ? [h('caption', { text: LOST_NOTE })] : []), thead, body);
    this.honors.replaceChildren(...unitHonors(rows, slots));
    this.el.hidden = false;
    this.menuBtn.focus({ preventScroll: true });
  }

  /**
   * Offers Save replay for a recorded match (`ready`). A recorded kind of game that is still going (`later`: the player is out, the AIs play on) says when it will be offered
   * instead of a button that could only fail; the scores come back when the match ends. Anything else is not recorded and shows neither.
   */
  offerReplay(state: CurrentMatchState): void {
    if (this.saveBtn !== null) this.saveBtn.hidden = state !== 'ready';
    const later = state === 'later' && this.saveBtn !== null;
    this.saved.textContent = later ? 'The match goes on without you. It is recorded when it ends: keep watching, and Save replay is offered with the final scores.' : '';
    this.saved.removeAttribute('data-tone');
    this.saved.hidden = !later;
  }

  private async saveReplay(save: () => Promise<string>): Promise<void> {
    const b = this.saveBtn as HTMLButtonElement;
    b.disabled = true;
    try {
      const name = await save();
      this.saved.textContent = `Replay saved as “${name}”. To watch it again, choose Open file in Replays.`;
      this.saved.removeAttribute('data-tone');
    } catch (e) {
      this.saved.textContent = `The replay was not saved. ${e instanceof Error ? e.message : String(e)}`;
      this.saved.setAttribute('data-tone', 'warn');
    } finally { b.disabled = false; this.saved.hidden = false; }
  }

  hide(): void { this.el.hidden = true; }
  get visible(): boolean { return !this.el.hidden; }
}
