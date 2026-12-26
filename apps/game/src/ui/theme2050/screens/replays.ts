import { MAX_REPLAYS, MAX_REPLAY_BYTES } from '@threat-command/client/store/replays';
import { gameClock } from '@threat-command/client/ui/endStats';
import type { ReplayEntry, ReplayPlayback, ReplayPort, ReplaySpeed } from '../../../replay/port';
import { OTHER_VERSION } from '../../../replay/record';
import type { SaveStart } from '../../../save/types';
import { setTip } from '../../tooltip';
import { LOCAL_PLAYER } from '../../../sim/protocol';
import { button, GUIDED_TAG, guidedTag, h, pickButton, pickMenu, segmented } from '../dom';
import { factionLookOf, FACTION_LABEL } from '../factions';
import { emblem, glyph } from '../glyphs';
import { aiName } from '../scoreModel';

interface Navigation {
  launch(start: SaveStart): Promise<void>;
  /** After launch the source game is gone. Leave playback for the library over the main menu. */
  leave(): void;
  back(): void;
}

type Player = ReplayEntry['players'][number];
const faction = (p: Player): string => {
  const key = factionLookOf(p.faction);
  return key ? FACTION_LABEL[key] : p.faction;
};
const playerName = (p: Player): string => `${p.player === 1 ? 'You' : `Player ${p.player}`} · ${faction(p)}`;
/** Who played, as the score screen names them: "You", or the AI's level. */
const who = (p: Player): string => (p.player === LOCAL_PLAYER ? 'You' : aiName(p.difficulty));
/** You and the first player against you (an ally comes first in some 2v2s), the two a row names; the rest are counted. A record without teams is everyone for themselves. */
function pair(players: readonly Player[]): readonly Player[] {
  const you = players.find((p) => p.player === LOCAL_PLAYER);
  if (you === undefined) return players.slice(0, 2);
  const foe = players.find((p) => p !== you && !((you.team ?? 0) > 0 && p.team === you.team));
  return foe === undefined ? [you] : [you, foe];
}
const reason = (e: unknown): string => e instanceof Error ? e.message : String(e);

/** A whole row opens the match (a stale one is marked and opens nothing). Even for an eight-player game the map, result and length stay in sight. */
function recording(entry: ReplayEntry, watch: () => void): HTMLButtonElement {
  const at = new Date(entry.finishedAt);
  const date = Number.isNaN(at.getTime()) ? '' : at.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const map = entry.mapLabel || 'Skirmish';
  const named = pair(entry.players);
  const roster = named.map((player, i) => {
    const key = factionLookOf(player.faction);
    return h('span', { 'data-faction': key }, i === 1 ? 'vs ' : '', h('b', { text: who(player) }), key && emblem(key, 16), faction(player));
  });
  const more = entry.players.length - named.length;
  return h('button', { type: 'button', class: 'sh-record', 'data-act': 'replay-watch', 'data-result': entry.result,
    'aria-disabled': entry.stale ? 'true' : undefined,
    title: entry.stale ? 'This match was recorded on an older version of the game, so it cannot be watched.'
      : `Watch ${map} from the beginning. ${entry.guided === true ? `${GUIDED_TAG}. ` : ''}${entry.players.map((p) => `${who(p)} · ${faction(p)}`).join(', ')}.`, onclick: entry.stale ? undefined : watch },
    h('span', { class: 'sh-record__match' }, h('span', { class: 'sh-record__name' }, h('strong', { text: map }), guidedTag(entry)), h('time', { datetime: entry.finishedAt, text: date })),
    h('span', { class: 'sh-record__sides' }, ...roster, more > 0 ? `+${more} more` : null),
    h('span', { class: 'sh-tag', text: entry.result }), h('span', { class: 'sh-record__length', text: gameClock(entry.tick) }),
    h('span', { class: 'sh-record__watch' }, ...(entry.stale ? ['Older version'] : [glyph('resume', 16), 'Watch'])));
}

/** What is being watched: a recording in the library, or a replay file the player saved (Save replay on the score screen). */
type Source = { readonly entry: ReplayEntry; readonly file?: undefined } | { readonly file: Blob; readonly entry?: undefined };

/** The library covers the menu or scores. Only the transport plate covers the map during playback. */
export class ReplaysScreen {
  readonly list: HTMLElement;
  readonly controls: HTMLElement;
  private readonly rows = h('ol', { class: 'sh-replays__rows', 'aria-label': 'Finished skirmishes' });
  private readonly notice = h('p', { class: 'sh-replays__notice', role: 'status' });
  private readonly status = h('p', { role: 'status' });
  private readonly back = h('button', { type: 'button', class: 'sh-back', 'data-act': 'replays-back', onclick: () => this.close() });
  private retrySource: Source | null = null;
  private readonly retry = button({ label: 'Retry', act: 'replays-retry', title: 'Read the replay list again', onClick: () => {
    if (this.retrySource) void this.watch(this.retrySource); else void this.open(this.fromScore);
  } });
  /** The file being watched, so Exit replay comes back to it (a file has no row of its own). */
  private source: Source | null = null;
  private readonly openFile: HTMLButtonElement | null;
  private readonly file = h('input', { type: 'file', accept: '.tcreplay,application/json', hidden: true, 'data-act': 'replays-file' });
  private readonly transport: ReplayControls;
  private fromScore = false;
  private request = 0;
  private opening = false;
  private unsubscribe?: () => void;

  constructor(private readonly port: ReplayPort, private readonly nav: Navigation) {
    this.transport = new ReplayControls(port, () => this.exit());
    this.controls = this.transport.el;
    const openFile = this.openFile = port.openFile === undefined ? null : button({ label: 'Open file…', act: 'replays-open-file', title: 'Watch a replay saved to a file (.tcreplay, from Save replay on the score screen)', onClick: () => this.file.click() });
    this.file.addEventListener('change', () => {
      const f = this.file.files?.[0];
      this.file.value = '';
      if (f !== undefined) void this.watch({ file: f });
    });
    this.list = h('section', { class: 'sh-saves sh-replays', id: 'sh-replays', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sh-replays-title' },
      h('div', { class: 'sh-replays__panel' },
        h('header', { class: 'sh-saves__head' }, h('div', {}, h('div', { class: 'sh-kicker', text: 'Skirmishes' }),
          h('h1', { class: 'sh-saves__title', id: 'sh-replays-title', text: 'Replays' })), this.back),
        h('div', { class: 'sh-replays__messages' }, this.notice, this.status, this.retry),
        this.rows,
        h('footer', { class: 'sh-replays__foot' },
          h('span', { text: `Up to ${MAX_REPLAYS} matches or ${MAX_REPLAY_BYTES / 1024 / 1024} MiB kept locally. Oldest removed first.${openFile === null ? '' : ' To keep one, use Save replay on its score screen.'}` }),
          openFile, this.file)));
    this.list.hidden = true;
    this.list.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.repeat) { e.preventDefault(); this.close(); }
      e.stopPropagation(); // the score's match may still be running behind the list
    });
  }

  get browsing(): boolean { return !this.list.hidden && !this.opening; }

  private backToProfile: (() => void) | undefined;

  /** Until playback starts, cancellation or a compatibility refusal can return to the same history row. */
  openRecording(entry: ReplayEntry, back: () => void): void {
    this.prepare(false, back);
    void this.watch({ entry });
  }

  private prepare(fromScore: boolean, back?: () => void): void {
    this.backToProfile = back;
    this.fromScore = fromScore;
    this.list.hidden = false;
    this.back.replaceChildren(glyph('back', 18), back ? 'Profile' : fromScore ? 'Scores' : 'Main menu');
    setTip(this.back, back ? 'Return to your profile' : fromScore ? 'Return to the scores' : 'Return to the main menu', 'Esc');
    this.back.focus();
    this.rows.replaceChildren();
    this.notice.textContent = '';
    this.status.textContent = 'Reading replays…';
    this.status.removeAttribute('data-warn');
    this.retrySource = null;
    setTip(this.retry, 'Read the replay list again');
    this.retry.hidden = true;
  }

  async open(fromScore: boolean, previous?: Source, error?: string): Promise<void> {
    const request = ++this.request;
    this.prepare(fromScore);
    try {
      const { entries, notice } = await this.port.list();
      if (request !== this.request) return;
      this.notice.textContent = notice ?? '';
      this.status.textContent = entries.length || notice ? '' : 'Finish a skirmish to watch it here.';
      this.retry.hidden = !notice || entries.length > 0;
      let focus: HTMLButtonElement | undefined;
      for (const entry of entries) {
        const row = recording(entry, () => void this.watch({ entry }));
        this.rows.append(h('li', {}, row));
        if (!focus || entry.id === previous?.entry?.id) focus = row;
      }
      if (error && previous) this.refusal(previous, error);
      else if (document.activeElement === this.back) focus?.focus();
    } catch (e) {
      if (request !== this.request) return;
      this.status.textContent = `Could not read replays. ${reason(e)}`;
      this.retry.hidden = false;
    }
  }

  private close(): void {
    if (this.list.hidden) return;
    this.request++;
    if (this.opening) {
      // Cancel an archive read before launch. No game has been replaced yet.
      this.unsubscribe?.();
      this.port.exit();
      this.unlock();
    }
    this.list.hidden = true;
    const back = this.backToProfile;
    this.backToProfile = undefined;
    if (back) back(); else this.nav.back();
  }

  private async watch(source: Source): Promise<void> {
    if (!this.browsing) return;
    const request = ++this.request;
    this.opening = true;
    this.rows.inert = true;
    this.back.focus();
    this.retry.hidden = true;
    this.status.textContent = 'Checking replay…';
    this.status.removeAttribute('data-warn');
    this.unsubscribe = this.port.subscribe((state) => {
      if (state && request === this.request && !this.controls.hidden) this.transport.update(state);
    });
    const play = async (start: SaveStart, entry: ReplayEntry): Promise<void> => {
      if (request !== this.request) return;
      this.list.hidden = true;
      this.source = source;
      this.transport.show(entry);
      await this.nav.launch(start);
    };
    try {
      if (source.file !== undefined) await (this.port.openFile as NonNullable<ReplayPort['openFile']>)(source.file, play);
      else { const { entry } = source; await this.port.open(entry.id, (start) => play(start, entry)); }
    } catch (e) {
      if (request !== this.request) return;
      if (!this.controls.hidden) { this.exit(reason(e)); return; }
      // Read/version refusals precede launch, so Back can still restore the current scores.
      this.unsubscribe();
      this.refusal(source, reason(e));
    } finally {
      if (request === this.request) this.unlock();
    }
  }

  private refusal(source: Source, error: string): void {
    this.status.textContent = error;
    this.status.setAttribute('data-warn', '');
    // a file is refused for what it holds (not a replay, damaged, another version): reading it again changes nothing, so the way on is another file
    if (source.file !== undefined && this.openFile !== null) { this.retrySource = null; this.retry.hidden = true; this.openFile.focus(); return; }
    // nor does reading a library match recorded by another version
    if (error === OTHER_VERSION) { this.retrySource = null; this.retry.hidden = true; this.back.focus(); return; }
    this.retrySource = source;
    this.retry.hidden = false;
    setTip(this.retry, 'Try opening this match again');
    this.retry.focus();
  }

  private unlock(): void {
    this.opening = false;
    this.rows.inert = false;
  }

  private exit(error?: string): void {
    const entry = this.transport.entry;
    if (!entry) return;
    const source = this.source ?? { entry };
    this.source = null;
    this.request++;
    this.unsubscribe?.();
    this.transport.hide();
    this.port.exit();
    this.nav.leave();
    this.unlock();
    void this.open(false, source, error);
  }
}

const SPEEDS: readonly ReplaySpeed[] = [0.5, 1, 2, 4];

/** No screen-sized input catcher. The map keeps its own pointer, wheel and camera keys. */
class ReplayControls {
  readonly el: HTMLElement;
  entry: ReplayEntry | null = null;
  private state: ReplayPlayback | null = null;
  private readonly map = h('strong', { class: 'sh-replay__map' });
  private readonly phase = h('span', { class: 'sh-tag sh-tag--sig', role: 'status' });
  private readonly message = h('p', { class: 'sh-replay__message', role: 'status' });
  private readonly play = button({ label: 'Play', kind: 'primary', act: 'replay-play', title: 'Play the replay', onClick: () => {
    if (this.state?.phase === 'ended') this.port.seek(0);
    else if (this.state?.phase === 'ready') this.port.pause(!this.state.paused);
  } });
  private readonly timeline = h('input', { type: 'range', class: 'ed-range', 'data-act': 'replay-timeline', min: 0, step: 1, 'aria-label': 'Replay timeline', title: 'Jump to a moment in the match' });
  private readonly now = h('span');
  private readonly duration = h('span');
  private readonly speed = segmented<ReplaySpeed>({ name: 'replay-speed', label: 'Playback speed', value: 1,
    options: SPEEDS.map((value) => ({ value, label: `${value}×`, title: value === 1 ? 'Play at normal speed' : `Play at ${value}× speed` })), onChange: (v) => this.port.speed(v) });
  private readonly viewer = pickButton({ act: 'replay-view', title: 'Choose a player’s view or reveal the whole map', label: 'View', onOpen: (anchor) => this.views(anchor) });
  private pick: ReturnType<typeof pickMenu> | null = null;
  private preview = false;
  private readonly onEscape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.repeat || this.viewer.el.getAttribute('aria-expanded') === 'true') return;
    e.preventDefault();
    this.exit();
  };

  constructor(private readonly port: ReplayPort, private readonly exit: () => void) {
    const leave = button({ label: 'Exit replay', act: 'replay-exit', title: 'Stop watching and return to Replays', key: 'Esc', onClick: exit });
    this.el = h('section', { class: 'sh-replay', id: 'sh-replay', 'aria-label': 'Replay controls', tabindex: -1 },
      h('header', {}, this.phase, this.map, h('span', { class: 'sh-replay__camera', text: 'Free camera' })), this.message,
      h('div', { class: 'sh-replay__time' }, this.now, this.timeline, this.duration),
      h('div', { class: 'sh-replay__actions' }, this.play, this.speed.el, h('div', { class: 'sh-replay__view' }, h('span', { class: 'sh-label', text: 'View' }), this.viewer.el), leave));
    this.el.hidden = true;
    this.speed.el.addEventListener('keydown', (e) => {
      const delta = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
      if (!delta || !this.state) return;
      e.preventDefault(); e.stopPropagation();
      const i = (SPEEDS.indexOf(this.state.speed) + delta + SPEEDS.length) % SPEEDS.length;
      const next = this.speed.el.querySelectorAll('button')[i];
      next?.focus(); next?.click();
    });
    // Preview locally during the drag; worker snapshots must not pull the thumb back. Commit once on release.
    this.timeline.addEventListener('input', () => { this.preview = true; this.position(Number(this.timeline.value)); });
    this.timeline.addEventListener('change', () => { this.preview = false; this.port.seek(Number(this.timeline.value)); });
    this.timeline.addEventListener('pointercancel', () => { this.preview = false; if (this.state) this.position(this.state.tick); });
    this.timeline.addEventListener('keydown', (e) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) e.stopPropagation();
    });
  }

  show(entry: ReplayEntry): void {
    this.entry = entry;
    this.map.textContent = entry.mapLabel || 'Skirmish';
    this.now.textContent = '';
    this.duration.textContent = gameClock(entry.tick);
    this.timeline.max = String(entry.tick);
    this.el.hidden = false;
    this.el.focus({ preventScroll: true });
    this.update({ entry, phase: 'opening', tick: 0, paused: true, speed: 1, viewer: 1, message: null });
    window.addEventListener('keydown', this.onEscape);
  }

  hide(): void {
    window.removeEventListener('keydown', this.onEscape);
    this.pick?.close();
    this.pick = null;
    this.preview = false;
    this.entry = this.state = null;
    this.el.hidden = true;
  }

  private views(anchor: HTMLButtonElement): void {
    if (!this.entry || !this.state) return;
    const viewer = this.state.viewer;
    this.pick = pickMenu(anchor, [
      ...this.entry.players.map((p) => ({ act: `replay-view-${p.player}`, label: playerName(p), checked: viewer === p.player,
        title: `Show only what ${p.player === 1 ? 'you' : `player ${p.player}`} could see`, onSelect: () => this.port.viewer(p.player) })),
      { act: 'replay-view-all', label: 'Everything', checked: viewer === null, title: 'Reveal the whole battlefield', onSelect: () => this.port.viewer(null) },
    ], 'Replay view');
  }

  private position(tick: number): void {
    this.timeline.value = String(tick);
    this.timeline.style.setProperty('--ed-fill', `${100 * tick / (this.entry?.tick || 1)}%`);
    const clock = gameClock(tick);
    if (this.now.textContent !== clock) {
      this.now.textContent = clock;
      this.timeline.setAttribute('aria-valuetext', `${clock} of ${this.duration.textContent}`);
    }
  }

  update(state: ReplayPlayback): void {
    const prev = this.state;
    this.state = state;
    if (!this.preview) this.position(state.tick);
    if (state.message !== prev?.message) this.message.textContent = state.message ?? '';
    if (state.speed !== prev?.speed) this.speed.set(state.speed);
    if (state.viewer !== prev?.viewer) {
      const player = state.entry.players.find((p) => p.player === state.viewer);
      this.viewer.set(player ? playerName(player) : 'Everything');
    }
    if (state.phase === prev?.phase && state.paused === prev.paused) return;
    const { phase, paused } = state;
    const ended = phase === 'ended';
    const ready = phase === 'ready';
    const pause = ready && !paused;
    this.phase.textContent = ready ? (paused ? 'Paused' : 'Playing') : ended ? 'End' : phase === 'seeking' ? 'Seeking' : phase === 'error' ? 'Stopped' : 'Opening';
    this.play.replaceChildren(glyph(ended ? 'restart' : pause ? 'pause' : 'resume', 16), ended ? 'Rewind' : pause ? 'Pause' : 'Play');
    setTip(this.play, ended ? 'Go back to the beginning' : pause ? 'Pause the replay' : 'Play the replay');
    this.play.disabled = !ready && !ended;
    this.timeline.disabled = phase === 'opening' || phase === 'error';
    this.viewer.el.disabled = this.play.disabled;
    for (const b of this.speed.el.querySelectorAll('button')) b.disabled = this.play.disabled;
    if (prev?.phase === 'opening' && ready) this.play.focus({ preventScroll: true });
  }
}
