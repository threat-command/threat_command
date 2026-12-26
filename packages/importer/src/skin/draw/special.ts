// Owner: WP-B (Models in motion, shadows, special draws and road junctions). The special draw modules that were `unsupported`: W3DLaserDraw (25), W3DProjectileStreamDraw (7),
// W3DTracerDraw, W3DRopeDraw, W3DDebrisDraw (1 each). The module type becomes the part's renderer and its INI fields the part's `note`, a JSON `PartNote`
// (packages/client/src/render/partNotes.ts is the reader); the renderers are WP-B's (`apps/game/src/render/beams.ts`).
import type { VisualRendererV1 } from '@threat-command/packs';
import { textureKey } from '../../convert/textures';
import { boolean, color, durationFrames, real, text } from './fields';
import type { Fields } from './fields';

/** The renderer a draw module type maps to; null for a type that is not a special draw. */
export function rendererOfSpecialDraw(drawModule: string): VisualRendererV1 | null {
  switch (drawModule.toLowerCase()) {
    case 'w3dlaserdraw': return 'laser';
    case 'w3dprojectilestreamdraw': return 'stream';
    case 'w3dtracerdraw': return 'tracer';
    case 'w3dropedraw': return 'rope';
    case 'w3ddebrisdraw': return 'debris';
    default: return null;
  }
}

const asset = (name: string | null): string | null => (name === null ? null : `textures/${textureKey(name)}.png`);

/** The look of one laser beam: `W3DLaserDraw`'s fields with EA's constructor defaults. Durations are logic frames. */
export interface LaserLookData {
  texture: string | null;
  numBeams: number; innerWidth: number; outerWidth: number;
  innerColor: [number, number, number, number]; outerColor: [number, number, number, number];
  maxIntensityFrames: number; fadeFrames: number; scrollRate: number; tile: boolean;
  segments: number; arcHeight: number; segmentOverlapRatio: number; tilingScalar: number;
}

export function laserLook(f: Fields): LaserLookData {
  return {
    texture: asset(text(f, 'Texture')),
    numBeams: Math.max(1, Math.trunc(real(f, 'NumBeams', 1))),
    innerWidth: real(f, 'InnerBeamWidth', 0), outerWidth: real(f, 'OuterBeamWidth', 1),
    innerColor: color(f, 'InnerColor', [1, 1, 1, 1]), outerColor: color(f, 'OuterColor', [1, 1, 1, 1]),
    maxIntensityFrames: durationFrames(f, 'MaxIntensityLifetime', 0), fadeFrames: durationFrames(f, 'FadeLifetime', 0),
    scrollRate: real(f, 'ScrollRate', 0), tile: boolean(f, 'Tile', false),
    segments: Math.max(1, Math.trunc(real(f, 'Segments', 1))), arcHeight: real(f, 'ArcHeight', 0),
    segmentOverlapRatio: real(f, 'SegmentOverlapRatio', 0), tilingScalar: real(f, 'TilingScalar', 1),
  };
}

export interface StreamLookData { texture: string | null; width: number; tileFactor: number; scrollRate: number; maxSegments: number }

export function streamLook(f: Fields): StreamLookData {
  return { texture: asset(text(f, 'Texture')), width: real(f, 'Width', 0), tileFactor: real(f, 'TileFactor', 1), scrollRate: real(f, 'ScrollRate', 0), maxSegments: Math.trunc(real(f, 'MaxSegments', 0)) };
}

/** The `note` of a special-draw part: a JSON `PartNote` with that module's look. Tracers, ropes and debris carry no INI fields of their own (EA sets a tracer from the weapon). */
export function specialNote(drawModule: string, f: Fields): string | null {
  switch (drawModule.toLowerCase()) {
    case 'w3dlaserdraw': return JSON.stringify({ v: 1, laser: laserLook(f) });
    case 'w3dprojectilestreamdraw': return JSON.stringify({ v: 1, stream: streamLook(f) });
    case 'w3dtracerdraw': case 'w3dropedraw': case 'w3ddebrisdraw': return JSON.stringify({ v: 1 });
    default: return null;
  }
}
