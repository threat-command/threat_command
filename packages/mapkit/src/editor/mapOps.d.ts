import type { Recorder } from './patch';
import type { EditCommand } from './types';
type Args<O extends EditCommand['op']> = Extract<EditCommand, {
    op: O;
}>['args'];
export declare function textureAdd(rec: Recorder, a: Args<'texture.add'>): void;
export declare function textureRemove(rec: Recorder, a: Args<'texture.remove'>): void;
export declare function textureReorder(rec: Recorder, a: Args<'texture.reorder'>): void;
export declare function mapResize(rec: Recorder, a: Args<'map.resize'>): void;
export declare function mapSymmetry(rec: Recorder, a: Args<'map.symmetry'>): void;
export {};
