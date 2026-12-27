// Key dispatch: a key-down becomes an action (`@threat-command/client/input/keymap`, pure) and the action becomes a call on the app. This is the key chain that used to live in `app.ts`;
// the order of the old chain is `keyCommand`'s. Add an action's behaviour here, in `perform`.
import { keyCommand } from '@threat-command/client/input/keymap';
import type { Action, KeyEventLike, Keymap } from '@threat-command/client/input/keymap';
import type { BarCell } from '@threat-command/client/ui/controlBarModel';
import { isTypingTarget } from '../ui/fullscreen';

/** What the app lets a key do. Each member is one thing the old chain did inline. */
export interface KeyHost {
  skirmishLive(): boolean;
  /** A modal screen covers the match (`modalUp`): Tab is then the browser's, to walk its controls. */
  menuUp(): boolean;
  /** The command bar's cells when a button may answer (a skirmish with a selection and no placement), else null. */
  buttonCells(): readonly (BarCell | null)[] | null;
  pressButton(cell: BarCell): void;
  /** The hotkey of a dimmed button (a full queue, an upgrade already owned, a missing prerequisite): say why it cannot be used. */
  refuseButton(cell: BarCell): void;
  assignGroup(n: number): void;
  addToGroup(n: number): void;
  /** `held`: the press is a held key's auto-repeat, not a second press. */
  recallGroup(n: number, held: boolean): void;
  /** A building is waiting to be placed: Z and X turn it. */
  placing(): boolean;
  rotatePlacement(dir: 1 | -1): void;
  rotateView(delta: number): void;
  armAttackMove(): void;
  armGuard(): void;
  armGuardArea(): void;
  /** 2050 (K5): the patrol key arms a patrol; the clicks that follow give its points. */
  armPatrol(): void;
  /** 2050 (K5): every selected unit scatters. */
  scatter(): void;
  stop(): void;
  toggleMute(): void;
  cancel(): void;
  togglePause(): void;
  step(): void;
  toggleTuning(): void;
  toggleDebug(kind: 'paths' | 'ranges' | 'grid'): void;
  /** 2050 (K3): centre the view on the player's headquarters. */
  jumpToHq(): void;
  /** 2050 (K3): centre the view on the last alert; a second press goes back one, and the fifth wraps to the newest. */
  lastAlert(): void;
  /** 2050 (K3): select the next idle builder or gatherer (`worker`) or idle army unit (`army`), cycling. */
  selectIdle(kind: 'worker' | 'army'): void;
  /** 2050: every army unit of the player's, wherever it is; the camera stays. */
  selectAllArmy(): void;
  /** 2050 (K3): save the camera view in bookmark `n` (1-4), or go back to it. */
  saveBookmark(n: number): void;
  goBookmark(n: number): void;
}

/** Whether a modal screen is showing: an `aria-modal` element with nothing hidden above it. */
export function modalUp(doc: Pick<Document, 'querySelectorAll'>): boolean {
  return [...doc.querySelectorAll('[aria-modal="true"]')].some((el) => el.closest('[hidden]') === null);
}

const GROUP = /^group\.(recall|set|add)\.([1-9])$/;
const BOOKMARK = /^camera\.bookmark\.(set|go)\.([1-4])$/;

/** Handles a key-down; returns whether an action or button answered it. */
export function dispatchKey(km: Keymap, e: KeyEventLike & { preventDefault(): void }, host: KeyHost): boolean {
  const cmd = keyCommand(km, e, { skirmishLive: host.skirmishLive(), cells: host.buttonCells() });
  if (cmd === null) return false;
  if (cmd.type === 'button') { host.pressButton(cmd.cell); return true; }
  // a held key's auto-repeat says it once, not thirty times a second
  if (cmd.type === 'refused') { if (e.repeat !== true) host.refuseButton(cmd.cell); return true; }
  return perform(cmd.action, e, host);
}

function perform(a: Action, e: { preventDefault(): void; repeat?: boolean }, h: KeyHost): boolean {
  const g = GROUP.exec(a);
  if (g !== null) {
    const n = Number(g[2]);
    if (g[1] === 'set') { h.assignGroup(n); e.preventDefault(); } else if (g[1] === 'add') { h.addToGroup(n); e.preventDefault(); } else h.recallGroup(n, e.repeat === true);
    return true;
  }
  switch (a) {
    case 'camera.left': case 'camera.right': case 'camera.up': case 'camera.down': return true; // held keys scroll in the frame loop
    case 'placement.rotateLeft': case 'placement.rotateRight':
      if (h.placing()) h.rotatePlacement(a === 'placement.rotateRight' ? 1 : -1);
      return h.placing();
    case 'order.attackMove': h.armAttackMove(); return true;
    case 'order.guard': h.armGuard(); return true;
    case 'order.guardArea': h.armGuardArea(); return true;
    case 'order.patrol': h.armPatrol(); return true;
    case 'order.scatter': h.scatter(); return true;
    case 'order.stop': h.stop(); return true;
    case 'game.mute': h.toggleMute(); return true;
    case 'game.cancel': h.cancel(); return true;
    case 'game.pause': e.preventDefault(); h.togglePause(); return true;
    case 'game.step': h.step(); return true;
    case 'camera.rotateLeft': h.rotateView(-0.1); return true;
    case 'camera.rotateRight': h.rotateView(0.1); return true;
    case 'game.tuning': h.toggleTuning(); return true;
    case 'debug.paths': h.toggleDebug('paths'); return true;
    case 'debug.ranges': h.toggleDebug('ranges'); return true;
    case 'debug.grid': h.toggleDebug('grid'); return true;
    // F1 in the 2050 game: the shell's in-game key handler (ui/theme2050/hud.ts) opens the Field Manual before the key reaches here
    case 'help.manual': return false;
    case 'camera.hq': h.jumpToHq(); return true;
    case 'select.lastAlert':
      // Tab by default: outside a match, or on a screen over one, it stays the browser's and moves the focus
      if (!h.skirmishLive() || h.menuUp()) return false;
      e.preventDefault(); h.lastAlert(); return true;
    case 'select.idleWorker': h.selectIdle('worker'); return true;
    case 'select.idleArmy': h.selectIdle('army'); return true;
    case 'select.allArmy':
      if (isTypingTarget((e as { target?: unknown }).target)) return false; // in a name box Ctrl+A is the browser's select-all
      h.selectAllArmy(); e.preventDefault(); return true;
    default: {
      const b = BOOKMARK.exec(a);
      if (b === null) return false;
      e.preventDefault(); // F6..F9 are the browser's too (the address bar in some builds)
      const n = Number(b[2]);
      if (b[1] === 'set') h.saveBookmark(n); else h.goBookmark(n);
      return true;
    }
  }
}
