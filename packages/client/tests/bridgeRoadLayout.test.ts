// The pure parts of the bridge and road drawing (Milestone 3b): how a model's sections are stretched over a bridge (W3DBridge::getIndicesNVertices) and the vertex layout of a road strip
// (W3DRoadBuffer::loadFloat4PtSection). Arithmetic on small hand-made models, no Babylon.

import { describe, expect, it } from 'vitest';
import { layoutBridge, modelOf, damageOfConditions } from '../src/map/bridgeLayer';
import type { BridgePart } from '../src/map/bridgeLayer';
import { maxCellHeight, straightStrip, STRAIGHT_V, ROAD_FLOAT } from '../src/map/roadLayer';
import { flatGrid } from '../src/map/placement';

/** A part with one vertex at each given (x, y, z). */
function part(points: [number, number, number][]): BridgePart {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    positions: points.flat(), normals: points.flatMap(() => [0, 0, 1]), uvs: points.flatMap(() => [0, 0]), indices: [], material: null,
    minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys),
  };
}

const left = part([[-10, -2, 0], [0, 2, 1]]);
const span = part([[0, -2, 0], [10, 2, 1]]);
const right = part([[10, -2, 0], [20, 2, 1]]);

describe('bridge layout', () => {
  it('stretches the three sections over the bridge and repeats the span: 2 spans fit in 40 units', () => {
    const model = modelOf(left, span, right);
    expect(model.fixed).toBe(false);
    expect(model.length).toBe(30);
    const placed = layoutBridge(model, { x: 100, y: 50, z: 5 }, { x: 140, y: 50, z: 5 }, 1);
    // spannable = 40 - (30 - 10) = 20, numSpans = floor((20 + 5) / 10) = 2: left, 2 spans, right
    expect(placed).toHaveLength(4);
    // bridge length = 30 + (2 - 1) * 10 = 40, so one model unit is one world unit: the left end covers x 100..110
    expect(placed[0]!.positions[0]).toBeCloseTo(100, 9);
    expect(placed[0]!.positions[3]).toBeCloseTo(110, 9);
    // the spans follow it at 110..120 and 120..130, the right end at 130..140
    expect(placed[1]!.positions[0]).toBeCloseTo(110, 9);
    expect(placed[2]!.positions[3]).toBeCloseTo(130, 9);
    expect(placed[3]!.positions[0]).toBeCloseTo(130, 9);
    expect(placed[3]!.positions[3]).toBeCloseTo(140, 9);
    // across: y goes along the left normal of the bridge (+y for a bridge pointing east), height stays above the end points
    expect(placed[0]!.positions[1]).toBeCloseTo(48, 9);
    expect(placed[0]!.positions[4]).toBeCloseTo(52, 9);
    expect(placed[0]!.positions[5]).toBeCloseTo(6, 9);
  });

  it('squeezes the ends together when no span fits and stretches them when there is room for a fraction', () => {
    const model = modelOf(left, span, right);
    // 20 units: spannable = 20 - 20 = 0, numSpans = floor(5 / 10) = 0: left and right only, bridge length 30 + (0 - 1) * 10 = 20, one model unit is 1 world unit; the right end sits 10 back
    const placed = layoutBridge(model, { x: 0, y: 0, z: 0 }, { x: 20, y: 0, z: 0 }, 1);
    expect(placed).toHaveLength(2);
    expect(placed[0]!.positions[3]).toBeCloseTo(10, 9);
    expect(placed[1]!.positions[0]).toBeCloseTo(10, 9);
    expect(placed[1]!.positions[3]).toBeCloseTo(20, 9);
    // 45 units: spannable 25, numSpans = floor(30 / 10) = 3, bridge length 30 + 20 = 50, so everything is 0.9 of its size
    const long = layoutBridge(model, { x: 0, y: 0, z: 0 }, { x: 45, y: 0, z: 0 }, 1);
    expect(long).toHaveLength(5);
    expect(long[0]!.positions[3]).toBeCloseTo(9, 9);
    expect(long[4]!.positions[3]).toBeCloseTo(45, 9);
  });

  it('a model whose sections do not meet is a fixed bridge: the left mesh alone, stretched', () => {
    const gap = part([[5, -2, 0], [15, 2, 1]]); // starts 5 after the left end: more than 5 percent of the length
    const model = modelOf(left, gap, right);
    expect(model.fixed).toBe(true);
    const placed = layoutBridge(model, { x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, 1);
    expect(placed).toHaveLength(1);
    // EA measures the length over the whole model (30, right end minus left start) before it decides the bridge is fixed, so the left mesh (x -10..0) is stretched by 100 / 30
    expect(placed[0]!.positions[0]).toBeCloseTo(0, 9);
    expect(placed[0]!.positions[3]).toBeCloseTo(100 / 3, 5);
  });

  it('scales the width and the height by the template scale and slopes along a rising bridge', () => {
    const model = modelOf(left, span, right);
    const placed = layoutBridge(model, { x: 0, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }, 2);
    expect(placed[0]!.positions[1]).toBeCloseTo(-4, 9);
    expect(placed[0]!.positions[5]).toBeCloseTo(2, 9);
    const rising = layoutBridge(model, { x: 0, y: 0, z: 0 }, { x: 30, y: 0, z: 30 }, 1);
    // along the bridge the height follows the end points: model x 20 (the right end of the last section) ends 30 up
    const last = rising[rising.length - 1]!;
    expect(last.positions[3 + 2]).toBeGreaterThan(rising[0]!.positions[2] as number);
  });

  it('shows the model of the worst damage condition', () => {
    expect(damageOfConditions((c) => c === 'damaged')).toBe('damaged');
    expect(damageOfConditions((c) => c === 'damaged' || c === 'reallyDamaged')).toBe('reallyDamaged');
    expect(damageOfConditions(() => true)).toBe('broken');
    expect(damageOfConditions(() => false)).toBe('pristine');
  });
});

describe('road strips', () => {
  it('lays a column every 10 units and rows across, floating above the highest cell corner, with EA texture coordinates', () => {
    const g = flatGrid(40, 40, 0, 8); // every sample 8 * 0.625 = 5 high
    const s = straightStrip(g, [100, 100], [160, 100], 30, 1);
    // uCount = floor(60 / 10) + 1 = 7 columns, vCount = floor(30 / 10) + 1 = 4 rows
    expect(s.positions.length / 3).toBe(28);
    expect(s.indices.length / 3).toBe(6 * 3 * 2);
    // the first vertex: x = 100, y = 100 - 15 (the right edge), z = 5 + the float amount; u = 0, v = row - (-15) / 120
    expect(s.positions[0]).toBeCloseTo(100, 9);
    expect(s.positions[1]).toBeCloseTo(85, 9);
    expect(s.positions[2]).toBeCloseTo(5 + ROAD_FLOAT, 9);
    expect(s.uvs[0]).toBeCloseTo(0, 9);
    expect(s.uvs[1]).toBeCloseTo(STRAIGHT_V + 15 / 120, 9);
    // the last column is 60 along: u = 60 / (4 * 30) = 0.5
    expect(s.uvs[27 * 2]).toBeCloseTo(0.5, 9);
  });

  it('takes the highest of the four corners of the cell under a point', () => {
    const g = flatGrid(10, 10, 0, 0);
    g.heights[3 * 10 + 4] = 16; // sample (4, 3): a corner of cells (3..4, 2..3)
    expect(maxCellHeight(g, 35, 25)).toBeCloseTo(10, 9); // cell (3, 2) has corner (4, 3): 16 * 0.625
    expect(maxCellHeight(g, 65, 65)).toBeCloseTo(0, 9);
  });
});
