// The in-game Escape menu as a state machine (WP-4F), with EA's rules for the key (QuitMenu.cpp, the `.wnd` UI's `shell.escape`): with a click mode armed (a placement, an aim, a
// guard, a rally point, an attack-move) Escape belongs to the game, which cancels the mode; otherwise it opens the menu and pauses the game; inside the menu it backs out one level,
// and from the top it closes the menu and resumes. Restart and Exit ask first. Pure: the view applies the effect.
import { keyCommand } from '@threat-command/client/input/keymap';
import type { KeyEventLike, Keymap } from '@threat-command/client/input/keymap';

export type EscapeScreen = 'closed' | 'menu' | 'options' | 'saves' | 'manual' | 'confirmRestart' | 'confirmExit' | 'confirmSurrender';
/** What the view must do: `pass` leaves the key to the game (it cancels the armed mode). */
export type EscapeEffect = 'none' | 'pass' | 'pause' | 'resume' | 'restart' | 'exit' | 'surrender';
/** `save` and `load` open the save screen (docs/plans/save-load.md section 8) in that mode; the view reads which from the action. `manual` opens the Field Manual. */
export type EscapeAction = 'open' | 'resume' | 'options' | 'save' | 'load' | 'manual' | 'back' | 'restart' | 'exit' | 'surrender' | 'confirm';

export interface EscapeStep { screen: EscapeScreen; effect: EscapeEffect }

/** The Escape key. `armed`: a click mode waits for its click. */
export function onEscapeKey(screen: EscapeScreen, armed: boolean): EscapeStep {
  switch (screen) {
    case 'closed': return armed ? { screen, effect: 'pass' } : { screen: 'menu', effect: 'pause' };
    case 'menu': return { screen: 'closed', effect: 'resume' };
    default: return { screen: 'menu', effect: 'none' };
  }
}

/** A button of the menu. */
export function onAction(screen: EscapeScreen, action: EscapeAction): EscapeStep {
  switch (action) {
    case 'open': return screen === 'closed' ? { screen: 'menu', effect: 'pause' } : { screen, effect: 'none' };
    case 'resume': return screen === 'closed' ? { screen, effect: 'none' } : { screen: 'closed', effect: 'resume' };
    case 'options': return screen === 'menu' ? { screen: 'options', effect: 'none' } : { screen, effect: 'none' };
    case 'manual': return screen === 'menu' ? { screen: 'manual', effect: 'none' } : { screen, effect: 'none' };
    case 'save':
    case 'load': return screen === 'menu' ? { screen: 'saves', effect: 'none' } : { screen, effect: 'none' };
    case 'back': return screen === 'closed' || screen === 'menu' ? { screen, effect: 'none' } : { screen: 'menu', effect: 'none' };
    case 'restart': return screen === 'menu' ? { screen: 'confirmRestart', effect: 'none' } : { screen, effect: 'none' };
    case 'exit': return screen === 'menu' ? { screen: 'confirmExit', effect: 'none' } : { screen, effect: 'none' };
    case 'surrender': return screen === 'menu' ? { screen: 'confirmSurrender', effect: 'none' } : { screen, effect: 'none' };
    case 'confirm':
      if (screen === 'confirmRestart') return { screen: 'closed', effect: 'restart' };
      if (screen === 'confirmExit') return { screen: 'closed', effect: 'exit' };
      if (screen === 'confirmSurrender') return { screen: 'closed', effect: 'surrender' };
      return { screen, effect: 'none' };
  }
}

/** The Surrender item's tooltip (ways to win). */
export const SURRENDER_TIP = 'Give up this match: your units and buildings are destroyed and you are out. Asks first.';

/**
 * What Surrender's confirm step says will happen, for the person's match: `allies` is how many other players are on their team, `enemySides` how many sides (a team, or a player on no
 * team) are against them. With allies they play on; alone against one side the match ends; in a free-for-all the others play on.
 */
export function surrenderText(allies: number, enemySides: number): string {
  const lose = 'Your units and buildings will be destroyed';
  if (allies > 0) return `${lose} and you will be out of this match. Your ${allies === 1 ? 'ally plays' : 'allies play'} on.`;
  if (enemySides <= 1) return `${lose} and the match ends: the enemy wins.`;
  return `${lose} and you will be out of this match. The others play on.`;
}

/** The person's match as `surrenderText` needs it: the game's slots, the person's first (player 1); a team over 0 is one side, a player on no team a side alone. */
export function sidesAround(slots: readonly { team?: number }[]): { allies: number; enemySides: number } {
  const mine = slots[0]?.team ?? 0;
  const others = slots.slice(1);
  const allied = (t: number | undefined): boolean => mine > 0 && t === mine;
  const enemy = new Set(others.map((x, i) => (allied(x.team) ? null : (x.team ?? 0) > 0 ? `team ${x.team}` : `player ${i}`)).filter((k) => k !== null));
  return { allies: others.filter((x) => allied(x.team)).length, enemySides: enemy.size };
}

/**
 * Keys the open menu answers itself, which never draw the "game is paused" line: Escape backs out, Tab moves between the items, Enter and Space press the one
 * in focus, and the arrows, Home, End and the page keys are left for moving about; so are the modifiers held alone.
 */
const MENU_KEYS: ReadonlySet<string> = new Set([
  'escape', 'tab', 'enter', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'home', 'end', 'pageup', 'pagedown',
  'shift', 'control', 'alt', 'altgraph', 'meta', 'os', 'capslock', 'fn', 'dead', 'unidentified', 'process',
]);

/**
 * Whether a key pressed on the open menu is one the game would have taken: the menu says the game is paused rather than dropping it without a word (solar.io's
 * playtest notes 11/28, item 7: "Open the menu, press F, nothing happens and nothing says the game is paused"). A bound action of the keymap counts (an order, a
 * group, a camera view, Ctrl+1), and so does any plain letter, digit or sign, since which command button a letter would press depends on the selection behind the
 * menu. The menu's own keys do not, nor do browser shortcuts (Cmd or Ctrl with a key the game leaves alone), nor a held key's auto-repeat: one line per press.
 */
export function isPausedGameKey(km: Keymap, e: KeyEventLike & { isComposing?: boolean }): boolean {
  if (e.repeat === true || e.isComposing === true) return false;
  if (MENU_KEYS.has(e.key.toLowerCase())) return false;
  if (keyCommand(km, e, { skirmishLive: true, cells: null }) !== null) return true;
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && e.altKey !== true;
}
