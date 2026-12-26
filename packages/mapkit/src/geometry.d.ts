import type { Vec2 } from '@threat-command/sim';
/** Even-odd point in polygon; the polygon is closed implicitly. Points are [x, y] pairs or {x, y}. */
export declare function pointInPolygon(p: Vec2, poly: readonly (readonly [number, number])[]): boolean;
/** The margin the generator adds to the AI plan's build-list radius for a base pad, and the analyser measures routes from the edge of (world units). */
export declare const PAD_MARGIN = 60;
