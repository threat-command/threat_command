import type { MapSrcV0 } from '@threat-command/packs';
import type { Recorder } from './patch';
import type { EditCommand, EntityList } from './types';
type Args<O extends EditCommand['op']> = Extract<EditCommand, {
    op: O;
}>['args'];
/** World extent of the playable area. */
export declare function extentOf(doc: MapSrcV0): {
    w: number;
    h: number;
};
/** The next free uid of a list among the uids in use: the prefix of the list and one more than the largest number. */
export declare function nextUidIn(used: Iterable<string>, list: EntityList): string;
export declare function allUids(doc: MapSrcV0): string[];
export declare function nextUid(doc: MapSrcV0, list: EntityList): string;
export declare function indexOfUid(doc: MapSrcV0, list: EntityList, uid: string, op: string): number;
export declare function objectPlace(rec: Recorder, a: Args<'object.place'>): string;
export declare function objectRemove(rec: Recorder, a: Args<'object.remove'>): void;
export declare function objectMove(rec: Recorder, a: Args<'object.move'>): void;
export declare function objectRotate(rec: Recorder, a: Args<'object.rotate'>): void;
export declare function objectSet(rec: Recorder, a: Args<'object.set'>): void;
export declare function objectDuplicate(rec: Recorder, a: Args<'object.duplicate'>): string;
/** A pseudo-random number in [0, 1) from a seed and a counter: an integer hash, the same everywhere. */
export declare function rand01(seed: number, k: number): number;
/** A Poisson-disc brush: up to `count` objects inside a disc, no two nearer than `minDistance` (to each other or to what is there), the same for the same seed. Returns the uids. */
export declare function objectScatter(rec: Recorder, a: Args<'object.scatter'>): string[];
export declare function objectErase(rec: Recorder, a: Args<'object.erase'>): number;
export declare function roadAdd(rec: Recorder, a: Args<'road.add'>): string;
export declare function roadSet(rec: Recorder, a: Args<'road.set'>): void;
export declare function roadRemove(rec: Recorder, a: Args<'road.remove'>): void;
export declare function bridgeAdd(rec: Recorder, a: Args<'bridge.add'>): string;
export declare function bridgeRemove(rec: Recorder, a: Args<'bridge.remove'>): void;
export declare function waterAdd(rec: Recorder, a: Args<'water.add'>): string;
export declare function waterSet(rec: Recorder, a: Args<'water.set'>): void;
export declare function waterRemove(rec: Recorder, a: Args<'water.remove'>): void;
export declare function waterFlood(rec: Recorder, a: Args<'water.flood'>): string;
export declare function playerAdd(rec: Recorder, a: Args<'player.add'>): number;
export declare function playerRemove(rec: Recorder, a: Args<'player.remove'>): void;
export declare function playerMove(rec: Recorder, a: Args<'player.move'>): void;
export declare function playerTeam(rec: Recorder, a: Args<'player.team'>): void;
export declare function aiRegenerate(rec: Recorder): void;
export declare function aiLaneSet(rec: Recorder, a: Args<'ai.lane.set'>): void;
export declare function aiPathSet(rec: Recorder, a: Args<'ai.path.set'>): void;
export declare function aiPathUnlock(rec: Recorder, a: Args<'ai.path.unlock'>): void;
export declare function aiWaypointAdd(rec: Recorder, a: Args<'ai.waypoint.add'>): void;
export declare function aiWaypointMove(rec: Recorder, a: Args<'ai.waypoint.move'>): void;
export declare function aiWaypointRemove(rec: Recorder, a: Args<'ai.waypoint.remove'>): void;
export declare function aiAreaSet(rec: Recorder, a: Args<'ai.area.set'>): void;
export declare function aiAreaUnlock(rec: Recorder, a: Args<'ai.area.unlock'>): void;
export declare function metaSet(rec: Recorder, a: Args<'meta.set'>): void;
export {};
