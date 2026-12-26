// The tread-mark ring buffer (WP-B): TerrainTracksRenderObjClass::addEdgeToTrack / addCapEdgeToTrack and the fade of update / flush.
import { describe, expect, it } from 'vitest';
import { TRACK_RAISE, TrackMarks } from '../../src/render/trackMarks';

const flat = () => ({ z: 0, nx: 0, ny: 0, nz: 1 });
const limits = { maxEdges: 5, opaqueEdges: 2, fadeMs: 1000 };
const lay = (t: TrackMarks, xs: number[], now = 0) => xs.forEach((x) => t.addEdge(x, 0, flat, now));

describe('track marks', () => {
  it('the first position is only the anchor; an edge comes every `length` units of travel', () => {
    const t = new TrackMarks(14, 10, limits);
    expect(t.addEdge(0, 0, flat, 0)).toBe(false);
    expect(t.addEdge(5, 0, flat, 0)).toBe(false);
    expect(t.addEdge(10, 0, flat, 0)).toBe(true);
    expect(t.edges).toHaveLength(1);
    expect(t.addEdge(15, 0, flat, 0)).toBe(false);
    expect(t.addEdge(20, 0, flat, 0)).toBe(true);
  });

  it('puts the end points a half width either side, left of a +x heading being +y, raised over the ground', () => {
    const t = new TrackMarks(14, 10, limits);
    lay(t, [0, 10]);
    const e = t.edges[0]!;
    expect([e.lx, e.ly, e.lz]).toEqual([10, 7, TRACK_RAISE]);
    expect([e.rx, e.ry, e.rz]).toEqual([10, -7, TRACK_RAISE]);
  });

  it('the first two edges start transparent (a restart fades in), later ones opaque; every other edge flips the texture row', () => {
    const t = new TrackMarks(14, 10, limits);
    lay(t, [0, 10, 20, 30, 40]);
    expect(t.edges.map((e) => e.alpha)).toEqual([0, 0, 1, 1]);
    expect(t.edges.map((e) => e.v)).toEqual([1, 0, 1, 0]);
  });

  it('keeps at most maxEdges, dropping the oldest', () => {
    const t = new TrackMarks(14, 10, limits);
    lay(t, [0, 10, 20, 30, 40, 50, 60, 70, 80]);
    expect(t.edges).toHaveLength(5);
    expect(t.edges[0]!.lx).toBe(40);
    expect(t.edges.at(-1)!.lx).toBe(80);
  });

  it('a mark fades linearly with age and is dropped once gone', () => {
    const t = new TrackMarks(14, 10, limits);
    lay(t, [0, 10, 20, 30, 40], 0);
    t.update(500);
    expect(t.edges.at(-1)!.alpha).toBeCloseTo(0.5, 12);
    t.update(1000);
    expect(t.edges).toHaveLength(0);
  });

  it('the oldest edges also fade with their place in the line: with 5 edges, 2 opaque, the oldest is invisible and the third is a third visible', () => {
    const t = new TrackMarks(14, 10, limits);
    lay(t, [0, 10, 20, 30, 40, 50, 60, 70]);
    expect(t.edges).toHaveLength(5);
    // make them all opaque, as if they were laid by a tank already in motion
    for (const e of t.edges) e.alpha = 1;
    expect(t.opacityOf(4)).toBe(1);
    expect(t.opacityOf(3)).toBe(1);
    expect(t.opacityOf(1)).toBeCloseTo(1 - (5 - 1 - 2) / 3, 12);
    expect(t.opacityOf(0)).toBe(0);
  });

  it('a cap ends the line softly: a transparent edge after more than a length of travel, and the next edge starts a new line', () => {
    const t = new TrackMarks(14, 10, limits);
    lay(t, [0, 10, 20, 30]);
    t.addCap(45, 0, flat, 0);
    expect(t.edges.at(-1)!.alpha).toBe(0);
    expect(t.edges.at(-1)!.lx).toBe(45);
    const n = t.edges.length;
    // back in sight: only an anchor, no edge
    expect(t.addEdge(100, 0, flat, 0)).toBe(false);
    expect(t.edges).toHaveLength(n);
  });

  it('a limit of 0 (Low detail) lays nothing', () => {
    const t = new TrackMarks(14, 10, { maxEdges: 0, opaqueEdges: 0, fadeMs: 1000 });
    lay(t, [0, 10, 20, 30]);
    expect(t.edges).toHaveLength(0);
  });
});
