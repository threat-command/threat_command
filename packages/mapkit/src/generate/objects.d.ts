import type { MapOwnerV0, MapSrcObjectV0, PtV0 } from '@threat-command/packs';
import type { SymGroup } from './symmetry';
export declare class ObjectSink {
    readonly g: SymGroup;
    readonly list: MapSrcObjectV0[];
    private readonly snap;
    constructor(g: SymGroup);
    private uid;
    /** The orbit of one object: a copy for every distinct image of the position, heading turned with the element. Returns the positions placed. */
    addOrbit(template: string, pos: Readonly<PtV0>, owner: MapOwnerV0, angle?: number): PtV0[];
}
