// The command table: `{ op, args }` to the function that applies it. The only place that knows every op.

import { heightBrush, heightRamp, paintAuto, paintBrush, paintFill, paintReplace, passBrush } from './brush';
import * as E from './entities';
import { mapResize, mapSymmetry, textureAdd, textureRemove, textureReorder } from './mapOps';
import type { Recorder } from './patch';
import { EditError } from './types';
import type { EditCommand } from './types';

export interface CommandResult { uids: string[] }

/** Ops that are a stroke: they take a `points` list and can be applied a few points at a time while the button is held. */
export const STROKE_OPS = ['height.brush', 'paint.brush', 'pass.brush'] as const;
export type StrokeOp = (typeof STROKE_OPS)[number];
export type StrokeCommand = Extract<EditCommand, { op: StrokeOp }>;

export function isStrokeOp(op: string): op is StrokeOp {
  return (STROKE_OPS as readonly string[]).includes(op);
}

export function applyStrokePoints(rec: Recorder, cmd: StrokeCommand, points: readonly [number, number][]): void {
  switch (cmd.op) {
    case 'height.brush': return heightBrush(rec, cmd.args, points);
    case 'paint.brush': return paintBrush(rec, cmd.args, points);
    case 'pass.brush': return passBrush(rec, cmd.args, points);
  }
}

/** Applies one command through the recorder. Throws `EditError` for a command that cannot be applied. */
export function runCommand(rec: Recorder, cmd: EditCommand): CommandResult {
  const one = (uid: string): CommandResult => ({ uids: [uid] });
  const none: CommandResult = { uids: [] };
  if (typeof cmd !== 'object' || cmd === null || typeof (cmd as { op?: unknown }).op !== 'string' || typeof (cmd as { args?: unknown }).args !== 'object' || (cmd as { args: unknown }).args === null) {
    throw new EditError(String((cmd as { op?: unknown } | null)?.op ?? '?'), 'a command is { op, args }');
  }
  switch (cmd.op) {
    case 'height.brush': case 'paint.brush': case 'pass.brush': applyStrokePoints(rec, cmd, cmd.args.points); return none;
    case 'height.ramp': heightRamp(rec, cmd.args); return none;
    case 'paint.fill': paintFill(rec, cmd.args); return none;
    case 'paint.replace': paintReplace(rec, cmd.args); return none;
    case 'paint.auto': paintAuto(rec, cmd.args); return none;
    case 'texture.add': textureAdd(rec, cmd.args); return none;
    case 'texture.remove': textureRemove(rec, cmd.args); return none;
    case 'texture.reorder': textureReorder(rec, cmd.args); return none;
    case 'object.place': return one(E.objectPlace(rec, cmd.args));
    case 'object.remove': E.objectRemove(rec, cmd.args); return none;
    case 'object.move': E.objectMove(rec, cmd.args); return none;
    case 'object.rotate': E.objectRotate(rec, cmd.args); return none;
    case 'object.set': E.objectSet(rec, cmd.args); return none;
    case 'object.duplicate': return one(E.objectDuplicate(rec, cmd.args));
    case 'object.scatter': return { uids: E.objectScatter(rec, cmd.args) };
    case 'object.erase': E.objectErase(rec, cmd.args); return none;
    case 'road.add': return one(E.roadAdd(rec, cmd.args));
    case 'road.set': E.roadSet(rec, cmd.args); return none;
    case 'road.remove': E.roadRemove(rec, cmd.args); return none;
    case 'bridge.add': return one(E.bridgeAdd(rec, cmd.args));
    case 'bridge.remove': E.bridgeRemove(rec, cmd.args); return none;
    case 'water.add': return one(E.waterAdd(rec, cmd.args));
    case 'water.set': E.waterSet(rec, cmd.args); return none;
    case 'water.remove': E.waterRemove(rec, cmd.args); return none;
    case 'water.flood': return one(E.waterFlood(rec, cmd.args));
    case 'player.add': E.playerAdd(rec, cmd.args); return none;
    case 'player.remove': E.playerRemove(rec, cmd.args); return none;
    case 'player.move': E.playerMove(rec, cmd.args); return none;
    case 'player.team': E.playerTeam(rec, cmd.args); return none;
    case 'ai.regenerate': E.aiRegenerate(rec); return none;
    case 'ai.lane.set': E.aiLaneSet(rec, cmd.args); return none;
    case 'ai.path.set': E.aiPathSet(rec, cmd.args); return none;
    case 'ai.path.unlock': E.aiPathUnlock(rec, cmd.args); return none;
    case 'ai.waypoint.add': E.aiWaypointAdd(rec, cmd.args); return none;
    case 'ai.waypoint.move': E.aiWaypointMove(rec, cmd.args); return none;
    case 'ai.waypoint.remove': E.aiWaypointRemove(rec, cmd.args); return none;
    case 'ai.area.set': E.aiAreaSet(rec, cmd.args); return none;
    case 'ai.area.unlock': E.aiAreaUnlock(rec, cmd.args); return none;
    case 'meta.set': E.metaSet(rec, cmd.args); return none;
    case 'map.resize': mapResize(rec, cmd.args); return none;
    case 'map.symmetry': mapSymmetry(rec, cmd.args); return none;
    default: throw new EditError(String((cmd as { op: string }).op), 'unknown command');
  }
}

/** Every op the model knows (the command-line tool lists them). */
export const ALL_OPS: readonly string[] = [
  'height.brush', 'height.ramp', 'paint.brush', 'paint.fill', 'paint.replace', 'paint.auto', 'texture.add', 'texture.remove', 'texture.reorder', 'pass.brush',
  'object.place', 'object.remove', 'object.move', 'object.rotate', 'object.set', 'object.duplicate', 'object.scatter', 'object.erase',
  'road.add', 'road.set', 'road.remove', 'bridge.add', 'bridge.remove', 'water.add', 'water.set', 'water.remove', 'water.flood',
  'player.add', 'player.remove', 'player.move', 'player.team',
  'ai.regenerate', 'ai.lane.set', 'ai.path.set', 'ai.path.unlock', 'ai.waypoint.add', 'ai.waypoint.move', 'ai.waypoint.remove', 'ai.area.set', 'ai.area.unlock',
  'meta.set', 'map.resize', 'map.symmetry',
];
