// The in-game music player's view: a music button and a skip button side by side at the top right of the screen during a match (no track name or progress there: the names are in the playlist), and a panel that opens on a click with the
// match playlist (play, turn on or off, reorder by drag or by arrows, volume, reset to default, each track's credit). It draws `MusicController` and holds no music state of its own.
// One view for both games: music/panel.css gives it the 2050 shell's look under `data-game-theme="u2050"` and a Zero Hour control-bar look otherwise.
//
// No hotkeys: every control is a button or an input, so it cannot clash with a command hotkey. Keys typed with the player focused never reach the game's hotkeys.
import type { MusicController, PlaylistRow } from './controller';
import './panel.css';

type Attrs = Record<string, string | boolean | number | ((e: Event) => void)>;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'text') e.textContent = String(v);
    else if (k === 'class') e.className = String(v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false) e.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null) e.append(c);
  return e;
}

const SVG = 'http://www.w3.org/2000/svg';
const PATHS: Record<string, string> = {
  note: 'M9 3v10.2A3 3 0 1 0 11 16V6.5l6-1.5v6.2A3 3 0 1 0 19 14V2z',
  skip: 'M4 4l9 6-9 6zM14 4h2.5v12H14z',
  up: 'M4 13l6-6 6 6',
  down: 'M4 7l6 6 6-6',
  grip: 'M7 4h2v2H7zM11 4h2v2h-2zM7 9h2v2H7zM11 9h2v2h-2zM7 14h2v2H7zM11 14h2v2h-2z',
  reset: 'M4 10a6 6 0 1 1 2 4.5M4 5v5h5',
};
function icon(name: keyof typeof PATHS): SVGSVGElement {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 20 20');
  s.setAttribute('class', 'mp-icon');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', PATHS[name] as string);
  const stroked = name === 'up' || name === 'down' || name === 'reset';
  p.setAttribute('fill', stroked ? 'none' : 'currentColor');
  if (stroked) { p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); }
  s.append(p);
  return s;
}

export const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class MusicPanel {
  readonly root: HTMLElement;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly skipBtn: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly list = el('ol', { class: 'mp-list', 'aria-label': 'Match playlist' });
  private readonly count = el('span', { class: 'mp-head__count' });
  private readonly shuffleBtn: HTMLButtonElement;
  private readonly volume: HTMLInputElement;
  private readonly volumeOut = el('output', { class: 'mp-vol__out' });
  private open = false;
  private rowKey = '';
  private dragId: string | null = null;
  private visible = false;
  private readonly onOutside = (e: Event): void => { if (this.open && !this.root.contains(e.target as Node)) this.setOpen(false); };
  private readonly unsub: () => void;

  constructor(parent: HTMLElement, private readonly c: MusicController) {
    this.toggleBtn = el('button', { type: 'button', class: 'mp-toggle', 'data-act': 'music-toggle', title: 'Music: choose the tracks, their order and the volume', 'aria-label': 'Music playlist', 'aria-expanded': 'false', 'aria-haspopup': 'true', onclick: () => this.setOpen(!this.open) }, icon('note'));
    this.skipBtn = el('button', { type: 'button', class: 'mp-skip', 'data-act': 'music-skip', title: 'Skip to the next track', 'aria-label': 'Skip track', onclick: () => this.c.skip() }, icon('skip'));
    this.volume = el('input', { type: 'range', class: 'mp-vol__range', min: '0', max: '100', step: '1', 'aria-label': 'Music volume', oninput: () => { this.c.setVolume(Number(this.volume.value) / 100); this.paintVolume(); } });
    this.shuffleBtn = el('button', { type: 'button', class: 'mp-shuffle', 'data-act': 'music-shuffle', onclick: () => this.c.shuffle() });
    this.panel = el('section', { class: 'mp-panel', hidden: true, 'aria-label': 'Music' },
      el('header', { class: 'mp-head' }, el('h2', { class: 'mp-head__title', text: 'Match music' }), this.count),
      el('div', { class: 'mp-mode' }, this.shuffleBtn),
      this.list,
      el('footer', { class: 'mp-foot' },
        el('label', { class: 'mp-vol' }, el('span', { class: 'mp-vol__label', text: 'Volume' }), this.volume, this.volumeOut),
        el('button', { type: 'button', class: 'mp-reset', 'data-act': 'music-reset', title: 'Back to the default playlist: every track on, in the original order', onclick: () => this.c.reset() }, icon('reset'), 'Reset to default')));
    this.root = el('div', { class: 'mp', id: 'music-player', hidden: true, 'data-open': '0' }, el('div', { class: 'mp-bar' }, this.toggleBtn, this.skipBtn), this.panel);
    // keys typed over the player never reach the game's hotkeys (its handler is on the window); the mouse is the canvas's, which the player sits above
    for (const t of ['keydown', 'keyup']) this.root.addEventListener(t, (e) => { e.stopPropagation(); });
    parent.append(this.root);
    document.addEventListener('pointerdown', this.onOutside, true);
    this.unsub = c.onChange(() => { this.rowKey = ''; });
  }

  private setOpen(on: boolean): void {
    this.open = on;
    this.panel.hidden = !on;
    this.root.dataset.open = on ? '1' : '0';
    this.toggleBtn.setAttribute('aria-expanded', String(on));
    this.rowKey = '';
    if (on) this.paint();
  }

  get isOpen(): boolean { return this.open; }

  /** Once per render frame: shows the player during a match, and keeps the skip button and the list current. */
  frame(live: boolean): void {
    this.c.poll();
    const show = live && this.c.active();
    if (show !== this.visible) {
      this.visible = show;
      this.root.hidden = !show;
      if (!show) this.setOpen(false);
    }
    if (!show) return;
    this.skipBtn.disabled = this.c.rows().length === 0;
    if (this.open) this.paint();
  }

  private paintVolume(): void { this.volumeOut.textContent = `${Math.round(this.c.volume() * 100)}%`; }

  private paint(): void {
    const rows = this.c.rows();
    const key = rows.map((r) => `${r.id}|${r.enabled ? 1 : 0}|${r.playing ? 1 : 0}|${r.canDisable ? 1 : 0}`).join(';');
    if (key !== this.rowKey) {
      this.rowKey = key;
      this.list.replaceChildren(...rows.map((r) => this.row(r, rows.length)));
      this.count.textContent = `${rows.filter((r) => r.enabled).length} of ${rows.length} on`;
    }
    const shuffled = this.c.shuffled();
    this.shuffleBtn.textContent = shuffled ? 'Shuffled' : 'In your order · Play shuffled';
    this.shuffleBtn.disabled = shuffled;
    this.shuffleBtn.title = shuffled ? 'The playlist plays in random order. Move a track to play in your own order.' : 'Back to random order (keeps which tracks are on)';
    if (document.activeElement !== this.volume) { this.volume.value = String(Math.round(this.c.volume() * 100)); this.paintVolume(); }
  }

  private row(r: PlaylistRow, total: number): HTMLElement {
    const check = el('input', {
      type: 'checkbox', class: 'mp-on', 'aria-label': `Play ${r.title}`, 'data-act': 'music-enable', title: r.enabled && !r.canDisable ? 'At least one track stays on' : r.enabled ? 'On: click to leave this track out' : 'Off: click to play this track again',
      onchange: () => { this.c.setEnabled(r.id, check.checked); },
    });
    check.checked = r.enabled;
    check.disabled = r.enabled && !r.canDisable;
    const sub = [r.artist, r.durationS > 0 ? clock(r.durationS) : ''].filter((s) => s !== '').join(' · ');
    const li = el('li', { class: 'mp-row', 'data-id': r.id, 'data-playing': r.playing ? '1' : '0', 'data-off': r.enabled ? '0' : '1', draggable: 'true' },
      el('span', { class: 'mp-grip', title: 'Drag to reorder', 'aria-hidden': 'true' }, icon('grip')),
      check,
      el('button', { type: 'button', class: 'mp-pick', 'data-act': 'music-play', disabled: !r.enabled, title: r.enabled ? `Play ${r.title}` : 'Turn the track on to play it', onclick: () => { this.c.play(r.id); } },
        el('span', { class: 'mp-pick__mark', 'aria-hidden': 'true' }),
        el('span', { class: 'mp-pick__text' }, el('span', { class: 'mp-pick__title', text: r.title }), el('span', { class: 'mp-pick__sub', text: sub }))),
      el('span', { class: 'mp-move' },
        el('button', { type: 'button', class: 'mp-arrow', 'data-act': 'music-up', 'aria-label': `Move ${r.title} up`, title: r.index === 0 ? 'Already the first track' : `Play ${r.title} one place earlier`, disabled: r.index === 0, onclick: () => this.c.move(r.id, -1) }, icon('up')),
        el('button', { type: 'button', class: 'mp-arrow', 'data-act': 'music-down', 'aria-label': `Move ${r.title} down`, title: r.index === total - 1 ? 'Already the last track' : `Play ${r.title} one place later`, disabled: r.index === total - 1, onclick: () => this.c.move(r.id, 1) }, icon('down'))),
      r.credit === '' ? null : el('span', { class: 'mp-credit', title: r.creditLong, text: r.credit }));
    li.addEventListener('dragstart', (e) => { this.dragId = r.id; e.dataTransfer?.setData('text/plain', r.id); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; li.classList.add('mp-row--drag'); });
    li.addEventListener('dragend', () => { this.dragId = null; li.classList.remove('mp-row--drag'); for (const x of this.list.children) x.classList.remove('mp-row--over'); });
    li.addEventListener('dragover', (e) => { if (this.dragId === null) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; li.classList.add('mp-row--over'); });
    li.addEventListener('dragleave', () => li.classList.remove('mp-row--over'));
    li.addEventListener('drop', (e) => { e.preventDefault(); const id = this.dragId; this.dragId = null; if (id !== null && id !== r.id) this.c.moveTo(id, r.index); });
    return li;
  }

  dispose(): void {
    document.removeEventListener('pointerdown', this.onOutside, true);
    this.unsub();
    this.root.remove();
  }
}
