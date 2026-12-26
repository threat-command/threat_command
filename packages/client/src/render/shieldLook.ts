// The base shield as the person sees it on a 2050 open map (docs/plans/base-shield.md, packages C1 and C2). Pure: the worker's shield list in, the shroud pass's uniforms, the
// minimap's tint and the reading of an obscured cell out. The sim decides what is obscured (the grid's `fogged` cells on an open map); this only decides how it looks.

/**
 * How a standing shield relates to the person: `enemy` blurs what is under it (an opponent's shield the person has not cleared), `cleared` is an opponent's shield a scan of the
 * person's side has cleared for now, `friend` is the person's own or an ally's (seen through, drawn as a faint ring).
 */
export type ShieldKind = 'enemy' | 'cleared' | 'friend';

/** One standing shield, as the sim worker tells it (`vision.shields()`): the building's partition cell, the radius in cells, its owner and how it relates to the person. */
export interface ShieldMark { readonly cx: number; readonly cy: number; readonly r: number; readonly owner: number; readonly kind: ShieldKind }

/** The shader's code per kind. */
export const SHIELD_KIND_CODE: Readonly<Record<ShieldKind, number>> = { enemy: 0, cleared: 1, friend: 2 };

/** How many shields the shroud pass draws a rim for (a uniform array, kept small for the fragment uniform budget; a skirmish has one main building per player, and the enemies' are drawn first). The blur itself has no limit: it comes from the grid. */
export const MAX_DRAWN_SHIELDS = 16;

/** What a shield is to `viewer`: its own and its allies' are `friend`, an opponent's is `cleared` while the viewer's side has broken it (`broken`, bit n = player n), else `enemy`. */
export function shieldKindFor(viewer: number, owner: number, broken: number, relation: (a: number, b: number) => 'allies' | 'enemies' | 'neutral'): ShieldKind {
  if (owner === viewer || relation(viewer, owner) === 'allies') return 'friend';
  return ((broken >>> viewer) & 1) === 1 ? 'cleared' : 'enemy';
}

/**
 * The rim uniforms: per shield a vec4 of the centre (world x, y), the radius in world units and the kind code, plus how many are filled. The centre is the middle of the building's cell
 * and the radius reaches the outer edge of the circle's last cell (`r + 0.5` cells), so the rim sits on the edge of the blurred cells, not inside them.
 */
export function shieldUniforms(marks: readonly ShieldMark[], cellSize: number, max: number = MAX_DRAWN_SHIELDS): { data: Float32Array; count: number } {
  const data = new Float32Array(max * 4);
  // the enemy shields first: when there are more than fit, the ones that hide something are the ones that keep their rim
  const order = [...marks].sort((a, b) => SHIELD_KIND_CODE[a.kind] - SHIELD_KIND_CODE[b.kind]);
  const count = Math.min(max, order.length);
  for (let i = 0; i < count; i++) {
    const m = order[i] as ShieldMark;
    data[i * 4] = (m.cx + 0.5) * cellSize;
    data[i * 4 + 1] = (m.cy + 0.5) * cellSize;
    data[i * 4 + 2] = (m.r + 0.5) * cellSize;
    data[i * 4 + 3] = SHIELD_KIND_CODE[m.kind];
  }
  return { data, count };
}

/** A shield list's identity for change detection (the worker posts one every tick; the layers rebuild only when it changed). */
export function shieldKey(marks: readonly ShieldMark[] | null): string {
  if (marks === null) return 'off';
  return marks.map((m) => `${m.cx},${m.cy},${m.r},${m.owner},${m.kind}`).join(';');
}

/**
 * The look of the frosted area, tuned in the proof. `blurWorld` is the blur's radius on the ground (world units; a tank is about 30 long), held between `blurMinPx` and `blurMaxPx` on
 * screen; `desaturate` and `veil` pull it towards a pale grey so the owner's colours read but not the detail; `shimmer` is the slow drift of the frost in pixels (0 when the person asks
 * the system for reduced motion).
 */
export const SHIELD_LOOK = {
  blurWorld: 16,
  blurMinPx: 2.5,
  blurMaxPx: 18,
  desaturate: 0.4,
  veil: 0.16,
  veilColor: [0.82, 0.87, 0.9] as const,
  shimmer: 1.4,
} as const;

/** The minimap's tint over obscured ground (a frost over the baked terrain, so the dots under it still read) and the rims, as CSS colours. */
export const MINIMAP_SHIELD = {
  tint: [212, 226, 236] as const,
  tintAlpha: 110,
  enemyRim: 'rgba(232, 242, 248, 0.95)',
  clearedRim: 'rgba(232, 242, 248, 0.55)',
  friendRim: 'rgba(232, 242, 248, 0.5)',
} as const;

/** The minimap's frost layer on an open map: RGBA, north up, the tint where a cell is obscured (`fogged` on an open map) and nothing elsewhere. */
export function minimapShieldPixels(cells: Uint8Array, cellsX: number, cellsY: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(cellsX * cellsY * 4);
  const [r, g, b] = MINIMAP_SHIELD.tint;
  for (let cy = 0; cy < cellsY; cy++) {
    for (let cx = 0; cx < cellsX; cx++) {
      if ((cells[cy * cellsX + cx] as number) !== 1) continue;
      const o = ((cellsY - 1 - cy) * cellsX + cx) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = MINIMAP_SHIELD.tintAlpha;
    }
  }
  return data;
}
