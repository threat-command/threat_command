// Input to commands (plan 11.1 `orders.ts`). Pure: the UI decides what was clicked, this decides what the sim is told.
import type { Command, GuardMode, ObjectId, Relationship } from '@threat-command/sim';

export type OrderAction =
  | { kind: 'smart'; ground: { x: number; y: number }; target: Target | null; queue?: boolean } // right-click; with `queue` (2050, Shift) the move or attack joins the unit's queue
  | { kind: 'attackMove'; ground: { x: number; y: number }; queue?: boolean }      // A, then click; with `queue` (2050, Shift) the attack-move joins the unit's queue
  | { kind: 'forceFire'; ground: { x: number; y: number }; target: Target | null } // Ctrl + right-click
  | { kind: 'guard'; at?: { x: number; y: number }; target?: ObjectId; mode?: GuardMode } // G, then a click on a friendly object (`target`) or the ground (`at`); with neither each unit guards where it stands
  | { kind: 'guardZone'; at: { x: number; y: number }; radius: number } // the 2050 Guard Area: the circle dragged out on the ground
  | { kind: 'patrol'; points: readonly { x: number; y: number }[] } // 2050 P, then clicks: the units attack-move through the points, again and again
  | { kind: 'scatter' }                                                            // 2050 X: each unit moves away from the group's centre
  | { kind: 'stop' };                                                              // S

/** `wreck` (2050) and `civilian` (a neutral building): what Ctrl + click attacks as an object, not as a spot on the ground. */
export interface Target { id: ObjectId; owner: number; x: number; y: number; wreck?: true; civilian?: true }

/** A neutral building that can be shot at. A shot at the ground beside it would not do: most weapons' splash hurts enemies only, so only an attack on the building itself burns it. */
export const isCivilianBuilding = (owner: number, kinds: readonly string[]): boolean => owner === 0 && kinds.includes('structure') && !kinds.includes('prop') && !kinds.includes('unattackable');
export interface SelectedUnit { id: ObjectId; x: number; y: number }

/**
 * Right-click on an enemy attacks it; on anything else it moves (to the ground point, or to an ally's position).
 * Ctrl + right-click force-fires at the target's position or the ground. A + click attack-moves. G guards each unit's
 * current position. S stops. An empty selection gives no commands.
 */
export function ordersFor(
  action: OrderAction, selection: readonly SelectedUnit[], player: number, relation: (a: number, b: number) => Relationship,
): Command[] {
  if (selection.length === 0) return [];
  const objects = selection.map((u) => u.id);
  switch (action.kind) {
    case 'stop':
      return [{ type: 'stop', player, objects }];
    case 'guard': {
      // EA `doGuardCommand` (GuiCommandTranslator.cpp:211-258): the object under the click (`MSG_DO_GUARD_OBJECT`, which follows it), else the click's ground point
      // (`MSG_DO_GUARD_POSITION`), one message for the whole selection, with the guard mode
      const mode = action.mode === undefined || action.mode === 'normal' ? {} : { mode: action.mode };
      if (action.target !== undefined) {
        // a unit does not guard itself: the rest of the selection guards it, and a lone guardee guards the spot it stands on
        const guards = selection.filter((u) => u.id !== action.target);
        if (guards.length > 0) return [{ type: 'guardObject', player, objects: guards.map((u) => u.id), target: action.target, ...mode }];
        return selection.map((u): Command => ({ type: 'guardPosition', player, objects: [u.id], at: { x: u.x, y: u.y }, ...mode }));
      }
      if (action.at !== undefined) return [{ type: 'guardPosition', player, objects, at: { ...action.at }, ...mode }];
      return selection.map((u): Command => ({ type: 'guardPosition', player, objects: [u.id], at: { x: u.x, y: u.y } }));
    }
    case 'guardZone':
      return [{ type: 'guardZone', player, objects, at: { ...action.at }, radius: action.radius }];
    case 'attackMove':
      return [{ type: 'attackMove', player, objects, to: { ...action.ground }, ...(action.queue === true ? { queue: true as const } : {}) }];
    case 'forceFire': {
      // a wreck is shot down as an object (any player may; it is neutral, never auto-targeted, and a plain right-click gathers or tows it)
      // a civilian building likewise: the player pointed at it, and ground fire's splash passes neutrals by
      if (action.target?.wreck === true || action.target?.civilian === true) return [{ type: 'attackObject', player, objects, target: action.target.id }];
      const at = action.target ? { x: action.target.x, y: action.target.y } : action.ground;
      return [{ type: 'attackPosition', player, objects, to: { ...at } }];
    }
    case 'smart': {
      const t = action.target;
      const queue = action.queue === true ? { queue: true as const } : {};
      if (t && relation(player, t.owner) === 'enemies') return [{ type: 'attackObject', player, objects, target: t.id, ...queue }];
      const to = t ? { x: t.x, y: t.y } : action.ground;
      return [{ type: 'move', player, objects, to: { ...to }, ...queue }];
    }
    case 'patrol':
      if (action.points.length === 0) return [];
      return [{ type: 'patrol', player, objects, points: action.points.map((p) => ({ x: p.x, y: p.y })) }];
    case 'scatter':
      return [{ type: 'scatter', player, objects }];
  }
}

/**
 * Shift on a command click (2050): the move, attack and attack-move commands in `commands` join each unit's queue (`queue: true`, K4); every other command is left as it is,
 * because only those three can be queued. A context order from the click path (`evaluateContext`, `contextOrders`) goes through this.
 */
export function queuedCommands(commands: readonly Command[]): Command[] {
  return commands.map((c): Command => (c.type === 'move' || c.type === 'attackObject' || c.type === 'attackMove' ? { ...c, queue: true } : c));
}

export type ClickMarkerKind = 'move' | 'attackMove' | 'attack';
export interface ClickMarker { kind: ClickMarkerKind; x: number; y: number }

/**
 * The marker an order leaves where it was given: the original's `createMoveHint` drops a hint at a move's destination (EA hides it after 40 frames), and an
 * attack gets a flash on its target. Orders that go nowhere (stop, guard) and an empty selection leave none.
 */
export function markerFor(
  action: OrderAction, selectionSize: number, player: number, relation: (a: number, b: number) => Relationship,
): ClickMarker | null {
  if (selectionSize === 0) return null;
  switch (action.kind) {
    case 'stop':
    case 'guard':
    case 'guardZone':
    case 'scatter':
      return null;
    case 'patrol': {
      const last = action.points[action.points.length - 1];
      return last === undefined ? null : { kind: 'attackMove', x: last.x, y: last.y };
    }
    case 'attackMove':
      return { kind: 'attackMove', x: action.ground.x, y: action.ground.y };
    case 'forceFire':
      return action.target ? { kind: 'attack', x: action.target.x, y: action.target.y } : { kind: 'attack', x: action.ground.x, y: action.ground.y };
    case 'smart': {
      const t = action.target;
      if (t && relation(player, t.owner) === 'enemies') return { kind: 'attack', x: t.x, y: t.y };
      return t ? { kind: 'move', x: t.x, y: t.y } : { kind: 'move', x: action.ground.x, y: action.ground.y };
    }
  }
}

/**
 * The marker for a list of commands the context-order path produced (the base-building right-click, `contextOrders`): an attack on an object flashes on that
 * object, a move marks its destination. Other orders (repair, enter, dock, rally, resume) go to a thing, not a place, and leave none.
 */
export function markerForCommands(commands: readonly Command[], objectPos: (id: ObjectId) => { x: number; y: number } | null): ClickMarker | null {
  for (const c of commands) {
    if (c.type === 'attackObject') {
      const p = objectPos(c.target);
      if (p) return { kind: 'attack', x: p.x, y: p.y };
    } else if (c.type === 'attackPosition') return { kind: 'attack', x: c.to.x, y: c.to.y };
    else if (c.type === 'attackMove') return { kind: 'attackMove', x: c.to.x, y: c.to.y };
  }
  for (const c of commands) if (c.type === 'move') return { kind: 'move', x: c.to.x, y: c.to.y };
  return null;
}
