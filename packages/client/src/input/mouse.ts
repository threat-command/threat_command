// The mouse model, as data. EA has two (`TheGlobalData->m_useAlternateMouse`, the Options menu's "Alternate Mouse Setup", Options.ini `UseAlternateMouse`):
//
//   default (Alternate Mouse off, EA's default)         left click = the context command, or select;  right click = deselect (or cancel what is armed)
//   alternate (Alternate Mouse on, this engine's old)   left click = select;                          right click = the context command
//
// Default model, the left click on a point (SelectionXlat.cpp:599-911 `MSG_MOUSE_LEFT_CLICK` then CommandXlat.cpp:3741-3792, the same click read twice):
//   - over an object, `contextCommandForNewSelection` (SelectionInfo.cpp:185-248) asks `evaluateContextCommand` (context.ts) whether the click means something to the selection;
//     if it does the click is the command (attack the enemy, enter the transport or the building, repair, dock ...), otherwise the object is selected (an own unit or structure that
//     has nothing to do with the selection is what the player meant to pick);
//   - over the ground, nothing is selected and the click is a move (or the rally point of a selected producer);
//   - Ctrl is EA's force-attack mode (`MSG_META_BEGIN_FORCEATTACK`): fire at the object or the ground, friendly or not; Alt is force-move, Shift prefer-selection.
// The alternate model's left click only selects (SelectionInfo.cpp:198: "context sensitive commands never apply when selecting in alternate mouse mode"; CommandXlat.cpp:3767), and its
// right click is the old context order (`contextOrders`).
//
// "Double Click Guard" (`m_doubleClickAttackMove`, CommandXlat.cpp:3661 and :3724) is a double click of the model's COMMAND button on the ground: the left in the default model, the right
// in the alternate one.
//
// Guard (GuiCommandTranslator.cpp:211-258 `doGuardCommand`): after the Guard button, a click on an object guards that object (`MSG_DO_GUARD_OBJECT`), a click on the ground guards the
// point (`MSG_DO_GUARD_POSITION`). EA's stock buttons carry no object-target option, so its own game only ever guards the point; here a friendly object is guarded (it is what
// the Zero Hour player expects, and the sim has the state: `guardObject`), and an enemy or neutral object under the click is the point under it, as in EA. Pure.
import type { Command } from '@threat-command/sim';
import { evaluateContext } from './context';
import type { ContextEnv, ContextKind, ContextTarget, ContextUnit } from './context';
import type { ArmedKind } from './armed';

export type MouseModel = 'default' | 'alternate';
export const mouseModelOf = (alternate: boolean): MouseModel => (alternate ? 'alternate' : 'default');

/** The modifier keys EA binds to its click modes (CommandMap.ini): Ctrl force-attack, Alt force-move, Shift prefer-selection. */
export interface ClickKeys { ctrl: boolean; alt: boolean; shift: boolean }
export const NO_KEYS: Readonly<ClickKeys> = { ctrl: false, alt: false, shift: false };

export type LeftClickResult =
  /** The click is an order. */
  | { type: 'commands'; kind: ContextKind; commands: Command[] }
  /** The click picks the own object under it (the selection rules take over: a double click picks every unit of its type on screen). */
  | { type: 'select' }
  /** The click looks at the one object under it that is not the player's (an enemy the selection cannot attack, a neutral, an ally): the panel shows it, it takes no orders. */
  | { type: 'inspect' }
  /** Nothing happens (ground with nothing selected). */
  | { type: 'ignore' };

/** The left click on a point in the DEFAULT model: the context command, else the own object under it, else the one other object to look at, else nothing. */
export function defaultLeftClick(selection: readonly ContextUnit[], ground: { x: number; y: number }, target: ContextTarget | null, env: ContextEnv, keys: ClickKeys = NO_KEYS): LeftClickResult {
  const v = evaluateContext(selection, ground, target, env, { forceAttack: keys.ctrl, forceMove: keys.alt, preferSelection: keys.shift });
  if (v.commands.length > 0) return { type: 'commands', kind: v.kind, commands: v.commands };
  if (target !== null && target.owner === env.player) return { type: 'select' };
  // no order fits and the click is on one object that is not the player's (an enemy the selection cannot attack, a neutral, an ally): the selection translator picks it, to be looked at
  // (SelectionXlat.cpp:703 `newCountEnemies == 1`); it never takes orders
  if (target !== null) return { type: 'inspect' };
  return { type: 'ignore' };
}

/** What a right click does. In the default model it deselects (SelectionXlat.cpp:1040-1048); an armed mode or a placement takes it first (they cancel, and keep the selection). */
export type RightClickAction = 'deselect' | 'command';
export const rightClickAction = (model: MouseModel): RightClickAction => (model === 'alternate' ? 'command' : 'deselect');

/** The button whose double click on the ground guards, when "Double Click Guard" is on. */
export const doubleClickButton = (model: MouseModel): 'left' | 'right' => (model === 'alternate' ? 'right' : 'left');

/** The id to hand `guardObject`: the object under the Guard click when it is the player's or an ally's; null means "guard the point". */
export function guardTargetOf(target: { id: number; owner: number } | null, env: Pick<ContextEnv, 'player' | 'relation'>): number | null {
  if (target === null) return null;
  return target.owner === env.player || env.relation(env.player, target.owner) === 'allies' ? target.id : null;
}

export type CursorKind = 'arrow' | 'select' | 'move' | 'attack' | 'attackMove' | 'guard' | 'enter' | 'capture' | 'dock' | 'repair' | 'salvage' | 'rally' | 'cannot';

/** The cursor art each kind of verdict gets (EA's hint messages: MOVETO, ATTACK_OBJECT, ENTER, DOCK, DO_REPAIR/RESUME_CONSTRUCTION, SET_RALLY_POINT ...). A capture is EA's enter; the 2050 game gives it its own (`cursorFor`). */
const CURSOR_OF: Readonly<Record<ContextKind, CursorKind>> = {
  attack: 'attack', forceAttack: 'attack', move: 'move', resume: 'repair', repair: 'repair', dock: 'dock', getRepaired: 'dock', enter: 'enter', garrison: 'enter', getHealed: 'enter', salvage: 'salvage', flush: 'move',
  rally: 'rally', select: 'select', none: 'arrow',
  hijack: 'enter', carBomb: 'enter', sabotage: 'enter', tap: 'enter', latch: 'enter', capture: 'enter', hackVehicle: 'enter', stealCash: 'enter', hackBuilding: 'enter',
};

export interface CursorQuery {
  model: MouseModel;
  /** A Guard or Attack Move button waiting for its click. */
  armed: ArmedKind;
  selection: readonly ContextUnit[];
  /** The ground under the mouse, or null when the mouse is over nothing the ground ray hits. */
  ground: { x: number; y: number } | null;
  /** The object under the mouse (any object, a selected one too). */
  target: ContextTarget | null;
  env: ContextEnv;
  keys: ClickKeys;
}

/**
 * The cursor under the mouse: what a click would do, so the player sees attack, move, enter, repair ... before pressing (EA changes the cursor from the same evaluation,
 * `MSG_MOUSEOVER_*_HINT`). Over an own object nothing fits, the cursor is the select one (SelectionXlat.cpp:584); with Ctrl and nobody able to fire it is the no-go one.
 */
export function cursorFor(q: CursorQuery): CursorKind {
  if (q.armed === 'guard') return 'guard';
  if (q.armed === 'attackMove') return 'attackMove';
  const own = q.target !== null && q.target.owner === q.env.player;
  const mine = q.selection.filter((u) => u.owner === q.env.player);
  if (q.ground === null && q.target === null) return 'arrow';
  if (mine.length === 0) return own ? 'select' : 'arrow';
  if (q.keys.ctrl && !mine.some((u) => u.armed !== false)) return 'cannot';
  // the alternate model's cursor shows what its RIGHT click would do; its left click selects, so the select cursor wins over an own object
  const alt = q.model === 'alternate';
  const v = evaluateContext(q.selection, q.ground ?? { x: q.target?.x ?? 0, y: q.target?.y ?? 0 }, q.target, q.env, { forceAttack: q.keys.ctrl, forceMove: q.keys.alt, preferSelection: q.keys.shift, legacy: alt });
  if (alt && v.kind === 'move' && q.target !== null) return own ? 'select' : 'arrow';
  if (v.kind === 'select') return own ? 'select' : 'arrow';
  // the 2050 game's capture or claim has its own art (objectives O11); Zero Hour keeps EA's enter cursor for it
  if (v.kind === 'capture' && q.env.objectives === true) return 'capture';
  return CURSOR_OF[v.kind];
}
