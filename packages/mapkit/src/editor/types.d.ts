import type { MapSrcAiPathV0, MapSrcV0, PtV0 } from '@threat-command/packs';
export type Pt = PtV0;
export type Shape = 'circle' | 'square';
export type Falloff = 'linear' | 'smooth';
export type Layer = 'height' | 'paint' | 'passability';
/** The brush every raster tool shares. `size` is the radius (circle) or half side (square) in world units. */
export interface BrushArgs {
    size: number;
    shape?: Shape;
    falloff?: Falloff;
    /** Height tools: world units per application at full weight (raise, lower, noise) or a 0..1 blend toward the target (smooth, flatten, plateau). */
    strength?: number;
}
export type HeightMode = 'raise' | 'lower' | 'smooth' | 'flatten' | 'plateau' | 'noise';
export type Anchor = 'nw' | 'n' | 'ne' | 'w' | 'c' | 'e' | 'sw' | 's' | 'se';
export type SymmetryMode = 'mirror-x' | 'mirror-y' | 'rotate-180';
export type SymmetryPart = 'height' | 'paint' | 'passability' | 'objects' | 'roads' | 'water' | 'bridges';
export type EditCommand = {
    op: 'height.brush';
    args: BrushArgs & {
        mode: HeightMode;
        points: Pt[];
        target?: number;
        level?: number;
        seed?: number;
    };
} | {
    op: 'height.ramp';
    args: {
        from: Pt;
        to: Pt;
        width: number;
    };
} | {
    op: 'paint.brush';
    args: BrushArgs & {
        texture: number;
        points: Pt[];
    };
} | {
    op: 'paint.fill';
    args: {
        at: Pt;
        texture: number;
        by?: 'type' | 'slope';
        slopeMin?: number;
        slopeMax?: number;
    };
} | {
    op: 'paint.replace';
    args: {
        from: number;
        to: number;
        center?: Pt;
        radius?: number;
    };
} | {
    op: 'paint.auto';
    args: {
        ground: number[];
        rock: number;
        slope: number;
        seed?: number;
        center?: Pt;
        radius?: number;
    };
} | {
    op: 'texture.add';
    args: {
        type: string;
        tilesAcross: number;
    };
} | {
    op: 'texture.remove';
    args: {
        index: number;
    };
} | {
    op: 'texture.reorder';
    args: {
        order: number[];
    };
} | {
    op: 'pass.brush';
    args: BrushArgs & {
        value: 0 | 1 | 2;
        points: Pt[];
    };
} | {
    op: 'object.place';
    args: {
        uid?: string;
        template: string;
        pos: Pt;
        z?: number;
        angle?: number;
        owner?: string;
        name?: string | null;
    };
} | {
    op: 'object.remove';
    args: {
        uid: string;
    };
} | {
    op: 'object.move';
    args: {
        uid: string;
        pos: Pt;
    };
} | {
    op: 'object.rotate';
    args: {
        uid: string;
        angle: number;
    };
} | {
    op: 'object.set';
    args: {
        uid: string;
        owner?: string;
        name?: string | null;
        template?: string;
    };
} | {
    op: 'object.duplicate';
    args: {
        uid: string;
        offset: Pt;
    };
} | {
    op: 'object.scatter';
    args: {
        center: Pt;
        radius: number;
        templates: string[];
        minDistance: number;
        count: number;
        seed: number;
        owner?: string;
    };
} | {
    op: 'object.erase';
    args: {
        center: Pt;
        radius: number;
        templates?: string[];
    };
} | {
    op: 'road.add';
    args: {
        uid?: string;
        type: string;
        points: Pt[];
        tight?: boolean;
    };
} | {
    op: 'road.set';
    args: {
        uid: string;
        points?: Pt[];
        type?: string;
        tight?: boolean;
    };
} | {
    op: 'road.remove';
    args: {
        uid: string;
    };
} | {
    op: 'bridge.add';
    args: {
        uid?: string;
        template: string;
        from: Pt;
        to: Pt;
        name?: string | null;
    };
} | {
    op: 'bridge.remove';
    args: {
        uid: string;
    };
} | {
    op: 'water.add';
    args: {
        uid?: string;
        kind: 'standing' | 'river';
        height: number;
        points: Pt[];
        riverStart?: number;
    };
} | {
    op: 'water.set';
    args: {
        uid: string;
        points?: Pt[];
        height?: number;
    };
} | {
    op: 'water.remove';
    args: {
        uid: string;
    };
} | {
    op: 'water.flood';
    args: {
        at: Pt;
        height: number;
        uid?: string;
    };
} | {
    op: 'player.add';
    args: {
        start: Pt;
        team?: number | null;
    };
} | {
    op: 'player.remove';
    args: {
        index: number;
    };
} | {
    op: 'player.move';
    args: {
        index: number;
        pos: Pt;
    };
} | {
    op: 'player.team';
    args: {
        index: number;
        team: number | null;
    };
} | {
    op: 'ai.regenerate';
    args: Record<string, never>;
} | {
    op: 'ai.lane.set';
    args: {
        role: string;
        target: number;
        points: Pt[];
    };
} | {
    op: 'ai.path.set';
    args: {
        label: string;
        target: number;
        points: Pt[];
    };
} | {
    op: 'ai.path.unlock';
    args: {
        label: string;
        target: number;
    };
} | {
    op: 'ai.waypoint.add';
    args: {
        label: string;
        target: number;
        index: number;
        point: Pt;
        base?: Pt[];
    };
} | {
    op: 'ai.waypoint.move';
    args: {
        label: string;
        target: number;
        index: number;
        point: Pt;
    };
} | {
    op: 'ai.waypoint.remove';
    args: {
        label: string;
        target: number;
        index: number;
    };
} | {
    op: 'ai.area.set';
    args: {
        name: string;
        points: Pt[];
    };
} | {
    op: 'ai.area.unlock';
    args: {
        name: string;
    };
} | {
    op: 'meta.set';
    args: {
        title?: string;
        author?: string;
        description?: string;
        biome?: string;
        timeOfDay?: MapSrcV0['meta']['timeOfDay'];
        weather?: MapSrcV0['meta']['weather'];
    };
} | {
    op: 'map.resize';
    args: {
        cellsX: number;
        cellsY: number;
        anchor?: Anchor;
    };
} | {
    op: 'map.symmetry';
    args: {
        mode: SymmetryMode;
        parts?: SymmetryPart[];
    };
};
export type EditOp = EditCommand['op'];
/** A list of commands, the file `map apply` reads (`gen.map-edits/0`). */
export interface EditsFile {
    schema: 'gen.map-edits/0';
    commands: EditCommand[];
}
/** Thrown for a command that cannot be applied; the document is left as it was. */
export declare class EditError extends Error {
    readonly op: string;
    constructor(op: string, message: string);
}
/** The entity lists of the source that have a `uid`. */
export type EntityList = 'objects' | 'roads' | 'bridges' | 'water';
/** The top-level document keys a command can replace as a whole. */
export type DocKey = 'meta' | 'textures' | 'players' | 'ai' | 'grid';
/** What changed, for the view and the live validator. Raster boxes are in sample coordinates, inclusive. */
export type DocChange = {
    kind: 'raster';
    layer: Layer;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
} | {
    kind: 'entities';
    lists: EntityList[];
} | {
    kind: 'keys';
    keys: DocKey[];
} | {
    kind: 'reset';
};
export type AiPath = MapSrcAiPathV0;
