// A mission's shown areas (docs/plans/campaign-act2.md R1, unit E3): the areas a mission's document marks `shown: true`, and only those, drawn as rings at their place and size on
// the ground (render/missionAreas.ts, through the camera's projection) and on the radar (ui/minimap.ts), for as long as the mission runs. The test mission is 1.1 Landfall with two
// of its three areas marked shown (`haulYard` and `kilnGate`); `landing` stays unmarked. The committed Act 1 files mark none, so the shell test swaps in the marked copy.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MissionDoc } from '@threat-command/packs';
import { setActiveContentSet } from '@threat-command/client/content/contentSet';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { chooseContentSet } from '../../src/content/games';
import { helpBook } from '../../src/help/helpBook';
import { AREA_COLOR, AREA_GROUND, AREA_HALO, AREA_RADAR, EDGE_MAX, EDGE_MIN, areaEdge, pointedAreas, shownAreas, type ShownArea } from '../../src/ui/theme2050/campaign/areas';
import { MISSIONS, campaignWords } from '../../src/ui/theme2050/campaign/content';
import type { CampaignWords } from '../../src/ui/theme2050/campaign/content';
import type { MissionPanelView } from '../../src/ui/theme2050/campaign/panel';
import { MissionRun } from '../../src/ui/theme2050/campaign/run';
import { Shell2050 } from '../../src/ui/theme2050/shell';
import { MissionAreaLayer, edgeRuns, groundProjector } from '../../src/render/missionAreas';
import { Minimap, type MinimapFrame } from '../../src/ui/minimap';
import { FakeElement, installFakeDom } from './fakeDom';

/** Landfall's areas with `haulYard` and `kilnGate` marked shown (the committed file marks none). */
const marked = (doc: MissionDoc): MissionDoc => ({ ...doc, areas: doc.areas.map((a) => (a.id === 'landing' ? a : { ...a, shown: true as const })) });

// the shell finds missions through `missionOf`: it gets the marked Landfall, so the run reads the field from the document it starts
vi.mock('../../src/ui/theme2050/campaign/content', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/ui/theme2050/campaign/content')>();
  return { ...real, missionOf: (id: string) => { const d = real.missionOf(id); return d === undefined || id !== 'landfall' ? d : marked(d); } };
});

// without its marks (signposts.test.ts has those): this file is about the shown areas alone
const LANDFALL: MissionDoc = { ...(MISSIONS.find((m) => m.id === 'landfall') as MissionDoc), marks: [] };
const TEST = marked(LANDFALL);
// what the document says: haulYard (2400,1000) r 300, kilnGate (3350,800) r 120; landing (980,900) r 250 is not shown
const HAUL = { id: 'haulYard', x: 2400, y: 1000, r: 300 };
const GATE = { id: 'kilnGate', x: 3350, y: 800, r: 120 };

let words: CampaignWords;
beforeAll(async () => { words = await campaignWords(); await helpBook(); }, 30000);

describe('the ring model', () => {
  it('reads the shown areas from the document, in its order, at their circle; an unmarked area is not one', () => {
    expect(LANDFALL.areas.map((a) => [a.id, a.circle])).toEqual([['landing', [980, 900, 250]], ['haulYard', [2400, 1000, 300]], ['kilnGate', [3350, 800, 120]]]);
    expect(shownAreas(TEST)).toEqual([HAUL, GATE]);
    expect(shownAreas(LANDFALL)).toEqual([]);
  });

  it('no committed Act 1 mission marks an area shown, so their games draw no ring', () => {
    for (const m of MISSIONS.filter((d) => d.act === 1)) expect(shownAreas(m), m.id).toEqual([]);
  });

  it('an edge point every 40 world units or so, each on the circle, never fewer than 48 nor more than 160', () => {
    expect(areaEdge(GATE)).toHaveLength(EDGE_MIN);
    expect(areaEdge({ x: 0, y: 0, r: 500 })).toHaveLength(79);
    expect(areaEdge({ x: 0, y: 0, r: 5000 })).toHaveLength(EDGE_MAX);
    for (const p of areaEdge(HAUL)) expect(Math.hypot(p.x - HAUL.x, p.y - HAUL.y)).toBeCloseTo(300, 6);
  });
});

/**
 * A camera straight down (orthographic, column-major as the scene's matrices), two world units to a screen pixel on a 1200 x 600 screen: world (x, y) lands at (x / 2, y / 2) on the
 * screen, whatever the ground's height. Points past the screen's edge are still drawn; the SVG clips them.
 */
const TOP_DOWN = [1 / 1200, 0, 0, 0, 0, 0, 0, 0, 0, 1 / 600, 0, 0, -1, 1, 0.5, 1];
const DOWN = groundProjector(TOP_DOWN, (x, y) => (x + y) / 50, 1200, 600);

/** The SVG's three groups (wash, halos, lines) and their shapes, read off the stand-in DOM. */
function drawnLayer(parent: FakeElement): { svg: FakeElement; wash: FakeElement; halo: FakeElement; line: FakeElement } {
  const svg = parent.children[0] as FakeElement;
  const [wash, halo, line] = svg.children as [FakeElement, FakeElement, FakeElement];
  return { svg, wash, halo, line };
}
const pointsOf = (e: FakeElement): { x: number; y: number }[] => (e.getAttribute('points') ?? '').split(' ').map((p) => { const [x, y] = p.split(',').map(Number); return { x: x as number, y: y as number }; });

describe('the rings on the ground', () => {
  let dom: ReturnType<typeof installFakeDom>;
  beforeEach(() => { dom = installFakeDom(); });
  afterEach(() => dom.restore());

  it('the projection puts a world point where the camera sees it: x across, the map\'s y down the screen', () => {
    expect(DOWN(2400, 1000)).toMatchObject({ x: 1200, y: 500 });
    expect(DOWN(0, 0)).toMatchObject({ x: 0, y: 0 });
  });

  it('draws each shown area as a ring at its place and size, under one wash, halos under lines; the unmarked area gets nothing', () => {
    const root = new FakeElement('div');
    const layer = new MissionAreaLayer(root as unknown as HTMLElement);
    layer.set(shownAreas(TEST));
    layer.frame(DOWN);
    const { svg, wash, halo, line } = drawnLayer(root);
    expect(svg.style['display']).toBe('block');
    expect(svg.dataset['areas']).toBe('haulYard,kilnGate');
    expect([wash, halo, line].map((g) => g.getAttribute('class'))).toEqual(['mission-area-wash', 'mission-area-halo', 'mission-area-line']);
    // the look: the 2050 signal on a wider dark halo, a faint wash
    expect(line.getAttribute('stroke')).toBe(AREA_COLOR);
    expect(halo.getAttribute('stroke')).toBe(AREA_HALO);
    expect(Number(halo.getAttribute('stroke-width'))).toBeGreaterThan(Number(line.getAttribute('stroke-width')));
    expect(wash.getAttribute('fill')).toBe(AREA_COLOR);
    expect(Number(wash.getAttribute('opacity'))).toBe(AREA_GROUND.wash);
    for (const g of [wash, halo, line]) expect(g.children.map((c) => [c.tagName, c.getAttribute('data-area')])).toEqual([['polygon', 'haulYard'], ['polygon', 'kilnGate']]);
    // every point of each edge is the radius from the centre, at the screen's scale (half: two world units to a pixel); the wash and the halo follow the same edge
    for (const [i, a] of [HAUL, GATE].entries()) {
      const centre = { x: a.x / 2, y: a.y / 2 };
      for (const g of [wash, halo, line]) {
        const pts = pointsOf(g.children[i] as FakeElement);
        expect(pts).toHaveLength(areaEdge(a).length);
        for (const p of pts) expect(Math.abs(Math.hypot(p.x - centre.x, p.y - centre.y) - a.r / 2)).toBeLessThan(0.1);
      }
    }
    // nothing near the unmarked landing (980, 900): its centre on the screen is (490, 450), and every drawn point is a ring's radius from its own centre
    const near = line.children.flatMap((c) => pointsOf(c)).filter((p) => Math.hypot(p.x - 490, p.y - 450) < 250 / 2 + 5);
    expect(near).toEqual([]);
  });

  it('moves the same nodes as the camera moves, and an empty list clears the layer', () => {
    const root = new FakeElement('div');
    const layer = new MissionAreaLayer(root as unknown as HTMLElement);
    layer.set([HAUL]);
    layer.frame(DOWN);
    const before = drawnLayer(root).line.children[0] as FakeElement;
    const was = before.getAttribute('points');
    layer.frame((x, y) => ({ x: x / 2 + 30, y: y / 2 }));
    expect(drawnLayer(root).line.children[0]).toBe(before);
    expect(pointsOf(before)[0]).toEqual({ x: (2400 + 300) / 2 + 30, y: 500 });
    expect(before.getAttribute('points')).not.toBe(was);
    layer.set([]);
    expect(layer.areas).toEqual([]);
    expect(drawnLayer(root).svg.children).toEqual([]);
    expect(drawnLayer(root).svg.style['display']).toBe('none');
    layer.frame(DOWN);
    expect(drawnLayer(root).svg.children).toEqual([]);
  });

  it('a ring partly behind the camera is drawn as the open runs either side, a run over the first point kept whole', () => {
    const p = (x: number): { x: number; y: number } => ({ x, y: 0 });
    expect(edgeRuns([p(0), p(1), p(2)])).toEqual({ closed: true, runs: [[p(0), p(1), p(2)]] });
    expect(edgeRuns([p(0), p(1), null, p(3), p(4), null, p(6), p(7)])).toEqual({ closed: false, runs: [[p(3), p(4)], [p(6), p(7), p(0), p(1)]] });
    expect(edgeRuns([null, null, null])).toEqual({ closed: false, runs: [] });
    const root = new FakeElement('div');
    const layer = new MissionAreaLayer(root as unknown as HTMLElement);
    layer.set([HAUL]);
    // the camera loses the ring's south half (the points with y below the centre)
    layer.frame((x, y) => (y > HAUL.y + 1 ? null : { x: x / 2, y: y / 2 }));
    const { line } = drawnLayer(root);
    expect(line.children.map((c) => c.tagName)).toEqual(['polyline']);
  });
});

/** The radar's canvas, recorded (as minimapMesh.test.ts). */
type Op = { op: string; style?: string; alpha?: number; width?: number; args?: number[] };
class RecordingCtx {
  readonly ops: Op[] = [];
  fillStyle = '';
  strokeStyle = '';
  lineWidth = 1;
  globalAlpha = 1;
  imageSmoothingEnabled = true;
  private rec(op: string, args?: number[], kind?: 'fill' | 'stroke'): void {
    this.ops.push({ op, ...(args === undefined ? {} : { args }), ...(kind === 'fill' ? { style: this.fillStyle, alpha: this.globalAlpha } : {}), ...(kind === 'stroke' ? { style: this.strokeStyle, alpha: this.globalAlpha, width: this.lineWidth } : {}) });
  }
  clearRect(): void { this.rec('clearRect'); }
  fillText(text: string): void { this.rec('fillText', [text]); }
  strokeText(): void {}
  fillRect(...a: number[]): void { this.rec('fillRect', a, 'fill'); }
  strokeRect(): void { this.rec('strokeRect'); }
  drawImage(): void { this.rec('drawImage'); }
  putImageData(): void {}
  getImageData(): { data: Uint8ClampedArray } { return { data: new Uint8ClampedArray(4) }; }
  beginPath(): void { this.rec('beginPath'); }
  arc(...a: number[]): void { this.rec('arc', a); }
  moveTo(): void { this.rec('moveTo'); }
  lineTo(): void { this.rec('lineTo'); }
  closePath(): void {}
  fill(): void { this.rec('fill', undefined, 'fill'); }
  stroke(): void { this.rec('stroke', undefined, 'stroke'); }
  setLineDash(): void {}
}
class FakeCanvas {
  width = 150; height = 150;
  readonly ctx = new RecordingCtx();
  getBoundingClientRect(): { width: number } { return { width: 0 }; }
  getContext(): RecordingCtx { return this.ctx; }
  addEventListener(): void {}
  removeEventListener(): void {}
}

describe('the rings on the radar', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  let savedDoc: unknown;
  beforeEach(() => { savedDoc = g['document']; g['document'] = { createElement: () => new FakeCanvas() }; });
  afterEach(() => { g['document'] = savedDoc; });

  // Redcut Quarry is 4800 square: on the 150-pixel radar one world unit is 1/32 of a pixel, and the radar's y runs up the map
  const frame = (over: Partial<MinimapFrame> = {}): MinimapFrame => ({
    radarOn: true, marks: [{ id: 9, owner: 1, x: 700, y: 500, relation: 'own', structure: false, ghost: false }], shroud: null, camera: [], pings: [], tick: 1, colorOf: () => '#3366ff', ...over,
  });
  function drawn(f: MinimapFrame): { ops: Op[]; m: Minimap } {
    const canvas = new FakeCanvas();
    const m = new Minimap(canvas as unknown as HTMLCanvasElement, { onLook() {}, onOrder() {} });
    m.setMap(null, { width: 4800, height: 4800 });
    m.draw(f, 1);
    return { ops: canvas.ctx.ops, m };
  }

  it('each shown area is a ring at its place and size, washed once, a halo under the signal line, all under the unit marks', () => {
    const { ops, m } = drawn(frame({ areas: shownAreas(TEST) }));
    expect(m.lastAreas).toBe(2);
    const arcs = ops.filter((o) => o.op === 'arc').map((o) => (o.args as number[]).slice(0, 3).map((v) => Math.round(v * 100) / 100));
    expect(arcs).toEqual([[2400 / 32, 150 - 1000 / 32, 300 / 32], [3350 / 32, 150 - 800 / 32, 120 / 32]].map((a) => a.map((v) => Math.round(v * 100) / 100)));
    const wash = ops.filter((o) => o.op === 'fill' && o.style === AREA_COLOR);
    expect(wash).toEqual([{ op: 'fill', style: AREA_COLOR, alpha: AREA_RADAR.wash }]);
    const strokes = ops.filter((o) => o.op === 'stroke');
    expect(strokes.map((s) => [s.style, s.width])).toEqual([[AREA_HALO, AREA_RADAR.haloPx], [AREA_COLOR, AREA_RADAR.linePx]]);
    const markAt = ops.findIndex((o) => o.op === 'fillRect' && o.style === '#3366ff');
    expect(markAt).toBeGreaterThan(ops.indexOf(strokes[1] as Op));
  });

  it('on the radar: the first word of each name, after the rings', () => {
    const { ops } = drawn(frame({ areas: [{ id: 'hob', x: 600, y: 600, r: 100, name: 'Hob Green' }, { id: 'yard', x: 1200, y: 600, r: 100 }] }));
    expect(ops.filter((o) => o.op === 'fillText').map((o) => o.args[0])).toEqual(['Hob']);
  });

  it('a small area keeps a few pixels, so it stays a ring', () => {
    const { ops } = drawn(frame({ areas: [{ id: 'tiny', x: 2400, y: 2400, r: 40 }] }));
    const arc = ops.find((o) => o.op === 'arc') as Op;
    expect((arc.args as number[])[2]).toBe(AREA_RADAR.minRadiusPx);
  });

  it('no shown area, no ring: nothing in the signal colour', () => {
    for (const areas of [undefined, null, [], shownAreas(LANDFALL)]) {
      const { ops, m } = drawn(frame({ areas }));
      expect(m.lastAreas).toBe(0);
      expect(ops.filter((o) => o.style === AREA_COLOR || o.style === AREA_HALO)).toEqual([]);
    }
  });
});

describe('the mission run hands its shown areas to the map', () => {
  const view: MissionPanelView = { show: () => undefined, result: () => undefined, hide: () => undefined };

  it('as it starts, and clears them when the game is left', () => {
    const areas = vi.fn();
    const run = new MissionRun({ view, doc: TEST, difficulty: 'easy', words, fresh: true, mark: () => undefined, save: () => undefined, areas });
    expect(areas.mock.calls).toEqual([[[HAUL, GATE]]]);
    run.finish('victory', 9000, 'mission');
    expect(areas).toHaveBeenCalledTimes(1); // the game stays on behind the result card, and so do the rings
    run.dispose();
    expect(areas.mock.calls.at(-1)).toEqual([[]]);
  });

  it('a mission with no shown area hands over an empty list', () => {
    const areas = vi.fn();
    new MissionRun({ view, doc: LANDFALL, difficulty: 'easy', words, fresh: true, mark: () => undefined, save: () => undefined, areas });
    expect(areas.mock.calls).toEqual([[[]]]);
  });
});

describe('the shell and a mission with shown areas', () => {
  let dom: ReturnType<typeof installFakeDom>;
  beforeEach(() => {
    dom = installFakeDom();
    Object.assign(document, { getElementById: () => null, addEventListener: vi.fn(), removeEventListener: vi.fn(), createTextNode: (text: string) => Object.assign(new FakeElement('#text'), { textContent: text }) });
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), setInterval: () => 0, clearInterval: vi.fn(), matchMedia: () => ({ matches: true }), innerWidth: 1280, innerHeight: 720 });
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) });
    vi.stubGlobal('ResizeObserver', class { observe(): void {} });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });
  afterEach(() => { setActiveContentSet(null); dom.restore(); vi.unstubAllGlobals(); });

  it('starting the mission draws its shown areas, read from its document; leaving the game clears them', async () => {
    const content = chooseContentSet(new URLSearchParams('game=2050'));
    setActiveContentSet(content);
    configureSides([['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }], ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }]]);
    const setMissionAreas = vi.fn();
    const app = {
      content, uiHost: { bridge: { state: () => ({ tick: 0 }) } }, controlBar: { radarCanvasEl: {}, coach: new Set<string>() }, pendingStart: null as unknown, eventTap: null,
      client: { store: { cur: new Map(), prev: new Map() } }, beginRulesSkirmishOn: vi.fn(async () => undefined),
      setCameraPose: vi.fn(), setCoachMarks: vi.fn(), setMissionAreas, hud: { say: vi.fn(), root: new FakeElement('div') },
    };
    const maps = {
      coreSlugs: () => ['redcut'],
      coreMeta: async () => ({ id: 'redcut', title: 'Redcut Quarry', players: 4, sizeClass: 'S' }),
      coreSource: async () => ({ 'map.json': new TextEncoder().encode('{}') }),
      compile: async () => ({ id: 'redcut', files: {}, logicHash: 'a'.repeat(64), heights: new Uint8Array(4),
        map: { label: 'Redcut Quarry', grid: { samplesX: 2, samplesY: 2, border: 0 }, boundaries: [], startPositions: [[800, 800, 0], [800, 4000, 0], [4000, 4000, 0], [4000, 800, 0]], objects: [], waterAreas: [] } }),
      paletteOf: () => ({ supply: { main: 'u2050.SupplyDock', expansion: 'u2050.SupplyDock' } }),
    };
    const shell = new Shell2050(app as never, {} as never, { maps, skinPack: () => ({}), storage: localStorage } as never);
    shell.state = 'menu';
    vi.useFakeTimers();
    try { await shell.startMission('landfall', 'easy'); } finally { vi.useRealTimers(); }
    expect(shell.lastError).toBeNull();
    expect(shell.mission?.running).toBe(true);
    // and Landfall's own opening marks: the two supply docks by the landing
    const dock = { r: 90, name: 'Supply dock' };
    expect(setMissionAreas.mock.calls).toEqual([[[HAUL, GATE, { id: 'mark0', x: 691, y: 394, ...dock }, { id: 'mark1', x: 394, y: 691, ...dock }]]]);
    // the last buildings the sim worker names join the rings and the offline radar's edge arrows, and leave with the building
    const mission = { id: 'landfall', objectives: [{ id: 'establish', state: 'active' as const }], ended: null };
    shell.mission?.frame({ mission, targets: [{ id: 7, x: 2000, y: 2100, r: 90 }], tick: 1, outcome: null });
    const rings = setMissionAreas.mock.calls.at(-1)![0] as ShownArea[];
    expect(rings.at(-1)).toEqual({ id: 'target7@2000,2100', x: 2000, y: 2100, r: 90, name: 'Target' });
    expect(pointedAreas(rings).map((r) => r.id)).toEqual(['mark0', 'mark1', 'target7@2000,2100']);
    shell.mission?.frame({ mission, tick: 2, outcome: null });
    expect((setMissionAreas.mock.calls.at(-1)![0] as ShownArea[]).map((r) => r.id)).toEqual(['haulYard', 'kilnGate', 'mark0', 'mark1']);
    shell.toMenu();
    expect(setMissionAreas.mock.calls.at(-1)).toEqual([[]]);
  });
});

describe('the names of named areas', () => {
  const NAMED: ShownArea[] = [{ id: 'hob', x: 600, y: 600, r: 100, name: 'Hob Green' }, { id: 'yard', x: 1200, y: 600, r: 100 }];
  let dom: ReturnType<typeof installFakeDom>;
  beforeEach(() => { dom = installFakeDom(); });
  afterEach(() => dom.restore());

  it('a shown area carries its document name', () => {
    const d = { areas: [{ id: 'hob', circle: [600, 600, 100] as [number, number, number], shown: true as const, name: 'Hob Green' }] };
    expect(shownAreas(d)).toEqual([{ id: 'hob', x: 600, y: 600, r: 100, name: 'Hob Green' }]);
  });

  it('on the ground: the name stands centred above its ring; an unnamed area gets none', () => {
    const root = new FakeElement('div');
    const layer = new MissionAreaLayer(root as unknown as HTMLElement);
    layer.set(NAMED);
    layer.frame(DOWN);
    const names = (root.children[0] as FakeElement).children[3] as FakeElement;
    expect(names.children.map((t) => t.textContent)).toEqual(['Hob Green']);
    const text = names.children[0] as FakeElement;
    expect(Number(text.getAttribute('x'))).toBe(300);
    expect(Number(text.getAttribute('y'))).toBe(244); // the ring's top is at 250 on this screen, the name 6 above it
  });

  it("on the ground: a name goes over a structure's badge that stands where it would be written, and over the next badge up", () => {
    const root = new FakeElement('div');
    const layer = new MissionAreaLayer(root as unknown as HTMLElement);
    const nameY = (badges: { x: number; y: number; r: number }[]): number => {
      layer.badges = () => badges;
      layer.set([]);
      layer.set(NAMED);
      layer.frame(DOWN);
      return Number((((root.children[0] as FakeElement).children[3] as FakeElement).children[0] as FakeElement).getAttribute('y'));
    };
    // the name's line is at (300, 244), its letters from 230
    expect(nameY([{ x: 300, y: 230, r: 26 }])).toBe(198); // the badge's top is at 204
    expect(nameY([{ x: 300, y: 180, r: 20 }, { x: 300, y: 230, r: 26 }])).toBe(154);
    // a badge under the name, far above it or off to the side moves nothing
    expect(nameY([{ x: 300, y: 300, r: 26 }, { x: 300, y: 150, r: 26 }, { x: 400, y: 230, r: 26 }])).toBe(244);
  });
});

