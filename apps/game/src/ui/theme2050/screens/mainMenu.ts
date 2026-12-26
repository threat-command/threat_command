// The 2050 main menu (WP-4F; docs/skins/2050/ui view 3): the wordmark, a numbered menu on the left, and a faction spotlight at the right (its signature render, its line and
// its general commands) that turns every 8 seconds, all over a slow flight across a generated 2050 map (backdrop.ts). Skirmish is the first and largest entry; Play last setup
// appears once a setup has been played; Options and Credits open as a side sheet, the Field Manual over the flight. Keys: the arrows move through the menu, Enter chooses, the
// number keys choose directly, F1 opens the Field Manual, Alt+Enter toggles full screen.
import { h } from '../dom';
import { emblem } from '../glyphs';
import { FACTION_KEYS, FACTION_LABEL, SIGNATURE, generalsLine } from '../factions';
import { artImg } from '../icons';
import { keysEl } from '../helpView';
import { setTip, tipOf } from '../../tooltip';
import type { FactionKey } from '../factions';

export interface MainMenuActions {
  skirmish(): void;
  /** The guided first game (ui/theme2050/firstGame). */
  firstGame(): void;
  /** The campaign screen (ui/theme2050/campaign): the story missions, act by act. */
  campaign?(): void;
  /** The challenges list (ui/theme2050/challenges): eight set battles with a goal. */
  challenges?(): void;
  lastSetup(): void;
  /** Save and load: the save screen in load mode. */
  loadGame(): void;
  replays?(): void;
  profile?(): void;
  /** The Field Manual (also F1 on this menu). */
  manual(): void;
  editor(): void;
  options(): void;
  credits(): void;
  /** The Field Manual at its About and terms page (the first-run terms, screens/terms.ts), from the foot. */
  about(): void;
  fullScreen(): void;
  changeGame(): void;
}

export interface DownloadChange { label: string; title: string; act(): void }

interface Item { act: keyof MainMenuActions; label: string; line: string; primary?: boolean }

/** The drawn wordmark: an orange tile with "t_" and the working title, its underscore in the signal colour (design-notes.md, item 13: a draft until the name is settled). */
export function wordmark(): HTMLElement {
  const NS = 'http://www.w3.org/2000/svg';
  const tile = document.createElementNS(NS, 'svg');
  tile.setAttribute('viewBox', '0 0 32 32');
  tile.setAttribute('class', 'sh-wm__tile');
  tile.setAttribute('aria-hidden', 'true');
  tile.innerHTML = '<rect width="32" height="32" rx="2" fill="#ff8a1f"/><path d="M10.5 8v12.2c0 2 1 2.8 2.9 2.8h1.6M7.5 12.5h7" fill="none" stroke="#1c1005" stroke-width="3.2" stroke-linecap="square"/><path d="M18 23h7" stroke="#1c1005" stroke-width="3.2"/>';
  return h('div', { class: 'sh-wm' }, tile, h('span', { class: 'sh-wm__text' }, 'threat', h('b', { text: '_' }), 'command'));
}

export class MainMenu {
  readonly el: HTMLElement;
  private readonly caption = h('p', { class: 'sh-menu__caption', id: 'sh-backdrop-caption' });
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly lastLine = h('span', { class: 'sh-mi__d' });
  private readonly spotName = h('div', { class: 'sh-spot__name' });
  private readonly spotId = h('p', { class: 'sh-spot__id' });
  private readonly spotCmds = h('p', { class: 'sh-spot__cmds' });
  private readonly spot: HTMLElement;
  private readonly spotTabs = new Map<FactionKey, HTMLButtonElement>();
  /** Each faction's signature render, made once; the one shown fades in over the others. */
  private readonly spotArt = new Map<FactionKey, HTMLImageElement>();
  private spotAt = 0;
  private spotTimer = 0;
  private identities: Readonly<Record<FactionKey, string>> = { argent: '', kiln: '', fray: '', 'null-directive': '' };
  private generals: readonly { faction: string; label: string }[] = [];
  /** The Field Manual's key (the keymap's `help.manual`), named in the foot and answered here. */
  private manualKey: { label: string | null; matches(e: KeyboardEvent): boolean } = { label: 'F1', matches: (e) => e.key === 'F1' && !e.shiftKey && !e.ctrlKey && !e.metaKey };
  private readonly manualHint = h('span', { class: 'sh-menu__key' });
  private readonly coreText = h('span', {});
  private readonly coreDetail = h('span', { class: 'sh-core__detail' });
  private readonly coreNote = h('span', { class: 'sh-core__note' });
  /** The other way to have the files (content/downloadChoice.ts): stop and download as you play, or download everything now. */
  private readonly coreBtn = h('button', { type: 'button', class: 'sh-menu__about sh-core__act', 'data-act': 'downloads-change', title: 'Change how the game files download', hidden: true, onclick: () => this.coreAct?.() });
  private coreAct: (() => void) | null = null;
  /** The game files' quiet line (content/coreDownload.ts); hidden once every file is here. */
  private readonly core = h('div', { class: 'sh-core', id: 'sh-menu-core', role: 'status', 'aria-live': 'off', hidden: true }, this.coreText, this.coreDetail, this.coreNote, this.coreBtn);
  private readonly aboutBtn: HTMLButtonElement;

  constructor(private readonly act: MainMenuActions) {
    const items: Item[] = [
      { act: 'skirmish', label: 'Skirmish', line: 'You against up to 7 AI players on one map.', primary: true },
      { act: 'firstGame', label: 'First game', line: 'A guided game against a gentle AI: build, gather, train and win, one step at a time.' },
      { act: 'campaign', label: 'Campaign', line: 'The story of the Marches, one mission at a time. Act 1 opens with Argent.' },
      { act: 'challenges', label: 'Challenges', line: 'Eight set battles with a goal. Earn bronze, silver or gold.' },
      { act: 'lastSetup', label: 'Play last setup', line: '' },
      { act: 'loadGame', label: 'Load game', line: 'Continue a saved game.' },
      { act: 'replays', label: 'Replays', line: 'Watch a finished skirmish from any side.' },
      { act: 'profile', label: 'Profile', line: 'See your skirmishes and wins by faction and general.' },
      { act: 'manual', label: 'Field Manual', line: 'How the game works, every key, and each faction\'s units.' },
      { act: 'editor', label: 'Map editor', line: 'Make, generate and test your own maps.' },
      { act: 'options', label: 'Options', line: 'Sound, picture and controls.' },
      { act: 'credits', label: 'Credits', line: 'Who made what, and the licences.' },
      { act: 'fullScreen', label: 'Full screen', line: 'Fill the screen. Press Alt+Enter any time.' },
      { act: 'changeGame', label: 'Change game', line: 'Back to the choice of 2050 or Zero Hour (original).' },
    ];
    // a column of items: a tip beside the item, not over its neighbour
    const list = h('ul', { class: 'sh-menu__list', 'data-tip-side': 'right' }, ...items.filter((it) => this.act[it.act] !== undefined).map((it) => {
      // its tooltip is its line (the key, its number, is set by `number`)
      const b = h('button', { type: 'button', class: `sh-mi${it.primary === true ? ' sh-mi--primary' : ''}`, 'data-act': it.act, title: it.line === '' ? 'Play the setup you played last again' : it.line, onclick: () => this.act[it.act]?.() },
        h('span', { class: 'sh-mi__n' }),
        h('span', { class: 'sh-mi__t', text: it.label }),
        it.act === 'lastSetup' ? this.lastLine : h('span', { class: 'sh-mi__d', text: it.line }));
      this.buttons.set(it.act, b);
      return h('li', {}, b);
    }));
    for (const k of FACTION_KEYS) this.spotArt.set(k, artImg('render', SIGNATURE[k], 'sh-spot__img'));
    this.spot = h('div', { class: 'sh-spot', 'data-faction': 'argent', 'aria-live': 'polite' },
      h('div', { class: 'sh-spot__art', 'aria-hidden': 'true' }, ...this.spotArt.values()),
      this.spotName, this.spotId, this.spotCmds,
      h('div', { class: 'sh-spot__nav', role: 'group', 'aria-label': 'Factions' }, ...FACTION_KEYS.map((k) => {
        const b = h('button', { type: 'button', 'data-faction': k, 'data-act': `spot-${k}`, 'aria-pressed': 'false', title: `Show ${FACTION_LABEL[k]} here: its picture, its line and its generals`, onclick: () => { this.showFaction(FACTION_KEYS.indexOf(k)); this.restartTimer(); } },
          h('span', { class: 'sh-lamp' }), FACTION_LABEL[k]);
        this.spotTabs.set(k, b);
        return b;
      })));
    // About and terms stays in the footer, out of the numbered menu.
    this.aboutBtn = h('button', { type: 'button', class: 'sh-menu__about', 'data-act': 'about', title: 'About Threat Command and its terms: no warranty, no support, your data and privacy', onclick: () => this.act.about() }, 'About and terms');
    this.el = h('section', { class: 'sh-menu', id: 'sh-main-menu', hidden: true, 'data-screen': 'menu' },
      h('div', { class: 'sh-menu__col' },
        h('header', { class: 'sh-menu__brand' }, wordmark(),
          h('div', { class: 'sh-menu__mode' }, h('span', { class: 'sh-tag sh-tag--sig', text: '2050' }),
            h('span', { class: 'sh-menu__factions' }, ...FACTION_KEYS.map((k) => h('span', { 'data-faction': k }, h('span', { class: 'sh-lamp' }), FACTION_LABEL[k]))))),
        h('nav', { class: 'sh-menu__nav', 'aria-label': 'Main menu' }, list),
        this.core,
        h('footer', { class: 'sh-menu__foot' },
          h('span', {}, h('kbd', { text: '↑' }), h('kbd', { text: '↓' }), ' to move, ', h('kbd', { text: 'Enter' }), ' to choose'),
          this.manualHint,
          this.aboutBtn,
          this.caption)),
      this.spot);
    this.el.addEventListener('keydown', (e) => this.key(e));
    this.setManualKey(this.manualKey.label, this.manualKey.matches);
    this.number();
    this.showFaction(0);
  }

  /** The numbers 01, 02 ... of the entries shown, and each one's keys in its tooltip: its number (0 for the tenth item), and the Field Manual's and full screen's own keys. */
  private number(): void {
    let n = 0;
    for (const [act, b] of this.buttons) {
      const li = b.parentElement;
      if (li !== null && li.hidden) continue;
      (b.querySelector('.sh-mi__n') as HTMLElement).textContent = String(++n).padStart(2, '0');
      const keys = [n <= 10 ? String(n % 10) : null, act === 'manual' ? this.manualKey.label : null, act === 'fullScreen' ? 'Alt+Enter' : null].filter((k) => k !== null);
      setTip(b, tipOf(b)?.text ?? '', keys.length === 0 ? null : keys.join(' or '));
    }
  }

  private visible(): HTMLButtonElement[] { return [...this.buttons.values()].filter((b) => b.parentElement?.hidden !== true); }

  private key(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement) return;
    const list = this.visible();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      list[(at + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus();
    } else if (/^[0-9]$/.test(e.key)) {
      list[(Number(e.key) || 10) - 1]?.click();
    } else if (this.manualKey.matches(e)) {
      // the Field Manual's key in a game opens it here too (and never the browser's own help)
      e.preventDefault();
      this.act.manual();
    }
    // Alt+Enter (full screen) is the page-wide key in ui/fullscreen.ts, not this menu's
  }

  /** The Field Manual's key: its label for the foot (null: none bound) and the test of a key press. */
  setManualKey(label: string | null, matches: (e: KeyboardEvent) => boolean): void {
    this.manualKey = { label, matches };
    this.manualHint.replaceChildren(...(label === null ? [] : [keysEl(label), ' Field Manual']));
    this.manualHint.hidden = label === null;
    this.number();
  }

  /** Each faction's one line (the ruleset's description of it, factions.ts `identityOf`), shown in the spotlight. */
  setIdentities(i: Readonly<Record<FactionKey, string>>): void { this.identities = i; this.showFaction(this.spotAt); }

  /** The ruleset's generals: the spotlight names its faction's. */
  setGenerals(generals: readonly { faction: string; label: string }[]): void { this.generals = generals; this.showFaction(this.spotAt); }

  /** Play last setup shows when there is one, with a line that says what it is. */
  setLastSetup(line: string | null): void {
    const li = this.buttons.get('lastSetup')?.parentElement;
    if (li !== null && li !== undefined) li.hidden = line === null;
    this.lastLine.textContent = line ?? '';
    const b = this.buttons.get('lastSetup');
    if (b !== undefined) setTip(b, line === null ? 'Play the setup you played last again' : `Play the last setup again: ${line}`);
    this.number();
  }

  private showFaction(i: number): void {
    this.spotAt = (i + FACTION_KEYS.length) % FACTION_KEYS.length;
    const k = FACTION_KEYS[this.spotAt] as FactionKey;
    this.spot.dataset.faction = k;
    this.spotName.replaceChildren(emblem(k, 18), h('span', { text: FACTION_LABEL[k] }));
    this.spotId.textContent = this.identities[k];
    this.spotCmds.textContent = generalsLine(this.generals, k);
    for (const [key, b] of this.spotTabs) b.setAttribute('aria-pressed', String(key === k));
    for (const [key, img] of this.spotArt) img.classList.toggle('is-on', key === k);
  }

  private restartTimer(): void {
    window.clearInterval(this.spotTimer);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true) return;
    this.spotTimer = window.setInterval(() => this.showFaction(this.spotAt + 1), 8000);
  }

  /** `focus`: the entry that takes the focus (the one a screen it opened returns to); Skirmish by default. */
  show(focus: keyof MainMenuActions = 'skirmish'): void {
    this.el.hidden = false;
    this.restartTimer();
    (focus === 'about' ? this.aboutBtn : this.buttons.get(focus))?.focus({ preventScroll: true });
  }

  hide(): void { this.el.hidden = true; window.clearInterval(this.spotTimer); }

  /** `change`: the line's one button, the player's other choice. */
  setCore(line: { text: string; detail: string; note: string } | null, change: DownloadChange | null = null): void {
    this.core.hidden = line === null;
    this.coreBtn.hidden = change === null;
    this.coreAct = change?.act ?? null;
    if (change !== null && this.coreBtn.textContent !== change.label) { this.coreBtn.textContent = change.label; setTip(this.coreBtn, change.title); }
    this.coreText.textContent = line?.text ?? '';
    this.coreDetail.textContent = line?.detail ?? '';
    this.coreNote.textContent = line?.note ?? '';
  }

  /** The line under the flight: which map it is. */
  setCaption(text: string): void { this.caption.textContent = text; }
}
