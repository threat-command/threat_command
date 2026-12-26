import { gameClock } from '@threat-command/client/ui/endStats';
import type { ProfileMatch, ProfilePort, ProfileTotal } from '../../../profile/port';
import type { ReplayEntry } from '../../../replay/port';
import { LOCAL_PLAYER } from '../../../sim/protocol';
import { button, h } from '../dom';
import { FACTION_LABEL, factionLookOf } from '../factions';
import { emblem, glyph } from '../glyphs';
import { SLOT_CHOICES } from '../setupModel';
import '../profile.css';

interface Navigation {
  general(key: string): string | null;
  watch(entry: ReplayEntry, back: () => void): void;
  back(): void;
}

function faction(id: string): HTMLElement {
  const key = factionLookOf(id);
  return h('span', { class: 'sh-profile__faction', 'data-faction': key },
    key && emblem(key, 16), key ? FACTION_LABEL[key] : 'Unknown faction');
}

/** Use the setup's names (normal is Medium AI), including every level in a mixed game. */
function opponents(players: ProfileMatch['opponents']): string {
  if (players === null) return 'Opponent difficulty unavailable';
  const counts = new Map<string, number>();
  for (const p of players) {
    const level = SLOT_CHOICES.find((c) => c.mode === p.difficulty)?.label ?? 'Unknown AI';
    counts.set(level, (counts.get(level) ?? 0) + 1);
  }
  return [...counts].map(([name, n]) => n === 1 ? name : `${n}× ${name}`).join(', ') || 'No opponents';
}

/** Each faction heads its own row group: Standard belongs to that faction, not to a global bucket. */
function totals(factions: readonly ProfileTotal[], generals: readonly ProfileTotal[], name: Navigation['general']): HTMLElement {
  const table = h('table', { class: 'sh-profile__totals', 'aria-label': 'Wins and skirmishes played by faction and general' },
    h('thead', {}, h('tr', {}, ...['Faction / general', 'Wins', 'Played'].map((text) => h('th', { scope: 'col', class: 'sh-label', text })))));
  for (const side of factions) {
    const group = h('tbody');
    for (const row of [side, ...generals.filter((g) => g.faction === side.faction)]) {
      group.append(h('tr', {}, h('th', { scope: 'row' }, row.general === null ? faction(side.faction) : name(row.general)),
        h('td', { text: row.won }), h('td', { text: row.played })));
    }
    table.append(group);
  }
  return table;
}

/** The same match stays in history when its recording expires. Only a live recording is a button. */
export class ProfileScreen {
  private readonly title = h('h1', { class: 'sh-saves__title', id: 'sh-profile-title', tabindex: -1, text: 'Profile' });
  private readonly back = h('button', { type: 'button', class: 'sh-back', 'data-act': 'profile-back',
    title: 'Return to the main menu', 'data-key': 'Esc', onclick: () => this.close() }, glyph('back', 18), 'Main menu');
  private readonly status = h('p', { role: 'status' });
  private readonly notice = h('p', { role: 'status', class: 'sh-replays__notice' });
  private readonly retry = button({ label: 'Retry', act: 'profile-retry', title: 'Read your skirmish history again', onClick: () => void this.open() });
  private readonly body = h('div', { class: 'sh-profile__body', tabindex: 0, role: 'region', 'aria-label': 'Skirmish record' });
  private readonly date = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  private request = 0;
  readonly el = h('section', { class: 'sh-saves sh-replays sh-profile', id: 'sh-profile', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-profile-title' },
    h('div', { class: 'sh-replays__panel' },
      h('header', { class: 'sh-saves__head' }, h('div', {}, h('div', { class: 'sh-kicker', text: 'Skirmishes' }), this.title), this.back),
      h('div', { class: 'sh-replays__messages' }, this.notice, this.status, this.retry), this.body));

  constructor(private readonly port: ProfilePort, private readonly nav: Navigation) {
    this.el.hidden = true;
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.repeat) { e.preventDefault(); this.close(); }
      if (e.key === 'Tab') {
        const last = this.body.hidden ? (this.retry.hidden ? this.back : this.retry)
          : Array.from(this.body.querySelectorAll('button')).at(-1) ?? this.body;
        if (e.shiftKey && (document.activeElement === this.title || document.activeElement === this.back)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); this.back.focus(); }
      }
      e.stopPropagation();
    });
  }

  get isOpen(): boolean { return !this.el.hidden; }

  private close(): void {
    if (!this.isOpen) return;
    this.request++;
    this.el.hidden = true;
    this.nav.back();
  }

  async open(): Promise<void> {
    const request = ++this.request;
    this.el.hidden = false;
    // Focus the heading, not a button whose automatic tooltip would cover the totals on a phone.
    this.title.focus();
    this.body.hidden = this.retry.hidden = true;
    this.body.replaceChildren();
    this.notice.textContent = '';
    this.status.textContent = 'Reading skirmish history…';
    try {
      const { history, factions, generals, notice } = await this.port.loadProfile();
      if (request !== this.request) return;
      this.notice.textContent = notice ?? '';
      this.status.textContent = '';
      if (!history.length) {
        if (!notice) this.status.textContent = 'Finish a skirmish to see your record here.';
        this.retry.hidden = !notice;
        return;
      }
      const wins = factions.reduce((sum, row) => sum + row.won, 0);
      const rows = h('ol', { class: 'sh-profile__history', 'aria-label': 'Match history' });
      for (const match of history) rows.append(this.match(match));
      this.body.append(
        h('section', {}, h('h2', { text: `${wins} ${wins === 1 ? 'win' : 'wins'} in ${history.length} ${history.length === 1 ? 'skirmish' : 'skirmishes'}` }),
          totals(factions, generals, this.nav.general)),
        h('section', {}, h('h2', { text: 'Match history' }), rows));
      this.body.hidden = false;
      this.body.scrollTop = 0;
    } catch {
      if (request !== this.request) return;
      this.status.textContent = 'Could not read your skirmish history.';
      this.retry.hidden = false;
    }
  }

  private match({ entry, replayId, opponents: foes }: ProfileMatch): HTMLElement {
    const local = entry.players.find((p) => p.player === LOCAL_PLAYER);
    const map = entry.mapLabel.trim() || 'Skirmish';
    const at = new Date(entry.finishedAt);
    const date = Number.isFinite(at.getTime()) ? this.date.format(at) : 'Date unknown';
    const details = [
      h('span', { class: 'sh-record__match' }, h('strong', { text: map }), h('time', { datetime: entry.finishedAt, text: date })),
      h('span', { class: 'sh-profile__side' }, faction(local?.faction ?? ''), this.nav.general(local?.general ?? 'standard')),
      h('span', { class: 'sh-profile__ai', text: opponents(foes) }),
      h('span', { class: 'sh-tag', text: entry.result }), h('span', { class: 'sh-record__length', text: gameClock(entry.tick) }),
    ];
    const attrs = { class: 'sh-record sh-profile__match', 'data-result': entry.result };
    if (!replayId) return h('li', {}, h('div', attrs, ...details, h('span', { class: 'sh-profile__missing', text: 'Replay unavailable' })));
    const watch = h('button', { ...attrs, type: 'button', 'data-act': 'profile-watch', title: `Watch the replay of ${map} from the beginning.` },
      ...details, h('span', { class: 'sh-record__watch' }, glyph('resume', 16), 'Watch'));
    watch.addEventListener('click', () => {
      this.el.hidden = true;
      this.nav.watch({ ...entry, id: replayId }, () => { this.el.hidden = false; watch.focus(); });
    });
    return h('li', {}, watch);
  }
}
