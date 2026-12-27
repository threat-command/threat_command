// The 2050 load screen (WP-4F; docs/skins/2050/ui view 5): the map's name and picture at the top, the players as cards with their faction's render, your side against the
// other, a tip from the strings, and a bar that only moves forward through the steps of loadModel.ts. Shown from Start until the first frame of the game.
import { shownColors } from '../playerColors';
import type { GeneratedMapResult } from '../../../maps/protocol';
import type { SkirmishSlotSetup } from '../../../sim/protocol';
import type { CompiledPlayer } from '@threat-command/packs';
import { h, marked } from '../dom';
import { emblem } from '../glyphs';
import { FACTION_LABEL, SIGNATURE, factionLookOf } from '../factions';
import { artImg } from '../icons';
import { LOAD_START, advance, onMessage } from '../loadModel';
import type { LoadState, LoadStep } from '../loadModel';
import { drawPreview, previewPixels, suppliesOf } from '../mapPreview';
import { wordmark } from './mainMenu';
import { CORE_OFF, coreWords, mbText } from '../../../content/coreDownload';
import type { CoreState } from '../../../content/coreDownload';
import { pageIsStale } from '../../../boot/staleBuild';
import { onDecoderWait } from '@threat-command/client/render/decoderNet';

/** A load that shows no new progress for this long asks whether the page is out of date, and asks again at this interval. */
export const STALL_MS = 20_000;
export const MATCH_WORDS = 'Downloading art for this match';
export const MORE_IN_PLAY = 'More art arrives during play as it is needed.';
export const UPDATED_TEXT = 'The game was updated while this page was open. Reload to carry on.';
/** Said while the load waits for a file the connection did not deliver (`decoderNet.ts`). */
export const WAITING_TEXT = 'Waiting for the connection. The load carries on by itself when it returns.';

/** A side a mission plays by script: it has no slot, so no start or AI level, but it is who you fight. */
export interface ScriptedSide { faction: string; color: number }

/** The script players of a mission that fight you, coloured as the game colours them (`color`, or the slot `colorOf` names). Pure. */
export function scriptedOpponents(players: readonly CompiledPlayer[], slots: readonly SkirmishSlotSetup[]): ScriptedSide[] {
  const team = slots.find((s) => s.kind === 'human')?.team ?? 0;
  return players.flatMap((p) => p.kind !== 'script' || (team > 0 && p.team === team) ? [] : [{ faction: p.faction, color: p.colorOf === undefined ? p.color ?? p.slot - 1 : slots[p.colorOf - 1]?.color ?? p.slot - 1 }]);
}

const DIFFICULTY: Readonly<Record<string, string>> = { easiest: 'Easiest AI', easy: 'Easy AI', normal: 'Medium AI', hard: 'Hard AI' };

/** The two halves of the screen: your side (you and your team) and everyone else. Pure. */
export function loadSides(slots: readonly SkirmishSlotSetup[]): { mine: SkirmishSlotSetup[]; theirs: SkirmishSlotSetup[]; mineLabel: string; theirsLabel: string } {
  const me = slots.find((s) => s.kind === 'human');
  const team = me?.team ?? 0;
  const mine = slots.filter((s) => s === me || (team > 0 && s.team === team));
  const theirs = slots.filter((s) => !mine.includes(s));
  const theirTeams = new Set(theirs.map((s) => s.team ?? 0));
  const theirsLabel = theirTeams.size === 1 && !theirTeams.has(0) ? `Team ${[...theirTeams][0]}` : theirs.length === 1 ? 'Opponent' : 'Opponents';
  return { mine, theirs, mineLabel: team > 0 ? `Team ${team} · Your side` : 'Your side', theirsLabel };
}

/** The small line over a campaign mission's name: "Mission 3.3", and "Finale" for the campaign's last, whose number is the letter F. Pure. */
export const missionKind = (number: string): string => (number === 'F' ? 'Finale' : `Mission ${number}`);

export class LoadScreen {
  readonly el: HTMLElement;
  private state: LoadState = LOAD_START;
  private readonly canvas = h('canvas', { class: 'sh-load__canvas', 'aria-hidden': 'true' });
  private readonly kicker = h('div', { class: 'sh-label' });
  private readonly title = h('h1', { class: 'sh-load__title' });
  private readonly facts = h('p', { class: 'sh-load__facts' });
  private readonly teams = h('div', { class: 'sh-load__teams', 'aria-label': 'Players' });
  private readonly tip = h('p', { class: 'sh-load__tip' });
  private readonly fill = h('i', { class: 'sh-load__fill' });
  private readonly step = h('span', { class: 'sh-load__step', role: 'status', 'aria-live': 'polite' });
  private readonly pct = h('span', { class: 'sh-load__pct' });
  /** Shown only while the load waits on files: what is downloading and how much. */
  private readonly downloadText = h('span', {});
  private readonly downloadDetail = h('span', { class: 'sh-core__detail' });
  private readonly downloadNote = h('span', { class: 'sh-core__note', text: MORE_IN_PLAY });
  private readonly download = h('p', { class: 'sh-core sh-load__download', id: 'sh-load-download', hidden: true },
    this.downloadText, this.downloadDetail, this.downloadNote);
  private core: CoreState = CORE_OFF;
  private readonly bar = h('div', { class: 'sh-load__bar', role: 'progressbar', 'aria-label': 'Loading', 'aria-valuemin': '0', 'aria-valuemax': '100' }, this.fill);
  private redraw: (() => void) | null = null;
  private readonly updated = h('div', { class: 'sh-load__updated', role: 'alert', hidden: true },
    h('span', { text: UPDATED_TEXT }),
    h('button', { type: 'button', class: 'sh-btn sh-btn--primary', 'data-act': 'reload', title: 'Load the new version of the game. It opens at the main menu.', text: 'Reload', onclick: () => location.reload() }));
  /** Shown while the load cannot go on without a file the connection did not deliver; the load itself keeps asking. */
  private readonly offline = h('div', { class: 'sh-load__offline', role: 'alert', hidden: true },
    h('span', { text: WAITING_TEXT }),
    h('button', { type: 'button', class: 'sh-btn', 'data-act': 'reload', title: 'Reload the page. It opens at the main menu.', text: 'Reload', onclick: () => location.reload() }));
  private unwatchDecoders: (() => void) | null = null;
  private watch: ReturnType<typeof setInterval> | null = null;
  private movedAt = 0;

  /** `generalLine`: the line under a side's faction (generalView.ts `loadGeneralLine`: a general, "Standard" or "General unknown"), null for a side with none. */
  constructor(private readonly supplyIds: () => ReadonlySet<string>, private readonly generalLine: (s: SkirmishSlotSetup) => string | null = () => null,
    private readonly stale: () => Promise<boolean> = pageIsStale) {
    this.el = h('section', { class: 'sh-load', id: 'sh-load', hidden: true, 'aria-busy': 'true' },
      h('div', { class: 'sh-floor', 'aria-hidden': 'true' }),
      h('header', { class: 'sh-load__top' },
        h('div', { class: 'sh-load__map' }, marked('sh-load__mini', this.canvas), h('div', {}, this.kicker, this.title, this.facts)),
        wordmark()),
      this.teams,
      h('footer', { class: 'sh-load__bottom' },
        h('div', { class: 'sh-load__tipwrap' }, h('span', { class: 'sh-label', text: 'Tip' }), this.tip),
        h('div', { class: 'sh-load__progress' }, h('div', { class: 'sh-load__line' }, this.step, this.pct), this.bar, this.download, this.offline, this.updated)));
    new ResizeObserver(() => this.redraw?.()).observe(this.canvas);
  }

  /** Opens on a game about to load: the players now, the map as soon as it is known (`setMap`). */
  /** `title` is the map's name, or the mission's; `kind` is the small line over it: what is loading ("Skirmish", "Mission 3.3", "Finale"). */
  show(title: string, facts: string, slots: readonly SkirmishSlotSetup[], tip: string, kind = 'Skirmish', scripted: readonly ScriptedSide[] = []): void {
    this.state = LOAD_START;
    this.kicker.textContent = `${kind} · 2050`;
    this.title.textContent = title;
    this.facts.textContent = facts;
    this.tip.textContent = tip;
    const sides = loadSides(slots);
    // a mission whose whole enemy is scripted has no opponent slot: its script sides stand in the opponents' half
    const theirs = sides.theirs.length > 0 ? sides.theirs.map((s) => this.card(s)) : scripted.map((s) => this.scriptedCard(s));
    const per = Math.max(sides.mine.length, theirs.length, 1);
    this.teams.style.setProperty('--per', String(per));
    this.teams.replaceChildren(
      h('div', { class: 'sh-load__team sh-load__team--mine' }, h('span', { class: 'sh-label', text: sides.mineLabel }), h('ol', { class: 'sh-load__cards' }, ...sides.mine.map((s) => this.card(s)))),
      h('span', { class: 'sh-load__vs', text: 'vs' }),
      h('div', { class: 'sh-load__team' }, h('span', { class: 'sh-label', text: sides.theirsLabel }), h('ol', { class: 'sh-load__cards' }, ...theirs)));
    this.redraw = null;
    this.canvas.getContext('2d')?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.paint();
    this.el.hidden = false;
    this.updated.hidden = true;
    this.stopWatch();
    this.unwatchDecoders?.();
    this.unwatchDecoders = onDecoderWait((waiting) => { this.offline.hidden = !waiting; });
    this.movedAt = Date.now();
    this.watch = setInterval(() => { if (this.state.step !== 'done' && Date.now() - this.movedAt >= STALL_MS) void this.showIfUpdated(); }, STALL_MS / 2);
  }

  /** Says "reload" if the server now has another build than this page (asked when a load stalls or fails). */
  async showIfUpdated(): Promise<boolean> {
    if (!(await this.stale()) || this.el.hidden) return false;
    this.updated.hidden = false;
    return true;
  }

  private stopWatch(): void {
    if (this.watch !== null) clearInterval(this.watch);
    this.watch = null;
  }

  setMap(r: GeneratedMapResult, slots: readonly SkirmishSlotSetup[], title: string): void {
    this.title.textContent = title;
    const img = previewPixels({ map: r.map, heights: r.heights }, 200);
    const marks = r.map.startPositions.map((_, i) => {
      const s = slots.find((x) => x.start === i + 1);
      return { color: s === undefined ? null : (shownColors()[s.color]?.hex ?? null), label: '' };
    });
    this.redraw = () => drawPreview(this.canvas, img, r.map.startPositions, suppliesOf(r.map, this.supplyIds()), marks);
    this.redraw();
  }

  private card(s: SkirmishSlotSetup): HTMLElement {
    const who = s.kind === 'human' ? 'You' : (DIFFICULTY[s.difficulty ?? ''] ?? 'AI');
    return this.cardOf(s.faction, s.color, who, s.kind === 'human', `· Start ${s.start}`, this.generalLine(s), s.generalHidden === true);
  }

  private scriptedCard(s: ScriptedSide): HTMLElement { return this.cardOf(s.faction, s.color, 'Enemy forces', false, null, null, false); }

  private cardOf(faction: string | null | undefined, colorIndex: number, who: string, me: boolean, start: string | null, general: string | null, hidden: boolean): HTMLElement {
    const look = factionLookOf(faction) ?? 'random';
    const color = shownColors()[colorIndex];
    return h('li', { class: `sh-pcard${me ? ' sh-pcard--me' : ''}`, 'data-faction': look, style: `--pc:${color?.hex ?? '#888'}` },
      h('div', { class: 'sh-pcard__art' }, look === 'random' ? h('div', { class: 'sh-pcard__random' }, emblem('random', 56)) : artImg('portrait', SIGNATURE[look], 'sh-pcard__img')),
      h('i', { class: 'sh-pcard__strip' }),
      h('div', { class: 'sh-pcard__meta' },
        h('div', { class: 'sh-pcard__who' }, h('span', { text: who }), h('span', { class: 'sh-pcard__colour', text: color?.name ?? '' })),
        h('div', { class: 'sh-pcard__what' }, h('span', { class: 'sh-lamp' }), h('span', { text: look === 'random' ? 'Random' : FACTION_LABEL[look] }), start === null ? null : h('span', { class: 'sh-pcard__start', text: start })),
        general === null ? null : h('div', { class: 'sh-pcard__general', 'data-unknown': hidden ? 'true' : undefined, text: general })));
  }

  /** A step the shell itself reached (rules, map, start, done). */
  reach(step: LoadStep, part = 0): void { this.move(advance(this.state, step, part)); }
  /** A progress message from the App's map load. */
  message(text: string): void { this.move(onMessage(this.state, text)); }

  /** The background download's state: while it has files to fetch, the screen's note says how far the whole of it is. */
  setCore(s: CoreState): void { this.core = s; this.paint(); }

  private move(next: LoadState): void {
    if (next.fraction !== this.state.fraction || next.text !== this.state.text || next.download?.done !== this.state.download?.done || next.download?.files?.done !== this.state.download?.files?.done) this.movedAt = Date.now();
    this.state = next;
    this.paint();
  }

  private paint(): void {
    const pct = Math.round(this.state.fraction * 100);
    this.fill.style.width = `${pct}%`;
    this.bar.setAttribute('aria-valuenow', String(pct));
    this.step.textContent = this.state.text;
    this.pct.textContent = `${pct}%`;
    this.el.setAttribute('aria-busy', String(this.state.step !== 'done'));
    const d = this.state.download;
    this.download.hidden = d === undefined;
    if (d === undefined) return;
    // the MB beside the headline are this match's; the background download's own total goes under them, named as such
    this.downloadText.textContent = MATCH_WORDS;
    this.downloadNote.textContent = this.core.status !== 'running' ? MORE_IN_PLAY : `${coreWords(this.core)}: ${mbText(this.core.done, this.core.total, this.core.files)}. It carries on while you play.`;
    this.downloadDetail.textContent = `${d.done} of ${d.total} MB${d.files === undefined ? '' : ` · ${d.files.done} of ${d.files.total} files`}`;
  }

  get progress(): LoadState { return this.state; }

  hide(): void { this.el.hidden = true; this.redraw = null; this.stopWatch(); this.unwatchDecoders?.(); this.unwatchDecoders = null; }
}
