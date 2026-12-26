// Power targeting as data (Milestone 6b plan 7, "Targeting"): the cursor mode a power asks for, the range ring that follows the cursor, and the command a confirmed
// click becomes. Pure. The ring radius is the def's `RadiusCursorRadius` (mutation 28: a constant radius draws the wrong ring), the verdict colour is the sim's answer to
// `powerTargetVerdict`, and nothing here knows a ruleset id beyond the power it was given.
import type { Command, EnterCollideKind, ObjectId, Vec2, WeaponSlot } from '@threat-command/sim';
import { enterCommand } from './glaModel';
import type { TargetSpec } from './powerModel';

/** A targeting mode in progress: the power, what it needs, the ring to draw, and the objects it is fired from (the selection; empty for a shortcut). */
export interface TargetingState {
  power: string;
  target: TargetSpec;
  /** World units; 0 draws no ring. */
  radius: number;
  shortcut: boolean;
  sources: ObjectId[];
  /** GLA milestone: set for an enter-type button (hijack, car bomb, sabotage); `power` then names the button and a confirmed click walks `sources` into the target (`enterAndCollide`). */
  enter?: EnterCollideKind;
  /** GLA milestone: set for a `fireWeapon` button that takes a target (the Toxin Tractor's contaminate, Jarmen Kell's snipe): a click fires this slot at it. */
  fire?: WeaponSlot;
  /** Set for the Combat Chinook's drop button: a click sends `combatDrop` to the point or object clicked, from the selected Chinooks. */
  drop?: true;
  /** FI-5f: set for Fray's Tow button: a click on a wreck sends `towWreck` from the selected Tinkers. */
  tow?: true;
}

/** Aiming Fray's Tow (FI-5f): the selected Tinkers go for the wreck clicked. A wreck is a neutral object, so only neutral objects fit; the worker's verdict says which are free wrecks. */
export function startTowTargeting(command: string, selection: readonly ObjectId[]): TargetingState {
  return { power: command, target: { kind: 'target', position: false, enemy: false, ally: false, neutral: true }, radius: 0, shortcut: false, sources: [...selection], tow: true };
}

/** Aiming a Combat Drop button: the selected Chinooks fly to the point or object clicked and rappel their riders there (`combatDrop`). */
export function startDropTargeting(click: { target: TargetSpec }, command: string, selection: readonly ObjectId[]): TargetingState {
  return { power: command, target: click.target, radius: 0, shortcut: false, sources: [...selection], drop: true };
}

/** Aiming a weapon button (`fireWeapon` with a target): the selected units fire `slot` at the object or ground point clicked. */
export function startFireTargeting(click: { slot: WeaponSlot; target: TargetSpec }, command: string, selection: readonly ObjectId[]): TargetingState {
  return { power: command, target: click.target, radius: 0, shortcut: false, sources: [...selection], fire: click.slot };
}

/** Aiming an enter-type button: the selected units are the actors, the target is an object of the button's relations, there is no ring. */
export function startEnterTargeting(click: { enter: EnterCollideKind; target: TargetSpec }, command: string, selection: readonly ObjectId[]): TargetingState {
  return { power: command, target: click.target, radius: 0, shortcut: false, sources: [...selection], enter: click.enter };
}

export function startTargeting(click: { power: string; target: TargetSpec; radius: number; shortcut: boolean }, selection: readonly ObjectId[]): TargetingState {
  return { power: click.power, target: click.target, radius: click.radius, shortcut: click.shortcut, sources: click.shortcut ? [] : [...selection] };
}

/** What the cursor hovers over, as the client can tell without the ruleset: the ground, an object and its relation to the local player. */
export type Hover = { kind: 'ground'; pos: Vec2 } | { kind: 'object'; id: ObjectId; relation: 'enemy' | 'ally' | 'neutral'; pos: Vec2 };

export type CursorMode = 'ground' | 'enemy' | 'ally' | 'neutral';

/** The cursor a target spec shows over the ground: a position cursor, or the object kind's cursor when only an object fits. */
export function cursorModeOf(spec: TargetSpec): CursorMode {
  if (spec.kind === 'none' || spec.kind === 'enemyPlayer' || spec.kind === 'line' || spec.kind === 'selection') return 'ground'; // an enemy-player power (the hack) is picked from a list, never aimed
  if (spec.position) return 'ground';
  return spec.enemy ? 'enemy' : spec.ally ? 'ally' : 'neutral';
}

/**
 * Whether the hover could be a target at all, by the options alone (the red/green of the cursor before the sim's verdict arrives; the verdict wins when it does). Mirrors the
 * relations `powerTargetVerdict` allows: an object of an allowed relation, or any point when the button takes a position.
 */
export function hoverFits(spec: TargetSpec, hover: Hover): boolean {
  if (spec.kind === 'none' || spec.kind === 'selection') return true; // a selection power has no cursor, so any hover fits
  if (spec.kind === 'line') return hover.kind === 'ground'; // a line is drawn on the ground (lineTarget.ts)
  if (spec.kind === 'enemyPlayer') return false; // picked from a list (the hack picker), never by a click on the map
  if (hover.kind === 'ground') return spec.position;
  if (spec.position) return true;
  return (hover.relation === 'enemy' && spec.enemy) || (hover.relation === 'ally' && spec.ally) || (hover.relation === 'neutral' && spec.neutral);
}

export interface TargetRing { x: number; y: number; radius: number; valid: boolean }

/** The ring under the cursor, or null for a power without a radius or no hover. `verdict` is the sim's answer (null: fits), when one has come back for this hover. */
export function ringFor(state: TargetingState, hover: Hover | null, verdict?: string | null): TargetRing | null {
  if (hover === null || !(state.radius > 0)) return null;
  const valid = verdict === undefined ? hoverFits(state.target, hover) : verdict === null;
  return { x: hover.pos.x, y: hover.pos.y, radius: state.radius, valid };
}

/**
 * The command a click confirms, or null when the hover cannot be a target. A shortcut fires from the player's most ready module (`specialPowerShortcut`), the others from
 * the selected objects (`specialPower`). An object target carries its id and its own position is used by the sim; a ground target carries the position.
 */
export function confirmCommand(state: TargetingState, player: number, hover: Hover, yaw = 0): Command | null {
  if (state.target.kind === 'line') return null; // a line is not one click: lineCommand (lineTarget.ts) builds it from the press and the release
  if (!hoverFits(state.target, hover)) return null;
  if (state.enter !== undefined) return hover.kind === 'object' && state.sources.length > 0 ? enterCommand(player, state.sources, hover.id, state.enter) : null;
  if (state.tow === true) return hover.kind === 'object' && state.sources.length > 0 ? { type: 'towWreck', player, objects: [...state.sources], target: hover.id } : null;
  if (state.fire !== undefined) {
    return state.sources.length === 0 ? null : hover.kind === 'object'
      ? { type: 'fireWeapon', player, objects: [...state.sources], slot: state.fire, target: hover.id }
      : { type: 'fireWeapon', player, objects: [...state.sources], slot: state.fire, pos: { x: hover.pos.x, y: hover.pos.y } };
  }
  const aim: { target?: ObjectId; pos?: Vec2; yaw?: number } = hover.kind === 'object' ? { target: hover.id } : { pos: { x: hover.pos.x, y: hover.pos.y } };
  if (state.drop === true) return state.sources.length === 0 ? null : { type: 'combatDrop', player, objects: [...state.sources], ...aim };
  if (yaw !== 0) aim.yaw = yaw;
  return state.shortcut
    ? { type: 'specialPowerShortcut', player, power: state.power, ...aim }
    : { type: 'specialPower', player, objects: [...state.sources], power: state.power, ...aim };
}

/**
 * The command of a power that needs no cursor (`target.kind === 'none'`, or `'selection'`), fired at once on the click. A selection power sends the current selection as `objs`, the first
 * `max` of it (the sim refuses a longer list; the player who has selected more than the power takes gets the first ones, not a refusal).
 */
export function immediateCommand(click: { power: string; shortcut: boolean; target?: { kind: string; max?: number } }, player: number, selection: readonly ObjectId[]): Command {
  if (click.target?.kind === 'selection') {
    const objs = selection.slice(0, click.target.max ?? selection.length);
    return click.shortcut
      ? { type: 'specialPowerShortcut', player, power: click.power, objs }
      : { type: 'specialPower', player, objects: [...selection], power: click.power, objs };
  }
  return click.shortcut
    ? { type: 'specialPowerShortcut', player, power: click.power }
    : { type: 'specialPower', player, objects: [...selection], power: click.power };
}
