// The edge pointers to a mission's marks while the radar is offline (render/markPointers.ts): where they stand, which marks get one, and when they go. The numbers use the plain
// top-down camera of campaignAreas.test.ts, two world units to a pixel on a 1200 by 600 screen that looks at (1200, 600). The App's own frame step runs on a stand-in host.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MissionDoc, ObjectiveState } from '@threat-command/packs';
import { App } from '../../src/app';
import { MarkPointerLayer, edgeSpot, labelSpot, markInView, markPointers, pointerBoxes, type Box, type MarkPointer, type PointerView } from '../../src/render/markPointers';
import { areaShapes, ringNameBoxes } from '../../src/render/missionAreas';
import { markAreas, pointedAreas, type ShownArea } from '../../src/ui/theme2050/campaign/areas';
import { MISSIONS } from '../../src/ui/theme2050/campaign/content';
import { FakeElement, installFakeDom } from './fakeDom';

const half = (x: number, y: number): { x: number; y: number } => ({ x: x / 2, y: y / 2 });
const FIELD: Box = { left: 0, top: 0, right: 1200, bottom: 600 };
/** A HUD plate against the right edge, as the objectives panel is. */
const PANEL: Box = { left: 900, top: 100, right: 1200, bottom: 500 };
const view = (over: Partial<PointerView> = {}): PointerView => ({ project: half, flat: half, look: { x: 1200, y: 600 }, field: FIELD, plates: [], unit: 1, ...over });
const at = (n: number, x: number, y: number, name?: string, r = 100): ShownArea => ({ id: `mark${n}`, x, y, r, ...(name === undefined ? {} : { name }) });
const spots = (list: readonly MarkPointer[]): unknown[] => list.map((p) => [p.id, Math.round(p.x), Math.round(p.y), p.side, Math.round((p.angle * 180) / Math.PI)]);

describe('where a pointer stands', () => {
  it('at the edge of the view on the line to the mark, turned towards it, on each side', () => {
    expect(spots(markPointers([at(0, 4000, 600)], view()))).toEqual([['mark0', 1176, 300, 'right', 0]]);
    expect(spots(markPointers([at(0, -900, 600)], view()))).toEqual([['mark0', 24, 300, 'left', 180]]);
    expect(spots(markPointers([at(0, 1200, 3000)], view()))).toEqual([['mark0', 600, 576, 'bottom', 90]]);
    expect(spots(markPointers([at(0, 1200, -900)], view()))).toEqual([['mark0', 600, 24, 'top', -90]]);
    expect(spots(markPointers([at(0, 3200, 1100)], view()))).toEqual([['mark0', 1176, 444, 'right', 14]]);
  });

  it('a mark behind the camera still gets its direction', () => {
    const lost = (x: number, y: number): { x: number; y: number } | null => (y > 1500 ? null : half(x, y));
    expect(spots(markPointers([at(0, 1200, 9000)], view({ project: lost, flat: lost })))).toEqual([['mark0', 600, 576, 'bottom', 90]]);
  });

  it('stands beside a HUD plate in its way, not under it', () => {
    expect(spots(markPointers([at(0, 4000, 600)], view({ plates: [PANEL] })))).toEqual([['mark0', 880, 300, 'right', 0]]);
    expect(spots(markPointers([at(0, 1200, 3000)], view({ plates: [PANEL] })))).toEqual([['mark0', 600, 576, 'bottom', 90]]);
    expect(edgeSpot({ x: 600, y: 300 }, { x: 0, y: -1 }, FIELD, [{ left: 500, top: 0, right: 700, bottom: 40 }])).toEqual({ x: 600, y: 40, side: 'top' });
  });

  it('stands further in on a larger screen, where it is drawn larger', () => {
    const same = (x: number, y: number): { x: number; y: number } => ({ x, y });
    const big = view({ field: { left: 0, top: 0, right: 2400, bottom: 1200 }, project: same, flat: same, unit: 2 });
    expect(spots(markPointers([at(0, 9000, 600)], big))).toEqual([['mark0', 2352, 600, 'right', 0]]);
  });
});

describe('which marks have one', () => {
  it('none once the mark is in view: its middle, or a quarter of its ring; a sliver of the ring is not enough', () => {
    expect(markPointers([at(0, 2300, 600)], view())).toEqual([]);
    expect(markPointers([at(0, 2450, 600, undefined, 300)], view())).toEqual([]); // the middle is 25 px off the screen, 45% of the ring is on it
    expect(markPointers([at(0, 2450, 600, undefined, 60)], view()).map((p) => p.id)).toEqual(['mark0']); // 19% of the ring is
  });

  it('a mark behind a HUD plate is not in view', () => {
    expect(markInView(at(0, 2100, 600), view())).toBe(true);
    expect(markInView(at(0, 2100, 600), view({ plates: [PANEL] }))).toBe(false);
    expect(spots(markPointers([at(0, 2100, 600)], view({ plates: [PANEL] })))).toEqual([['mark0', 880, 300, 'right', 0]]);
  });

  it('one per name, to the nearest, and none while any of that name is in view', () => {
    const pools = [at(0, 6000, 600, 'Truck pool'), at(1, 1200, 3000, 'Truck pool'), at(2, 1200, 9000, 'Truck pool')];
    expect(markPointers(pools, view()).map((p) => [p.id, p.name])).toEqual([['mark1', 'Truck pool']]);
    expect(markPointers([...pools, at(3, 1000, 600, 'Truck pool')], view())).toEqual([]);
  });

  it('three at most, the nearest first, and one for marks in the same direction', () => {
    const four = [at(0, 9000, 600, 'East'), at(1, -900, 600, 'West'), at(2, 1200, 2500, 'South'), at(3, 1200, -4000, 'North')];
    expect(markPointers(four, view()).map((p) => p.name)).toEqual(['South', 'West', 'North']);
    expect(markPointers([at(0, 6000, 640, 'Far'), at(1, 3000, 600, 'Near')], view()).map((p) => p.name)).toEqual(['Near']);
  });

  it('the open objectives\' marks; with none open, the places the mission shows by name; never an unnamed zone', () => {
    const zone: ShownArea = { id: 'reach', x: 1, y: 1, r: 500 };
    const place: ShownArea = { id: 'overpass', x: 2, y: 2, r: 90, name: 'Overpass' };
    expect(pointedAreas([zone, place, at(0, 5, 5)]).map((a) => a.id)).toEqual(['mark0']);
    expect(pointedAreas([zone, place]).map((a) => a.id)).toEqual(['overpass']);
    expect(pointedAreas([zone])).toEqual([]);
  });

  it('knows the marks a real mission opens: 1.3 Pine Recon, which has no radar', () => {
    const doc = MISSIONS.find((m) => m.id === 'pine-recon') as MissionDoc;
    const open = markAreas(doc, new Map(doc.objectives.map((o) => [o.id, 'active' as ObjectiveState])));
    expect(open.map((a) => a.name)).toEqual(expect.arrayContaining(['West junction', 'East junction', 'North road']));
    expect(pointedAreas([{ id: 'zone', x: 0, y: 0, r: 10, name: 'A place' }, ...open])).toEqual(open);
  });
});

describe('the name beside it', () => {
  const p = (side: MarkPointer['side'], x: number, y: number): MarkPointer => ({ key: 'West junction', id: 'mark0', x, y, angle: 0, side, name: 'West junction' });
  it('is on the field\'s side of the arrow, and slides along the edge rather than off the screen', () => {
    expect(labelSpot(p('right', 1176, 300), view())).toMatchObject({ x: 1157, anchor: 'end' });
    expect(labelSpot(p('left', 24, 300), view())).toMatchObject({ x: 43, anchor: 'start' });
    expect(labelSpot(p('top', 600, 24), view())).toMatchObject({ x: 600, anchor: 'middle' });
    expect(labelSpot(p('top', 1170, 24), view())).toMatchObject({ x: 1179, anchor: 'end' });
    expect(labelSpot(p('bottom', 30, 576), view())).toMatchObject({ x: 21, anchor: 'start' });
    expect(labelSpot(p('top', 600, 24), view()).y).toBeGreaterThan(24);
    expect(labelSpot(p('bottom', 600, 576), view()).y).toBeLessThan(576);
  });
});

describe('the layer', () => {
  let dom: ReturnType<typeof installFakeDom>;
  beforeEach(() => { dom = installFakeDom(); });
  afterEach(() => dom.restore());

  it('draws an arrow and a name per pointer, keeps the node as the camera moves, fades one that goes, and never takes a click', () => {
    const root = new FakeElement('div');
    const layer = new MarkPointerLayer(root as unknown as HTMLElement);
    const svg = root.children[0] as FakeElement;
    expect(svg.getAttribute('style')).toContain('pointer-events:none');
    expect(svg.children).toEqual([]);
    layer.show(markPointers([at(0, 4000, 600, 'East junction')], view()), view());
    const node = svg.children[0] as FakeElement;
    const [arrow, name] = node.children as [FakeElement, FakeElement];
    expect(arrow.getAttribute('transform')).toBe('translate(1176.0 300.0) rotate(0.0) scale(1.00)');
    expect(name.textContent).toBe('East junction');
    expect(node.style['opacity']).toBe('1');
    layer.show(markPointers([at(0, 1200, 3000, 'East junction')], view()), view());
    expect(svg.children[0]).toBe(node);
    expect(arrow.getAttribute('transform')).toBe('translate(600.0 576.0) rotate(90.0) scale(1.00)');
    layer.show([], view());
    expect(node.style['opacity']).toBe('0');
    layer.clear();
    expect(svg.children).toEqual([]);
  });
});

describe('the App\'s frame step', () => {
  // campaignAreas.test.ts's TOP_DOWN: the same two world units to a pixel
  const TOP_DOWN = [1 / 1200, 0, 0, 0, 0, 0, 0, 0, 0, 1 / 600, 0, 0, -1, 1, 0.5, 1];
  const step = (App.prototype as unknown as { updateMissionAreas(this: unknown): void }).updateMissionAreas;
  let dom: ReturnType<typeof installFakeDom>;
  beforeEach(() => { dom = installFakeDom(); Object.assign(document, { querySelectorAll: () => [] }); });
  afterEach(() => dom.restore());

  interface Host { missionAreas: { areas: ShownArea[] }; client: { store: { players: { radar: boolean }[] } } }
  function host(areas: ShownArea[], radar: boolean): { h: Host; shown: () => string[] } {
    const root = new FakeElement('div');
    const layer = new MarkPointerLayer(root as unknown as HTMLElement);
    const h = Object.assign(Object.create(App.prototype) as Host, {
      skirmishLive: true, frameNo: 0, hudBoxes: null, hud: { root }, markPointers: layer, missionAreas: { areas, frame: () => undefined }, heightFn: () => () => 0,
      gs: { width: 1200, height: 600, transform: () => TOP_DOWN, groundAt: (x: number, y: number) => ({ x: x * 2, y: y * 2 }) },
      client: { store: { players: [{ radar }, { radar }] } },
    });
    return { h, shown: () => layer.shown.map((p) => `${p.name} ${p.side} ${Math.round(p.x)}`) };
  }

  it('points to an off-screen mark while the radar is offline, stops once it is in view, and starts again when it leaves', () => {
    const { h, shown } = host([at(0, 4000, 600, 'East junction')], false);
    step.call(h);
    expect(shown()).toEqual(['East junction right 1176']);
    h.missionAreas.areas = [at(0, 1300, 640, 'East junction')];
    step.call(h);
    expect(shown()).toEqual([]);
    h.missionAreas.areas = [at(0, -900, 600, 'East junction')];
    step.call(h);
    expect(shown()).toEqual(['East junction left 24']);
  });

  it('keeps a pointer off the ring names the mission layer has drawn', () => {
    const { h, shown } = host([at(0, 1200, -900, 'Factory road')], false);
    step.call(h);
    expect(shown()).toEqual(['Factory road top 600']);
    Object.assign(h.missionAreas, { nameBoxes: [{ left: 570, top: 40, right: 630, bottom: 58 }] });
    step.call(h);
    expect(shown()).toEqual(['Factory road top 688']);
  });

  it('has none while the radar is on, and drops them when it comes on or the marks are gone', () => {
    const on = host([at(0, 4000, 600, 'East junction')], true);
    step.call(on.h);
    expect(on.shown()).toEqual([]);
    const { h, shown } = host([at(0, 4000, 600, 'East junction')], false);
    step.call(h);
    expect(shown()).toHaveLength(1);
    for (const p of h.client.store.players) p.radar = true;
    step.call(h);
    expect(shown()).toEqual([]);
    for (const p of h.client.store.players) p.radar = false;
    step.call(h);
    expect(shown()).toHaveLength(1);
    h.missionAreas.areas = [];
    step.call(h);
    expect(shown()).toEqual([]);
  });
});

describe('clear of the ring names', () => {
  /** A ring's name just under the top edge, where the pointer to a mark due north would write its own. */
  const NAME: Box = { left: 570, top: 40, right: 630, bottom: 58 };
  const north = [at(0, 1200, -900, 'Factory road')];
  const over = (a: Box, b: Box): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

  it('slides along the edge until neither its arrow nor its name covers one', () => {
    const v = view({ names: [NAME] });
    const [p] = markPointers(north, v);
    expect([Math.round(p!.x), Math.round(p!.y), p!.side]).toEqual([688, 24, 'top']);
    for (const box of pointerBoxes(p!, v)) expect(over(box, NAME)).toBe(false);
  });

  it('stays where it is when the name is elsewhere, or no place in reach is clear', () => {
    expect(spots(markPointers(north, view({ names: [{ left: 100, top: 300, right: 160, bottom: 318 }] })))).toEqual([['mark0', 600, 24, 'top', -90]]);
    expect(spots(markPointers(north, view({ names: [{ left: 0, top: 0, right: 1200, bottom: 600 }] })))).toEqual([['mark0', 600, 24, 'top', -90]]);
  });

  it('are measured from the labels as drawn', () => {
    const shapes = areaShapes([at(0, 1200, 600, 'Overpass')], half);
    expect(ringNameBoxes(shapes).map((b) => [Math.round(b.left), Math.round(b.right), Math.round(b.bottom - b.top)])).toEqual([[566, 634, 18]]);
  });
});
