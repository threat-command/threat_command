// A mission's shown areas (docs/plans/campaign-act2.md section 1 row 7, R1): the areas its document marks `shown: true`, read straight from the document. The field is never compiled,
// so it never reaches the sim or a hash; this is the only reader. The game draws each as a ring on the ground (render/missionAreas.ts) and the same ring on the radar (ui/minimap.ts).
// One look for every shown area, whatever it stands for (2.2's detection ranges, 2.3's pockets, 2.4's halls): the 2050 signal the mission's radar marks already use
// (theme.css --sh-accent-hi), a solid edge on a dark halo so it reads on light sand and dark grass, and a faint wash inside so a ring seen in part still says which side is in. It
// stays still: it is up for the whole mission, so it never pulses or marches (the guided game's coach ring, which does, means "look here", not "this ground").
// Pure: no DOM, no clock.
import type { MissionDoc, ObjectiveState } from '@threat-command/packs';

/** A shown area in world units: its centre and radius, as the document's circle gives them. */
export interface ShownArea { id: string; x: number; y: number; r: number; name?: string }

/** The areas the document marks shown, in its order. An area without the mark (most of them: spawn points, trigger zones) is never drawn. */
export function shownAreas(doc: Pick<MissionDoc, 'areas'>): ShownArea[] {
  return doc.areas.flatMap((a) => (a.shown === true ? [{ id: a.id, x: a.circle[0], y: a.circle[1], r: a.circle[2], ...(a.name === undefined ? {} : { name: a.name }) }] : []));
}

/**
 * The marks showing now (`MissionDoc.marks`): the rings an open objective adds to the shown areas, in the document's order. A mark shows while one of its `while` objectives is
 * active, after one of its `after` objectives is complete (when it names any), and not once one of its `until` objectives is.
 */
export function markAreas(doc: Pick<MissionDoc, 'areas' | 'marks'>, states: ReadonlyMap<string, ObjectiveState>): ShownArea[] {
  const complete = (id: string): boolean => states.get(id) === 'complete';
  return (doc.marks ?? []).flatMap((m, i) => {
    if (!m.while.some((id) => states.get(id) === 'active')) return [];
    if (m.after !== undefined && !m.after.some(complete)) return [];
    if (m.until?.some(complete) === true) return [];
    const circle = typeof m.at === 'string' ? doc.areas.find((a) => a.id === m.at)?.circle : undefined;
    const [x, y] = typeof m.at === 'string' ? [circle?.[0], circle?.[1]] : m.at;
    const r = m.r ?? circle?.[2];
    if (x === undefined || y === undefined || r === undefined) return [];
    return [{ id: `mark${i}`, x, y, r, ...(m.name === undefined ? {} : { name: m.name }) }];
  });
}

/** The last buildings a destroy-all objective still needs (`sim/missionTargets.ts`), as marks; a caravan moves, so the id carries the place. */
export function targetAreas(targets: readonly { id: number; x: number; y: number; r: number }[]): ShownArea[] {
  return targets.map((t) => ({ id: `target${t.id}@${Math.round(t.x)},${Math.round(t.y)}`, x: t.x, y: t.y, r: t.r, name: 'Target' }));
}

/** An open objective's mark (`markAreas` names them by their place in the document) or a last building to destroy, not a shown area. */
export const isMark = (a: Pick<ShownArea, 'id'>): boolean => /^(mark\d+$|target\d+@)/.test(a.id);

/**
 * The areas an edge pointer leads to while the radar is offline (render/markPointers.ts): the open objectives' marks. A mission with none open falls back on the places it shows by
 * name (The Line's "Overpass"); an unnamed shown area is a zone, a detection range say, and is never pointed at.
 */
export function pointedAreas(areas: readonly ShownArea[]): ShownArea[] {
  const marks = areas.filter(isMark);
  return marks.length > 0 ? marks : areas.filter((a) => a.name !== undefined);
}

/** World units between two points of a ring's edge, so the ring follows the ground's rises; never fewer than `EDGE_MIN` points, nor more than `EDGE_MAX`. */
export const EDGE_STEP = 40;
export const EDGE_MIN = 48;
export const EDGE_MAX = 160;

/** The points round an area's edge (world units), counter-clockwise from due east; the ring closes from the last back to the first. */
export function areaEdge(a: Pick<ShownArea, 'x' | 'y' | 'r'>): { x: number; y: number }[] {
  const n = Math.min(EDGE_MAX, Math.max(EDGE_MIN, Math.round((2 * Math.PI * a.r) / EDGE_STEP)));
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    return { x: a.x + Math.cos(t) * a.r, y: a.y + Math.sin(t) * a.r };
  });
}

/** The ring's colours: the 2050 signal for the edge and the wash, a near-black halo under the edge. */
export const AREA_COLOR = '#ffa24d';
export const AREA_HALO = 'rgba(8, 9, 10, 0.6)';

/**
 * On the ground, in screen pixels (the ring is drawn over the scene, so its width holds at every zoom). The edge is thinner than the coach ring's 3.5 and solid where it is dashed.
 * The wash is near the Mesh's at full (0.15): the signal is close to sand's colour, and at 0.09 the inside did not read on Redcut's sand. It is one fill under every area, so where
 * two overlap it does not darken.
 */
export const AREA_GROUND = { linePx: 2.5, haloPx: 5.5, line: 0.95, wash: 0.14 } as const;

/**
 * On the radar, in CSS pixels (the 2050 radar is drawn at 384 pixels and shown at about 140; ui/minimap.ts `MINIMAP_MESH`). A small area keeps at least `minRadiusPx`, so it stays a
 * ring and not a dot.
 */
export const AREA_RADAR = { linePx: 1.5, haloPx: 3, wash: 0.16, minRadiusPx: 3 } as const;

/**
 * A named area's name: on the ground it sits `gapPx` above the ring; on the radar it is the name's first word only ("Tarn" of "Tarn Green"), since the radar is about 140 pixels wide
 * and two neighbouring greens are about 24 apart there.
 */
export const AREA_NAME = { groundPx: 14, gapPx: 6, radarPx: 9, haloPx: 3, color: '#ffd9ae' } as const;
export const radarName = (name: string): string => name.split(' ')[0]!;
