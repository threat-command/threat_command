// The front door (docs/plans/two-paths.md section 3): two box covers, one per game, the design solar.io approved in docs/skins/2050/ui (mockups.html "Landing", design-notes.md
// view 1). Plain DOM over our own key art, mounted by main.ts before any worker, game data or 3D scene exists. Choosing a game navigates to `?game=<id>`: the page reloads into
// that game, which is how a game is switched (no in-place teardown).
import './frontDoor.css';
import cover2050 from './art/2050-commander.webp';
import coverZh from './art/original-commander.webp';
import { gameUrl, lastGame, rememberGame } from './route';
import { SERVER_INSTALL_ENABLED } from '@threat-command/client/data/serverInstall';
import { createZhSource } from './zhSource';
import { NEEDS_MOUSE, ZH_SCOPE } from '../boot/needs';
import { servedBytes, sizeText } from '../content/releaseSize';
import type { GameId } from './route';

type Kid = Node | string;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: Kid[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls !== '') e.className = cls;
  e.append(...kids);
  return e;
};
const svg = (markup: string): HTMLElement => {
  const e = el('span', 'fd-ico');
  e.setAttribute('aria-hidden', 'true');
  e.innerHTML = `<svg viewBox="0 0 24 24">${markup}</svg>`;
  return e;
};
const ICON_DOWN = '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>';
const ICON_FOLDER = '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>';
// the threat_command glyph tile (design-notes "wordmark")
const TILE = '<svg class="fd-tile" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="2" fill="#ff8a1f"/><path d="M12 6.5v14.8c0 2.3 1.1 3.4 3.4 3.4h1.4M7.6 12h9.2" stroke="#1c1005" stroke-width="3.4" fill="none"/><rect x="19.4" y="21.7" width="6.6" height="3.4" fill="#1c1005"/></svg>';

/** The door's two games, in screen order, with the key that picks each (the design's 1 and 2). */
export const DOOR_KEYS: Readonly<Record<string, GameId>> = { '1': '2050', '2': 'zh' };

/** The game whose button is the primary (orange) one and that Enter starts: the one played last, or 2050 on a first visit (it needs nothing installed). */
export const primaryGame = (last: GameId | null): GameId => last ?? '2050';

export interface FrontDoorOptions {
  /** The page's query string (kept so `qa=` survives the switch). */
  search: string;
  /** Navigate to a URL; location.assign in the page, a spy in tests. */
  navigate(url: string): void;
  storage?: Storage;
  /** The size of the 2050 game's files, for its card; the served release's by default (null: this build has none). */
  releaseBytes?(): Promise<number | null>;
  /** Does the server have Zero Hour data? Defaults to the dev data endpoint's status probe (loaded after the door is up); a test passes its own. */
  probeServerData?(): Promise<boolean>;
}

/** The card's line about the 2050 game's files. Until the size is known, and when the server cannot be reached, it is true without one. */
export const FILES_WORDS = 'Art and sound download in this browser.';
export const filesWords = (size: string): string => `${size} of art and sound. You choose when it downloads.`;

export interface FrontDoor { root: HTMLElement; choose(game: GameId): void }

export function mountFrontDoor(parent: HTMLElement, o: FrontDoorOptions): FrontDoor {
  const choose = (game: GameId): void => {
    rememberGame(game, o.storage);
    o.navigate(gameUrl(o.search, game));
  };
  let primary = primaryGame(lastGame(o.storage));

  const playButton = (game: GameId, label: string, key: string, onPick?: () => void): HTMLButtonElement => {
    const kbd = el('kbd', '', key);
    kbd.setAttribute('aria-hidden', 'true');
    const b = el('button', 'fd-btn', el('span', 'fd-btn-label', label), kbd);
    b.type = 'button';
    b.dataset.game = game;
    b.addEventListener('click', (e) => { e.stopPropagation(); onPick?.(); choose(game); });
    return b;
  };
  const cover = (src: string): HTMLElement => {
    const img = el('img', '');
    img.src = src;
    img.alt = '';
    img.decoding = 'async';
    const f = el('figure', 'fd-cover');
    f.setAttribute('aria-hidden', 'true');
    f.append(img);
    return f;
  };
  // A card is a cover with its title, line and button set on the art's dark ground, and a quiet footer saying where the game comes from. Clicking anywhere on the art plays.
  const card = (game: GameId, cls: string, src: string, body: Kid[], foot: HTMLElement): HTMLElement => {
    const titleId = `fd-${game}-title`;
    const c = el('article', `fd-choice ${cls}`, cover(src), el('div', 'fd-cover-body', ...body), foot);
    c.dataset.game = game;
    c.setAttribute('aria-labelledby', titleId);
    c.querySelector('h2')!.id = titleId;
    c.addEventListener('click', (e) => { if (!(e.target as Element).closest('.fd-foot')) choose(game); });
    return c;
  };

  // 2050: wide card, landscape art
  const play2050 = playButton('2050', 'Play 2050', '1');
  const faction = (id: string, name: string, what: string): HTMLElement => el('span', `fd-fac fd-fac-${id}`, el('i', 'fd-lamp'), el('b', '', name), el('span', 'fd-fac-d', what));
  const files = el('span', 'fd-foot-text', FILES_WORDS);
  files.id = 'fd-2050-files';
  const g2050 = card('2050', 'fd-2050', cover2050, [
    el('h2', 'fd-title-2050', '2050'),
    el('p', 'fd-lede', 'A near-future war of drones, exoframes and directed energy. Runs in this browser.'),
    el('div', 'fd-actions', play2050,
      el('p', 'fd-factions', faction('argent', 'Argent', 'high-tech coalition'), faction('kiln', 'Kiln', 'industrial bloc'), faction('fray', 'Fray', 'scavenger insurgency'), faction('null-directive', 'Null Directive', 'machine civilisation'))),
    el('p', 'fd-about', 'An original game on the same new engine: our own factions, units, maps, art and sound, inspired by classic base-building RTS. Free, with open-source code; its art and sound are free for non-commercial use. No other game needed.'),
  ], el('p', 'fd-foot', svg(ICON_DOWN), el('span', 'fd-label', 'Game files'), files));
  // the size is the release's own (every file the game can ask for), read after the door is up
  void (o.releaseBytes ?? servedBytes)().then((bytes) => { files.textContent = bytes === null ? 'Come with this page.' : filesWords(sizeText(bytes)); }, () => { /* the line stays as it is */ });

  // Zero Hour: portrait card sized from its art; the button and footer follow the install state, read from the library after the door is up (docs/plans/two-paths.md 3.1),
  // so nothing here delays the door and the importer is never loaded
  // the server's own copy of Zero Hour (the dev data endpoint), offered beside the player's own install only where the probe answers; choosing the player's own install is remembered
  // where the server has one too, so it stops being used behind the player's back. A public build has none of this (`SERVER_INSTALL_ENABLED` is false and the module is not bundled).
  const server = SERVER_INSTALL_ENABLED ? createZhSource({
    probe: o.probeServerData ?? (async () => (await import('@threat-command/client/data/httpDirectory')).probeDevData().then((r) => r !== null)),
    play: () => choose('zh'),
    ...(o.storage ? { storage: o.storage } : {}),
  }) : null;
  const playZh = playButton('zh', 'Play Zero Hour', '2', () => server?.ownInstallChosen());
  const status = el('span', 'fd-foot-text fd-status', 'Checking your game data…');
  status.id = 'fd-install-status';
  const manageBtn = el('button', 'fd-link', 'Manage');
  manageBtn.type = 'button';
  manageBtn.id = 'fd-install-manage';
  const zh = card('zh', 'fd-zh', coverZh, [
    el('h2', 'fd-title-zh', 'Zero Hour ', el('span', '', '(original)')),
    el('p', 'fd-lede', 'Uses your own copy of the original game.'),
    el('p', 'fd-scope', ZH_SCOPE),
    el('div', 'fd-actions', ...(server ? [server.button] : []), playZh),
    ...(server ? [server.note] : []),
    el('p', 'fd-about', 'A new engine built for the web, not the original program. It plays Zero Hour skirmishes with the maps, units, art and sound from your copy. Fan project, not affiliated with EA.'),
  ], el('p', 'fd-foot', svg(ICON_FOLDER), el('span', 'fd-label', 'Your copy'), status, manageBtn));

  const refresh = async (): Promise<void> => {
    try {
      const lib = await import('../intake/library');
      const state = await lib.inspectLibrary();
      status.textContent = state.kind === 'none' ? 'Not chosen yet' : lib.cardLine(state);
      status.dataset.state = state.kind === 'installed' ? state.install.status.kind : state.kind;
      playZh.querySelector('.fd-btn-label')!.textContent = state.kind === 'none' ? 'Choose your game folder' : 'Play Zero Hour';
    } catch (e) {
      status.textContent = `Not available in this window: ${e instanceof Error ? e.message : String(e)}`;
      status.dataset.state = 'unavailable';
    }
  };
  void refresh();
  void server?.refresh();
  manageBtn.addEventListener('click', () => {
    void Promise.all([import('../intake/library'), import('../intake/manage'), import('../intake/intake')]).then(async ([lib, manage, intake]) => {
      const state = await lib.inspectLibrary();
      manage.mountManage({
        parent: root, state, onClose: () => void refresh(), onPlay: () => choose('zh'),
        onIntake: (opts) => intake.mountIntake({ parent: root, ...opts, onInstalled: () => choose('zh'), onCancel: () => void refresh() }),
      });
    });
  });

  const head = el('header', 'fd-top', el('div', 'fd-wordmark'), el('p', 'fd-top-note', 'Choose what to play. You can switch later from the main menu.'));
  head.firstElementChild!.innerHTML = `${TILE}<span class="fd-wm-text">threat<b>_</b>command</span>`;
  const h1 = el('h1', 'fd-sr', 'Choose a game');
  const keys = el('p', 'fd-keys');
  keys.innerHTML = 'Press <kbd>1</kbd> or <kbd>2</kbd> to choose, <kbd>Tab</kbd> to move, <kbd>Enter</kbd> to confirm, <kbd>Alt</kbd>+<kbd>Enter</kbd> for full screen.';

  // on a touch screen or at a phone's width only (frontDoor.css), above both games
  const needs = el('p', 'fd-needs', NEEDS_MOUSE);
  needs.id = 'fd-needs';
  const own = [head, h1, needs, el('div', 'fd-choices', el('div', 'fd-grid', g2050, zh)), el('footer', 'fd-bot', keys)];
  const root = el('div', 'fd', ...own);
  root.id = 'front-door';
  parent.append(root);
  // 1 and 2 pick a game; Enter starts the primary one unless a button has focus (the buttons are real buttons, so Tab and Enter reach them as usual). Ignored while Manage or
  // the intake is open: both mount inside the door, after its own children.
  window.addEventListener('keydown', (e) => {
    if (!root.isConnected || e.metaKey || e.ctrlKey || e.altKey || root.childElementCount > own.length) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const game = DOOR_KEYS[e.key];
    if (game !== undefined) { e.preventDefault(); choose(game); return; }
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) choose(primary);
  });
  // the primary button follows the remembered game; recomputed when Back returns to the door from the browser's page cache, whose DOM still shows the game before
  const showPrimary = (): void => {
    primary = primaryGame(lastGame(o.storage));
    for (const b of [play2050, playZh]) b.classList.toggle('fd-btn-primary', b.dataset.game === primary);
    (primary === 'zh' ? playZh : play2050).focus({ preventScroll: true });
  };
  showPrimary();
  window.addEventListener('pageshow', (e) => { if (e.persisted && root.isConnected) { showPrimary(); void refresh(); void server?.refresh(); } });
  return { root, choose };
}
