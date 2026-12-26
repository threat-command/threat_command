// The in-game mod chip (docs/plans/mod-app.md 3.6, AC3: "the HUD names the mod"): a small button over the battlefield that says which mod the running game plays and opens this
// game's mod app (the options' `modsUrl`/`modsTab`, through the bridge's mods port). Both games' HUDs mount it: the 2050 bar beside its map and clock (theme2050/hud.css), Zero
// Hour's `.wnd` UI in the top right corner of the view, clear of EA's art and its countdowns (styles.css). What it says is `hudModChip` (modsStatus.ts), pure; this is the DOM.
//
// The port's changes (a save in the mod app, a live apply, a game start) only mark the chip; it repaints on the next frame, so a live apply that is sent in the same task as
// the save it follows is never shown as "next game" for a moment.
import { hudModChip, hudModText } from '../modsStatus';
import type { HudModChip } from '../modsStatus';
import type { WndModsPort } from './wnd/ports';

export class ModChip {
  readonly el: HTMLButtonElement;
  private readonly lamp: HTMLElement;
  private readonly kicker: HTMLElement;
  private readonly name: HTMLElement;
  private readonly count: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly stop: () => void;
  private dirty = true;
  private live = false;
  /** What the chip shows now; null while hidden. */
  shown: HudModChip | null = null;

  constructor(private readonly port: WndModsPort | undefined, extraClass = '') {
    const span = (cls: string): HTMLElement => { const e = document.createElement('span'); e.className = cls; return e; };
    this.el = document.createElement('button');
    this.el.type = 'button';
    this.el.className = `mod-chip${extraClass === '' ? '' : ` ${extraClass}`}`;
    this.el.dataset.act = 'mod-chip';
    this.el.hidden = true;
    this.lamp = span('mod-chip__lamp');
    this.lamp.setAttribute('aria-hidden', 'true');
    this.kicker = span('mod-chip__k');
    this.kicker.textContent = 'Mod';
    this.name = span('mod-chip__name');
    this.count = span('mod-chip__n');
    this.tag = span('mod-chip__tag');
    this.el.append(this.lamp, this.kicker, this.name, this.count, this.tag);
    // a mouse click leaves no focus behind, so the game's keys (Escape, Space, the hotkeys) work as soon as the player is back; a keyboard press keeps it where it was
    this.el.addEventListener('click', (e: MouseEvent) => { this.port?.open(); if (e.detail > 0) this.el.blur(); });
    this.stop = this.port?.onChange?.(() => { this.dirty = true; }) ?? (() => undefined);
  }

  /** Once per frame: `live` is a game on screen with nothing over it. The chip shows then, when it has something to say. */
  frame(live: boolean): void {
    if (live === this.live && !this.dirty) return;
    this.live = live;
    this.dirty = false;
    const port = this.port;
    const chip = live && port !== undefined && port.inGame !== undefined ? hudModChip(port.status(), port.inGame()) : null;
    this.shown = chip;
    this.el.hidden = chip === null;
    if (chip === null) return;
    this.el.dataset.tone = chip.tone;
    this.el.title = chip.title;
    this.el.setAttribute('aria-label', `${hudModText(chip)}. ${chip.title}`);
    this.kicker.hidden = !chip.prefix;
    this.name.textContent = chip.name;
    this.count.textContent = chip.count ?? '';
    this.count.hidden = chip.count === null;
    this.tag.textContent = chip.tag?.text ?? '';
    this.tag.hidden = chip.tag === null;
    if (chip.tag !== null) this.tag.dataset.tone = chip.tag.tone;
  }

  dispose(): void {
    this.stop();
    this.el.remove();
  }
}
