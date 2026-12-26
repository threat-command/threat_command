import { describe, expect, it } from 'vitest';
import { applySelection, boxSelect, clickPick, convexHull, insideHull, isDrag, normalizeRect, pickClicked, pickObject, pickOfTwo, projectToScreen, sameTypeOnScreen } from '../src/input/selection';
import type { Pickable } from '../src/input/selection';
import { extremePoints } from '../src/render/units';

// Row-vector matrix: x in [0,100] to clip [-1,1], y in [0,50] to clip [-1,1], w = 1.
const M = [0.02, 0, 0, 0, 0, 0.04, 0, 0, 0, 0, 1, 0, -1, -1, 0, 1];

describe('projectToScreen', () => {
  it('maps clip space to pixels with y down', () => {
    expect(projectToScreen(M, 0, 0, 0, 800, 600)).toMatchObject({ x: 0, y: 600 });
    expect(projectToScreen(M, 100, 50, 0, 800, 600)).toMatchObject({ x: 800, y: 0 });
    const c = projectToScreen(M, 50, 25, 0, 800, 600)!;
    expect([c.x, c.y]).toEqual([400, 300]);
  });
  it('a point behind the camera (w <= 0) is null', () => {
    const behind = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1];
    expect(projectToScreen(behind, 1, 1, 1, 100, 100)).toBeNull();
  });
});

const items: Pickable[] = [
  { id: 1, owner: 1, template: 'a', sx: 10, sy: 10 }, { id: 2, owner: 1, template: 'a', sx: 50, sy: 50 }, { id: 3, owner: 1, template: 'b', sx: 90, sy: 90 },
  { id: 4, owner: 2, template: 'a', sx: 52, sy: 52 }, { id: 5, owner: 1, template: 'a', sx: 400, sy: 400 },
];

describe('box and click', () => {
  it('boxSelect takes the objects inside, whichever way the box was dragged', () => {
    expect(boxSelect(items, { x0: 0, y0: 0, x1: 60, y1: 60 })).toEqual([1, 2, 4]);
    expect(boxSelect(items, { x0: 60, y0: 60, x1: 0, y1: 0 })).toEqual([1, 2, 4]);
    expect(boxSelect(items, { x0: 200, y0: 200, x1: 300, y1: 300 })).toEqual([]);
    expect(normalizeRect({ x0: 5, y0: 9, x1: 1, y1: 2 })).toEqual({ x0: 1, y0: 2, x1: 5, y1: 9 });
  });
  it('a drag under five pixels is a click', () => {
    expect(isDrag({ x0: 0, y0: 0, x1: 4, y1: 4 })).toBe(false);
    expect(isDrag({ x0: 0, y0: 0, x1: 6, y1: 0 })).toBe(true);
  });
  it('clickPick takes the nearest within the radius, the lower id on a tie, null when none', () => {
    expect(clickPick(items, 51, 51, 10)).toBe(2);
    expect(clickPick([{ id: 9, owner: 1, template: 'a', sx: 0, sy: 5 }, { id: 8, owner: 1, template: 'a', sx: 0, sy: -5 }], 0, 0, 10)).toBe(8);
    expect(clickPick(items, 200, 200, 10)).toBeNull();
  });
  it('shift toggles into the selection; a plain pick replaces it', () => {
    expect(applySelection([1, 2], [3], false)).toEqual([3]);
    expect(applySelection([1, 2], [2, 3], true)).toEqual([1, 3]);
    expect(applySelection([1], [], false)).toEqual([]);
  });
  it('double-click selects every owned object of the same type that is on screen', () => {
    expect(sameTypeOnScreen(items, 1, 1, 300, 300)).toEqual([1, 2]); // 4 is another owner, 3 another type, 5 is off screen
    expect(sameTypeOnScreen(items, 99, 1, 300, 300)).toEqual([]);
  });
});

describe('picking a whole structure (playtest: a building could only be clicked at one spot)', () => {
  // a barracks drawn as a 200 x 100 pixel footprint, its pick point at the middle; a ranger standing at its front-left corner
  const rect = (x0: number, y0: number, x1: number, y1: number) => convexHull([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
  const barracks: Pickable = { id: 10, owner: 1, template: 'Barracks', sx: 200, sy: 150, structure: true, hull: rect(100, 100, 300, 200) };
  const ranger: Pickable = { id: 11, owner: 1, template: 'Ranger', sx: 110, sy: 190, structure: false };
  const farBarracks: Pickable = { id: 12, owner: 2, template: 'Barracks', sx: 600, sy: 150, structure: true, hull: rect(500, 100, 700, 200) };

  it('the old point pick misses a click on the corner of the building (the bug), the footprint pick hits it', () => {
    expect(clickPick([barracks], 120, 190, 28)).toBeNull();
    expect(pickObject([barracks], 120, 190, 28)).toBe(10);
    expect(pickObject([barracks], 295, 105, 28)).toBe(10);
  });
  it('a click outside the outline and the radius picks nothing; the outline has a few pixels of slack', () => {
    expect(pickObject([barracks], 40, 150, 28)).toBeNull();
    expect(pickObject([barracks], 97, 150, 28)).toBe(10);
    expect(pickObject([barracks], 80, 150, 28)).toBeNull();
  });
  it('a unit near or on the building wins over the building, so units stay easy to click', () => {
    expect(pickObject([barracks, ranger], 112, 188, 28)).toBe(11);
    expect(pickObject([barracks, ranger], 150, 190, 28)).toBe(10); // beyond the unit's radius, inside the building: the building
  });
  it('the smaller outline wins where two overlap; the lower id breaks a tie', () => {
    const small: Pickable = { id: 20, owner: 1, template: 'Depot', sx: 150, sy: 150, structure: true, hull: rect(140, 140, 160, 160) };
    expect(pickObject([barracks, small], 150, 150, 5)).toBe(20);
    const twin: Pickable = { ...barracks, id: 9 };
    expect(pickObject([barracks, twin], 200, 150, 5)).toBe(9);
  });
  it('picks among several structures by where the click is', () => {
    expect(pickObject([barracks, farBarracks], 650, 120, 28)).toBe(12);
    expect(pickObject([barracks, farBarracks], 150, 120, 28)).toBe(10);
  });
  it('an object with no outline still picks by its point (units, and structures whose footprint is unknown)', () => {
    expect(pickObject([{ id: 1, owner: 1, template: 'a', sx: 50, sy: 50, structure: true }], 60, 60, 28)).toBe(1);
  });
});

describe('convexHull and insideHull', () => {
  it('drops interior points and keeps the corners', () => {
    const h = convexHull([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 5, y: 5 }, { x: 5, y: 0 }]);
    expect(h).toHaveLength(4);
    expect(insideHull(h, 5, 5)).toBe(true);
    expect(insideHull(h, 11, 5)).toBe(false);
    expect(insideHull(h, 11, 5, 2)).toBe(true);
  });
  it('works for a slanted outline whichever way it winds', () => {
    const h = convexHull([{ x: 0, y: 0 }, { x: 10, y: 4 }, { x: 14, y: 14 }, { x: 4, y: 10 }]);
    expect(insideHull(h, 7, 7)).toBe(true);
    expect(insideHull(h, 13, 1)).toBe(false);
    expect(insideHull([...h].reverse(), 7, 7)).toBe(true);
    expect(insideHull([{ x: 0, y: 0 }, { x: 1, y: 1 }], 0, 0)).toBe(false);
  });
});

// solar.io's bug 5: "it's difficult to select planes without selecting the airfield too". EA's drag-select rules (SelectionXlat.cpp:190, 657-695).
describe('box select and structures', () => {
  const field: Pickable = { id: 10, owner: 1, template: 'Airfield', sx: 100, sy: 100, structure: true };
  const raptor = (id: number, sx: number, sy: number): Pickable => ({ id, owner: 1, template: 'Raptor', sx, sy });
  const box = { x0: 0, y0: 0, x1: 200, y1: 200 };

  it('a box over an airfield and its planes takes the planes only', () => {
    expect(boxSelect([field, raptor(1, 80, 90), raptor(2, 120, 110)], box)).toEqual([1, 2]);
  });
  it('a box over one structure and nothing else takes that structure', () => {
    expect(boxSelect([field], box)).toEqual([10]);
  });
  it('a box over several structures takes none of them', () => {
    expect(boxSelect([field, { ...field, id: 11, sx: 150 }], box)).toEqual([]);
  });
  it('a plane outside the box is not taken, and then the lone airfield is', () => {
    expect(boxSelect([field, raptor(1, 500, 500)], box)).toEqual([10]);
  });
});

describe('click on an airfield with planes parked on it', () => {
  const field: Pickable = { id: 10, owner: 1, template: 'Airfield', sx: 300, sy: 300, structure: true, hull: [{ x: 100, y: 200 }, { x: 500, y: 200 }, { x: 500, y: 400 }, { x: 100, y: 400 }] };
  const raptors: Pickable[] = [{ id: 1, owner: 1, template: 'Raptor', sx: 200, sy: 300 }, { id: 2, owner: 1, template: 'Raptor', sx: 400, sy: 300 }];
  it('a click on a plane picks that one plane, not the airfield', () => {
    expect(pickObject([field, ...raptors], 205, 305, 28)).toBe(1);
    expect(pickObject([field, ...raptors], 398, 296, 28)).toBe(2);
  });
  it('a click on the empty part of the airfield picks the airfield', () => {
    expect(pickObject([field, ...raptors], 300, 250, 28)).toBe(10);
  });
});

describe('picking a unit on its drawn art (a large walker could only be clicked at one spot)', () => {
  const box = (x0: number, y0: number, x1: number, y1: number) => convexHull([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
  const art = (x0: number, y0: number, x1: number, y1: number) => ({ reach: 200, hull: () => box(x0, y0, x1, y1) });
  // a walker drawn 160 x 200 pixels, its pick point near the feet
  const walker: Pickable = { id: 1, owner: 1, template: 'Walker', sx: 200, sy: 280, depth: 0.5, structure: false, outline: art(120, 100, 280, 300) };
  const tick: Pickable = { id: 2, owner: 1, template: 'Tick', sx: 260, sy: 150, depth: 0.6, structure: false, outline: art(250, 140, 270, 160) };
  const hub = (depth: number): Pickable => ({ id: 3, owner: 1, template: 'Hub', sx: 100, sy: 150, depth, structure: true, hull: box(0, 50, 200, 250) });

  it('a click on the visible head, far from the pick point, picks it; off the art it does not', () => {
    expect(pickObject([walker], 140, 120, 30)).toBe(1);
    expect(pickObject([walker], 300, 120, 30)).toBeNull();
    expect(pickClicked([walker], 1, 140, 120)).toEqual({ id: 1, own: true });
    expect(pickClicked([walker], 2, 140, 120)).toEqual({ id: 1, own: false });
  });
  it('a small unit under the walker\'s art is still picked at its own point, whoever owns it', () => {
    expect(pickObject([walker, tick], 255, 155, 30)).toBe(2);
    expect(pickOfTwo([walker], 28, [{ ...tick, owner: 2 }], 30, 255, 155)?.id).toBe(2);
  });
  it('where two units\' art overlaps away from both points, the front one wins', () => {
    const behind: Pickable = { ...walker, id: 4, depth: 0.7 };
    expect(pickObject([behind, walker], 140, 120, 30)).toBe(1);
    expect(pickOfTwo([behind], 28, [walker], 30, 140, 120)?.id).toBe(1);
  });
  it('against a building, whichever is in front wins', () => {
    expect(pickObject([walker, hub(0.6)], 140, 120, 30)).toBe(1);
    expect(pickObject([walker, hub(0.4)], 140, 120, 30)).toBe(3);
    expect(pickOfTwo([hub(0.6)], 28, [walker], 30, 140, 120)?.id).toBe(1);
  });
  it('the outline is only worked out near the pointer', () => {
    let asked = 0;
    pickObject([{ ...walker, outline: { reach: 200, hull: () => { asked++; return []; } } }], 900, 900, 30);
    expect(asked).toBe(0);
  });
});

describe("a mesh's extreme points", () => {
  it('keeps the corners and drops what is inside them', () => {
    const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].flatMap((z) => [x, y, z])));
    const found = extremePoints([0, 0, 0, ...corners, 0.5, 0.2, 0.1]).map((p) => [p.x, p.y, p.z]);
    expect(found).toHaveLength(8);
    expect(found).not.toContainEqual([0, 0, 0]);
    expect(found).not.toContainEqual([0.5, 0.2, 0.1]);
  });
});
