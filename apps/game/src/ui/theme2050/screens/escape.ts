// The in-game Escape menu (WP-4F): the game pauses behind it. Resume, Save game, Load game, Options, Field Manual, Restart, Surrender (ways to win: only while the person is in the match),
// Exit to the main menu; Restart, Surrender and Exit ask first. Its states and the Escape key's rules
// are escapeModel.ts; this file draws the current state and turns clicks into actions. Its heading says the game is paused, and a game key pressed on it (F for a Fusion
// Plant, 1 for a group) turns the line at its foot into "The game is paused. Press Esc to return to the game." instead of vanishing (solar.io's playtest notes 11/28, item 7).
import { button, h } from '../dom';
import { glyph } from '../glyphs';
import { SURRENDER_TIP, isPausedGameKey, onAction, surrenderText } from '../escapeModel';
import { keysEl } from '../helpView';
import { setTip, tipOf } from '../../tooltip';
import type { KeyEventLike, Keymap } from '@threat-command/client/input/keymap';
import type { EscapeAction, EscapeScreen, EscapeStep } from '../escapeModel';

const SAVE_TIP = 'Save this game to go on with it later';
/** The line at the menu's foot; once a game key was pressed on the menu, the state and then the way back ("Press Esc to return to the game."). */
const ESC_HINT = 'Esc returns to the game';
const PAUSED_STATE = 'The game is paused.';
const PAUSED_WAY_OUT = ['Press ', ' to return to the game.'] as const;

export class EscapeMenu {
  readonly el: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly confirm: HTMLElement;
  private readonly confirmTitle = h('h2', { class: 'sh-esc__ctitle' });
  private readonly confirmText = h('p', { class: 'sh-esc__ctext' });
  private readonly confirmYes: HTMLButtonElement;
  private readonly confirmBack: HTMLButtonElement;
  private readonly clock = h('span', { class: 'sh-esc__clock', id: 'sh-esc-clock' });
  private readonly mapLine = h('span', { class: 'sh-esc__map' });
  /** The Field Manual's key, beside its item (empty when none is bound). */
  private readonly manualKey = h('span', { class: 'sh-esc__key' });
  /** The foot line: "Esc returns to the game", or the paused line after a game key (a status, so a screen reader says it too). */
  private readonly hint = h('p', { class: 'sh-esc__hint', role: 'status', 'aria-live': 'polite', text: ESC_HINT });
  /** Game keys answered since the menu opened; each one restarts the line's flash. */
  private hints = 0;
  screen: EscapeScreen = 'closed';

  /** `apply` carries out a step's effect (pause, resume, restart, exit) and opens Options when the state says so. */
  constructor(private readonly apply: (step: EscapeStep) => void) {
    const item = (act: EscapeAction, label: string, g: Parameters<typeof glyph>[0], tip: string, o: { primary?: boolean; key?: HTMLElement; keyLabel?: string; cls?: string } = {}): HTMLButtonElement =>
      h('button', { type: 'button', class: `sh-esc__item${o.primary === true ? ' sh-esc__item--primary' : ''}${o.cls === undefined ? '' : ` ${o.cls}`}`, 'data-act': `esc-${act}`, title: tip, 'data-key': o.keyLabel, onclick: () => this.act(act) },
        glyph(g, 20), h('span', { text: label }), o.key ?? null);
    // a column of items: a tip beside the item, not over its neighbour
    this.menu = h('div', { class: 'sh-esc__menu', 'data-tip-side': 'right' },
      h('header', { class: 'sh-esc__head' }, h('h2', { class: 'sh-esc__title', id: 'sh-esc-title' }, glyph('pause', 18), h('span', { text: 'Game paused' })), h('div', { class: 'sh-esc__meta' }, this.mapLine, this.clock)),
      item('resume', 'Resume', 'resume', 'Back to the game where you left it', { primary: true, keyLabel: 'Esc' }),
      item('save', 'Save game', 'save', SAVE_TIP),
      item('load', 'Load game', 'load', 'Choose a saved game to play in place of this one'),
      item('options', 'Options', 'options', 'Sound, picture, controls and keys'),
      item('manual', 'Field Manual', 'manual', 'How the game works, every key, and each faction\'s units', { key: this.manualKey, keyLabel: 'F1' }),
      item('restart', 'Restart', 'restart', 'Play this game again from the start: the same map and players. Asks first.'),
      item('surrender', 'Surrender', 'surrender', SURRENDER_TIP, { cls: 'sh-esc__item--grave' }),
      item('exit', 'Exit to main menu', 'exit', 'End this game and go back to the main menu. Asks first.'),
      this.hint);
    this.confirmYes = button({ label: 'Yes', kind: 'danger', act: 'esc-confirm', title: 'Yes, go ahead', onClick: () => this.act('confirm') });
    this.confirmBack = button({ label: 'Back', act: 'esc-back', title: 'Back to the game menu, nothing changes', key: 'Esc', onClick: () => this.act('back') });
    this.confirm = h('div', { class: 'sh-esc__confirm', role: 'alertdialog', 'aria-modal': 'true' }, this.confirmTitle, this.confirmText,
      h('div', { class: 'sh-esc__cbuttons' }, this.confirmBack, this.confirmYes));
    this.el = h('div', { class: 'sh-esc', id: 'sh-escape', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Game menu' }, this.menu, this.confirm);
    this.setCanSurrender(false);
  }

  /** The save screen's mode, from the action that opened it. */
  savesMode: 'save' | 'load' = 'save';

  /** Runs an action through the state machine. */
  act(a: EscapeAction): void {
    if (a === 'save' || a === 'load') this.savesMode = a;
    this.step(onAction(this.screen, a));
  }

  /** The Save game item is off for a game that cannot be saved. */
  setCanSave(on: boolean): void {
    const b = this.menu.querySelector('[data-act="esc-save"]') as HTMLButtonElement | null;
    if (b === null) return;
    b.disabled = !on;
    setTip(b, on ? SAVE_TIP : 'This game cannot be saved');
  }

  /** A step from the machine (the key's or a button's). */
  step(s: EscapeStep): void {
    this.screen = s.screen;
    this.render();
    this.apply(s);
  }

  /** What the Surrender confirm says will follow (`surrenderText`): the other players on the person's team, and the sides against them. */
  private surrenderSides = { allies: 0, enemySides: 1 };

  /**
   * Surrender is on the menu only while the person can still give up (in a live match, not defeated, the game not over); `sides` words its confirm for their match. Set each time
   * the menu opens.
   */
  setCanSurrender(on: boolean, sides?: { allies: number; enemySides: number }): void {
    const b = this.menu.querySelector('[data-act="esc-surrender"]') as HTMLButtonElement | null;
    if (b !== null) b.hidden = !on;
    if (sides !== undefined) this.surrenderSides = sides;
  }

  setInfo(map: string, clock: string): void { this.mapLine.textContent = map; this.clock.textContent = clock; }

  /**
   * A key pressed while the menu holds the keys: one the game would have taken (`isPausedGameKey`) on the menu itself says the game is paused, once per press.
   * The key goes no further either way (the in-game bar stops it). True when the line was shown.
   */
  gameKey(km: Keymap, e: KeyEventLike & { isComposing?: boolean }): boolean {
    if (this.screen !== 'menu' || !isPausedGameKey(km, e)) return false;
    this.sayPaused();
    return true;
  }

  /**
   * The foot line says the game is paused (the state on its first line, the way back on its second), with a flash that restarts at each press: two names of one
   * animation, so no reflow is forced. The line keeps room for both lines all along, so the menu does not move when it changes.
   */
  sayPaused(): void {
    if (this.hints === 0) this.hint.replaceChildren(h('strong', { text: PAUSED_STATE }), h('span', {}, ` ${PAUSED_WAY_OUT[0]}`, keysEl('Esc'), PAUSED_WAY_OUT[1]));
    this.hints++;
    this.hint.classList.toggle('sh-esc__hint--paused', true);
    this.hint.dataset.flash = String(this.hints % 2);
  }

  /** Back to the quiet line (the menu closed, or another screen took its place). */
  private quietHint(): void {
    if (this.hints === 0) return;
    this.hints = 0;
    this.hint.textContent = ESC_HINT;
    this.hint.classList.toggle('sh-esc__hint--paused', false);
    delete this.hint.dataset.flash;
  }

  /** The key that opens the Field Manual in a game, shown on its item; null: none. */
  setManualKey(label: string | null): void {
    this.manualKey.replaceChildren(...(label === null ? [] : [keysEl(label)]));
    const b = this.menu.querySelector('[data-act="esc-manual"]');
    if (b !== null) setTip(b, tipOf(b)?.text ?? '', label);
  }

  render(): void {
    const sc = this.screen;
    this.el.hidden = sc === 'closed' || sc === 'options' || sc === 'saves' || sc === 'manual';
    this.menu.hidden = sc !== 'menu';
    this.confirm.hidden = sc !== 'confirmRestart' && sc !== 'confirmExit' && sc !== 'confirmSurrender';
    this.confirm.dataset.tone = sc === 'confirmSurrender' ? 'grave' : '';
    if (sc !== 'menu') this.quietHint();
    if (sc === 'confirmRestart') {
      this.confirmTitle.textContent = 'Restart this game?'; this.confirmText.textContent = 'The same map and players, from the start. This game is lost.'; (this.confirmYes.querySelector('.ed-btn__label') as HTMLElement).textContent = 'Restart';
      setTip(this.confirmYes, 'Start again from the beginning. This game is lost.');
    }
    if (sc === 'confirmExit') {
      this.confirmTitle.textContent = 'Leave this game?'; this.confirmText.textContent = 'The game ends and you return to the main menu.'; (this.confirmYes.querySelector('.ed-btn__label') as HTMLElement).textContent = 'Exit game';
      setTip(this.confirmYes, 'End the game and go to the main menu');
    }
    if (sc === 'confirmSurrender') {
      this.confirmTitle.textContent = 'Surrender?'; this.confirmText.textContent = surrenderText(this.surrenderSides.allies, this.surrenderSides.enemySides); (this.confirmYes.querySelector('.ed-btn__label') as HTMLElement).textContent = 'Surrender';
      setTip(this.confirmYes, 'Give up the match now: your units and buildings are destroyed and you are out');
    }
    if (sc === 'menu') (this.menu.querySelector('[data-act="esc-resume"]') as HTMLElement | null)?.focus({ preventScroll: true });
    if (sc === 'confirmRestart' || sc === 'confirmExit') this.confirmYes.focus({ preventScroll: true });
    // giving up cannot be taken back: Back has the focus, so an Enter pressed out of habit keeps the match
    if (sc === 'confirmSurrender') this.confirmBack.focus({ preventScroll: true });
  }
}
