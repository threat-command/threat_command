// Argent's Mesh on the ground and in the panel (docs/components/mesh.md; src/ui/meshModel.ts): the outline round the union of the joined nodes' circles, the join test for a node
// being placed, what the overlay draws for each selection, and the panel's line.
import { describe, expect, it } from 'vitest';
import { joinsAt, meshLine, meshMinimapLayer, meshOutline, meshOverlayPlan, placingNote } from '../../src/ui/meshModel';
import type { MeshMarks, MeshNodeFacts, Pt } from '../../src/ui/meshModel';

/** The shipped Mesh node (tools/content/archetypes/components.json `aura`). */
const NODE: MeshNodeFacts = { radius: 250, reach: 400, anchors: ['u2050.CommandHub', 'u2050.RelayDropAnchor'] };
const d = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

describe('the outline round the Mesh', () => {
  it('is one closed ring for a lone node', () => {
    const runs = meshOutline([{ x: 600, y: 500, r: 250 }], 48);
    expect(runs).toHaveLength(1);
    const ring = runs[0] as Pt[];
    expect(ring).toHaveLength(49);
    expect(ring[0]).toEqual(ring[48]);
    for (const p of ring) expect(d(p, { x: 600, y: 500 })).toBeCloseTo(250, 6);
  });

  it('runs round two overlapping nodes once: no point of it lies inside the other circle, and its ends meet where the circles cross', () => {
    const a = { x: 600, y: 500, r: 250 }, b = { x: 900, y: 500, r: 250 };
    const runs = meshOutline([a, b], 96);
    expect(runs).toHaveLength(2);
    for (const p of runs.flat()) {
      expect(d(p, a) >= 250 - 1e-6 || d(p, b) >= 250 - 1e-6).toBe(true);
      expect(d(p, a) > 250 - 0.5 && d(p, b) > 250 - 0.5).toBe(true); // on the outer edge of the union, never inside either
    }
    // the circles cross at x = 750, y = 500 +- sqrt(250^2 - 150^2) = 500 +- 200: every run starts and ends there, to well under a world unit
    const crossings = [{ x: 750, y: 700 }, { x: 750, y: 300 }];
    for (const run of runs) for (const end of [run[0] as Pt, run[run.length - 1] as Pt]) expect(Math.min(...crossings.map((c) => d(c, end)))).toBeLessThan(0.5);
  });

  it('draws a node standing inside another\'s circle, or on the same spot, once', () => {
    expect(meshOutline([{ x: 0, y: 0, r: 250 }, { x: 50, y: 0, r: 150 }], 48)).toHaveLength(1);
    expect(meshOutline([{ x: 0, y: 0, r: 250 }, { x: 0, y: 0, r: 250 }], 48)).toHaveLength(1);
  });
});

describe('a node being placed', () => {
  const anchors = [{ id: 1, template: 'u2050.CommandHub', x: 600, y: 500 }];
  it('joins within the Hub\'s reach and not past it; a node with no anchors always joins', () => {
    expect(joinsAt({ x: 600, y: 900 }, NODE, anchors)).toBe(true);
    expect(joinsAt({ x: 600, y: 901 }, NODE, anchors)).toBe(false);
    expect(joinsAt({ x: 5000, y: 5000 }, { radius: 150, reach: 0, anchors: [] }, [])).toBe(true);
    // another player's kind of anchor does not count
    expect(joinsAt({ x: 600, y: 600 }, NODE, [{ id: 9, template: 'u2050.Foundry', x: 600, y: 500 }])).toBe(false);
  });
});

describe('what the overlay draws', () => {
  const marks: MeshMarks = {
    nodes: [
      { id: 1, x: 600, y: 500, r: 250, joined: true },
      { id: 2, x: 900, y: 500, r: 250, joined: true },
      { id: 3, x: 1400, y: 500, r: 250, joined: false },
    ],
    anchors: [{ id: 1, template: 'u2050.CommandHub', x: 600, y: 500 }],
    inside: [],
  };

  it('nothing without a Mesh, or with nothing in hand that it concerns', () => {
    expect(meshOverlayPlan({ marks: null, selectedNodes: [1], selectedArmed: 3, placing: null, nodeFacts: NODE })).toBeNull();
    expect(meshOverlayPlan({ marks, selectedNodes: [], selectedArmed: 0, placing: null, nodeFacts: null })).toBeNull();
  });

  it('armed units selected: the joined cover only, faint', () => {
    expect(meshOverlayPlan({ marks, selectedNodes: [], selectedArmed: 2, placing: null, nodeFacts: null })).toEqual({
      strength: 'faint', cover: [{ x: 600, y: 500, r: 250 }, { x: 900, y: 500, r: 250 }], reach: [], loose: [], preview: null,
    });
  });

  it('a node selected: full, with the Hub\'s reach, and a selected node out of reach as a loose circle where it is drawn now', () => {
    const plan = meshOverlayPlan({ marks, selectedNodes: [3], selectedArmed: 0, placing: null, nodeFacts: NODE, positionOf: (id) => (id === 3 ? { x: 1410, y: 505 } : undefined) });
    expect(plan).toMatchObject({ strength: 'full', reach: [{ x: 600, y: 500, r: 400 }], loose: [{ x: 1410, y: 505, r: 250 }], preview: null });
    expect(plan?.cover).toHaveLength(2);
  });

  it('placing a pylon: its circle at the pointer, and whether it would join; out of reach it says so by the pointer', () => {
    const near = meshOverlayPlan({ marks, selectedNodes: [], selectedArmed: 0, placing: { facts: NODE, at: { x: 700, y: 800 } }, nodeFacts: null });
    expect(near?.preview).toEqual({ x: 700, y: 800, r: 250, joins: true });
    expect(placingNote(near ?? null, 'Command Hub')).toBeNull();
    const far = meshOverlayPlan({ marks, selectedNodes: [], selectedArmed: 0, placing: { facts: NODE, at: { x: 1600, y: 800 } }, nodeFacts: null });
    expect(far?.preview?.joins).toBe(false);
    expect(placingNote(far ?? null, 'Command Hub')).toBe('Too far from your Command Hub to join the Mesh');
    expect(far?.reach).toEqual([{ x: 600, y: 500, r: 400 }]);
  });
});

describe('the Mesh on the minimap', () => {
  const marks: MeshMarks = {
    nodes: [
      { id: 1, x: 600, y: 500, r: 250, joined: true },
      { id: 3, x: 1400, y: 500, r: 250, joined: false },
      { id: 4, x: 900, y: 2000, r: 150, joined: true },
    ],
    anchors: [{ id: 1, template: 'u2050.CommandHub', x: 600, y: 500 }],
    inside: [7],
  };

  it('shows the joined cover whatever is selected, faint; a node out of reach is not cover', () => {
    expect(meshMinimapLayer(marks, null)).toEqual({ strength: 'faint', cover: [{ x: 600, y: 500, r: 250 }, { x: 900, y: 2000, r: 150 }] });
    expect(meshMinimapLayer(marks, { strength: 'faint' })?.strength).toBe('faint');
  });

  it('is full while a node is in hand (the ground overlay is full)', () => {
    expect(meshMinimapLayer(marks, { strength: 'full' })?.strength).toBe('full');
  });

  it('nothing for a side with no Mesh, or with no node joined', () => {
    expect(meshMinimapLayer(null, { strength: 'full' })).toBeNull();
    expect(meshMinimapLayer({ nodes: [{ id: 3, x: 1400, y: 500, r: 250, joined: false }], anchors: [], inside: [] }, null)).toBeNull();
  });
});

describe('the panel\'s Mesh line', () => {
  it('says whether the Mesh reaches the selected armed units, with the range it adds', () => {
    expect(meshLine({ armed: 1, inside: 1, nodes: 0, joined: 0, bonus: 25 })).toEqual({ text: 'In the Mesh: +25% range', on: true });
    expect(meshLine({ armed: 1, inside: 0, nodes: 0, joined: 0, bonus: 25 })).toEqual({ text: 'Outside the Mesh', on: false });
    expect(meshLine({ armed: 6, inside: 4, nodes: 0, joined: 0, bonus: 25 })).toEqual({ text: '4 of 6 in the Mesh: +25% range', on: true });
    expect(meshLine({ armed: 6, inside: 0, nodes: 0, joined: 0, bonus: 25 })).toEqual({ text: 'Outside the Mesh', on: false });
  });

  it('for nodes alone, whether they are joined; nothing for a selection with neither', () => {
    expect(meshLine({ armed: 0, inside: 0, nodes: 1, joined: 1, bonus: 25 })).toEqual({ text: 'Joined to the Mesh', on: true });
    expect(meshLine({ armed: 0, inside: 0, nodes: 1, joined: 0, bonus: 25 })).toEqual({ text: 'Not joined: too far from the Hub', on: false });
    expect(meshLine({ armed: 0, inside: 0, nodes: 2, joined: 1, bonus: 25 })).toEqual({ text: '1 of 2 joined to the Mesh', on: true });
    expect(meshLine(undefined)).toBeNull();
  });
});
