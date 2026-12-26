// The tools (docs/plans/maps-2050.md 5.2): a pointer gesture becomes one command. Every tool has a case that drives it by gesture on First Light.
import { describe, expect, it } from 'vitest';
import { ALL_TOOLS, TOOL_GROUPS, createTool as create, defaultToolOptions, riverPolygon } from '../../src/editor';
import type { EditCommand, MapDoc, Pt, Tool, ToolId, ToolOptions } from '../../src/editor';
import { folderBytes, openDoc } from './helpers';

/** Every tool a test below has driven: the last test checks that the list is covered. */
const driven = new Set<ToolId>();
const createTool = (...a: Parameters<typeof create>): Tool => { driven.add(a[0]); return create(...a); };

interface Run { doc: MapDoc; tool: Tool; errors: string[]; applied: EditCommand[]; samples: { height: number; texture: number }[] }

function setup(id: ToolId, opts: Partial<ToolOptions> = {}, derived: { label: string; target: number; points: Pt[] }[] = []): Run {
  const doc = openDoc();
  const run: Run = { doc, errors: [], applied: [], samples: [], tool: null as unknown as Tool };
  run.tool = createTool(id, doc, { ...defaultToolOptions(), template: 'fx.SupplyDock', roadType: 'dirt', bridgeTemplate: 'span', scatterTemplates: ['fx.SupplyDock'], ...opts }, {
    derivedPaths: () => derived,
    onError: (m) => run.errors.push(m),
    onApplied: (c) => run.applied.push(c),
    onSample: (s) => run.samples.push(s),
  });
  return run;
}

const click = (t: Tool, p: Pt): void => { t.down(p); t.up(p); };
const drag = (t: Tool, pts: Pt[]): void => { t.down(pts[0] as Pt); for (const p of pts.slice(1)) t.move(p); t.up(pts[pts.length - 1] as Pt); };

describe('brush tools: a stroke is one command', () => {
  const strokeCases: [ToolId, Partial<ToolOptions>, (r: Run, before: MapDoc) => void][] = [
    ['raise', { strength: 8 }, (r, b) => expect(r.doc.heightAt(1100, 1000)).toBeGreaterThan(b.heightAt(1100, 1000) + 3)],
    ['lower', { strength: 8 }, (r, b) => expect(r.doc.heightAt(1100, 1000)).toBeLessThan(b.heightAt(1100, 1000) - 3)],
    ['smooth', { strength: 1 }, (r, b) => expect(folderBytes(r.doc.folder)).not.toBe(folderBytes(b.folder))],
    ['flatten', { flattenHeight: 70, strength: 1, falloff: 'linear' }, (r) => expect(Math.abs(r.doc.heightAt(1050, 1000) - 70)).toBeLessThan(1)],
    ['plateau', { level: 30, strength: 1, falloff: 'linear' }, (r) => expect(Math.abs(r.doc.heightAt(1050, 1000) / 30 - Math.round(r.doc.heightAt(1050, 1000) / 30))).toBeLessThan(0.05)],
    ['noise', { strength: 6 }, (r, b) => expect(folderBytes(r.doc.folder)).not.toBe(folderBytes(b.folder))],
    ['paint', { texture: 3 }, (r) => expect(r.doc.paintAt(1050, 1000)).toBe(3)],
    ['pass-block', {}, (r) => expect(r.doc.folder.passability.includes(1)).toBe(true)],
    ['pass-open', {}, (r) => expect(r.doc.folder.passability.includes(2)).toBe(true)],
  ];
  for (const [id, opts, check] of strokeCases) {
    it(`${id}: a drag is one history entry, undo restores the bytes`, () => {
      const r = setup(id, { size: 60, ...opts });
      const before = openDoc();
      drag(r.tool, [[1000, 1000], [1030, 1000], [1060, 1000], [1100, 1000]]);
      expect(r.errors).toEqual([]);
      expect(r.doc.undoDepth).toBe(1);
      check(r, before);
      r.doc.undo();
      expect(folderBytes(r.doc.folder)).toBe(folderBytes(before.folder));
    });
  }

  it('pass-clear removes an override', () => {
    const r = setup('pass-block', { size: 60 });
    drag(r.tool, [[1000, 1000], [1060, 1000]]);
    const g = r.doc.folder.doc.grid;
    const cell = (x: number, y: number): number => r.doc.folder.passability[(Math.floor(y / 10) + g.border) * (g.samplesX - 1) + Math.floor(x / 10) + g.border] as number;
    expect(cell(1030, 1005)).toBe(1);
    const clear = createTool('pass-clear', r.doc, { ...defaultToolOptions(), size: 80 });
    drag(clear, [[1000, 1000], [1060, 1000]]);
    expect(cell(1030, 1005)).toBe(0);
  });

  it('a fast drag is filled in so the stroke has no gaps', () => {
    const r = setup('raise', { size: 40, strength: 6 });
    drag(r.tool, [[600, 1000], [1400, 1000]]);
    const cmd = r.doc.commands()[0];
    expect(cmd?.op).toBe('height.brush');
    if (cmd?.op === 'height.brush') {
      expect(cmd.args.points.length).toBeGreaterThan(50);
      for (let i = 1; i < cmd.args.points.length; i++) expect(Math.hypot(cmd.args.points[i]![0] - cmd.args.points[i - 1]![0], cmd.args.points[i]![1] - cmd.args.points[i - 1]![1])).toBeLessThanOrEqual(10.01);
    }
  });

  it('flatten without a typed height flattens to the height under the first click', () => {
    const r = setup('flatten', { size: 80, flattenHeight: null, strength: 1, falloff: 'linear' });
    const start = openDoc().heightAt(1000, 1000);
    drag(r.tool, [[1000, 1000], [1040, 1000]]);
    expect(Math.abs(r.doc.heightAt(1020, 1000) - start)).toBeLessThan(1);
  });

  it('Escape in the middle of a stroke puts the ground back', () => {
    const r = setup('raise', { size: 60, strength: 8 });
    const before = folderBytes(r.doc.folder);
    r.tool.down([1000, 1000]);
    r.tool.move([1060, 1000]);
    expect(folderBytes(r.doc.folder)).not.toBe(before);
    r.tool.cancel();
    expect(folderBytes(r.doc.folder)).toBe(before);
    expect(r.doc.undoDepth).toBe(0);
    expect(r.doc.canUndo).toBe(false);
    r.doc.apply({ op: 'meta.set', args: { title: 'ok' } });
  });

  it('the preview is the brush at the pointer', () => {
    const r = setup('raise', { size: 75 });
    expect(r.tool.preview).toBeNull();
    r.tool.hover([300, 400]);
    expect(r.tool.preview).toEqual({ kind: 'brush', center: [300, 400], radius: 75, shape: 'circle' });
  });
});

describe('click and drag tools', () => {
  it('ramp: a drag from low to high slopes the ground between', () => {
    const r = setup('ramp', { size: 30 });
    r.doc.apply({ op: 'height.brush', args: { mode: 'raise', size: 60, strength: 40, points: [[1100, 900]] } });
    drag(r.tool, [[900, 900], [1000, 900], [1100, 900]]);
    expect(r.applied.at(-1)?.op).toBe('height.ramp');
    expect(r.doc.heightAt(1000, 900)).toBeGreaterThan(r.doc.heightAt(900, 900) + 3);
  });

  it('eyedropper: reads the height and texture into the options without a command', () => {
    const r = setup('eyedropper');
    const depth = r.doc.undoDepth;
    click(r.tool, [1000, 1000]);
    expect(r.doc.undoDepth).toBe(depth);
    expect(r.tool.options.flattenHeight).toBeCloseTo(r.doc.heightAt(1000, 1000), 2);
    expect(r.tool.options.texture).toBe(r.doc.paintAt(1000, 1000));
    expect(r.samples).toHaveLength(1);
  });

  it('fill: a click fills the connected area', () => {
    const r = setup('fill', { texture: 3 });
    r.doc.apply({ op: 'paint.brush', args: { texture: 1, size: 40, points: [[1000, 1000]] } });
    click(r.tool, [1000, 1000]);
    expect(r.doc.paintAt(1000, 1000)).toBe(3);
    expect(r.doc.paintAt(1030, 1000)).toBe(3);
  });

  it('replace: a click replaces the clicked texture map-wide, or only in the brush', () => {
    const r = setup('replace', { texture: 1 });
    r.doc.apply({ op: 'paint.brush', args: { texture: 3, size: 40, points: [[1000, 1000], [300, 300]] } });
    const rock = r.doc.paintAt(1000, 1000);
    expect(rock).toBe(3);
    click(r.tool, [1000, 1000]);
    expect(r.doc.folder.paint.includes(3)).toBe(false);
    const local = setup('replace', { texture: 1, replaceInBrush: true, size: 50 });
    local.doc.apply({ op: 'paint.brush', args: { texture: 3, size: 40, points: [[1000, 1000], [300, 300]] } });
    click(local.tool, [1000, 1000]);
    expect(local.doc.paintAt(1000, 1000)).toBe(1);
    expect(local.doc.paintAt(300, 300)).toBe(3);
  });

  it('autopaint: a click repaints steep ground around it as rock', () => {
    const r = setup('autopaint', { size: 200, autoGround: [0, 1], autoRock: 3, autoSlope: 2 });
    r.doc.apply({ op: 'paint.replace', args: { from: 3, to: 0 } });
    r.doc.apply({ op: 'height.brush', args: { mode: 'raise', size: 90, strength: 25, points: [[1000, 1000]] } });
    click(r.tool, [1000, 1000]);
    expect(r.doc.folder.paint.includes(3)).toBe(true);
  });

  it('object-place: a click places the template, snapped to the grid', () => {
    const r = setup('object-place', { snap: 50, angle: 1 });
    click(r.tool, [1013, 1037]);
    expect(r.doc.folder.doc.objects.at(-1)).toMatchObject({ template: 'fx.SupplyDock', pos: [1000, 1050], angle: 1 });
    r.tool.hover([1013, 1037]);
    expect(r.tool.preview).toMatchObject({ kind: 'ghost', at: [1000, 1050] });
  });

  it('object-move: dragging an object moves it and keeps its uid', () => {
    const r = setup('object-move');
    drag(r.tool, [[585, 710], [620, 700], [660, 690]]);
    expect(r.doc.folder.doc.objects[0]).toMatchObject({ uid: 'o0001', pos: [660, 690] });
  });

  it('object-move: a drag that starts on nothing moves nothing', () => {
    const r = setup('object-move');
    drag(r.tool, [[1700, 300], [1600, 300]]);
    expect(r.doc.undoDepth).toBe(0);
  });

  it('object-rotate: dragging around an object turns it toward the pointer', () => {
    const r = setup('object-rotate');
    drag(r.tool, [[585, 710], [585, 800]]);
    expect(r.doc.folder.doc.objects[0]?.angle).toBeCloseTo(Math.PI / 2, 2);
  });

  it('object-delete: a click on an object deletes it', () => {
    const r = setup('object-delete');
    click(r.tool, [586, 711]);
    expect(r.doc.folder.doc.objects.some((o) => o.uid === 'o0001')).toBe(false);
  });

  it('object-duplicate: a click on an object duplicates it', () => {
    const r = setup('object-duplicate');
    click(r.tool, [585, 710]);
    expect(r.doc.folder.doc.objects.length).toBe(11);
  });

  it('object-scatter: a click scatters objects, a different set each click', () => {
    const r = setup('object-scatter', { size: 150, scatterSpacing: 40, scatterCount: 6 });
    click(r.tool, [300, 1700]);
    const first = r.doc.folder.doc.objects.slice(10).map((o) => o.pos.join());
    click(r.tool, [300, 1700]);
    const second = r.doc.folder.doc.objects.slice(10 + first.length).map((o) => o.pos.join());
    expect(first.length).toBeGreaterThan(2);
    expect(second.length).toBeGreaterThan(0);
    expect(second).not.toEqual(first);
  });

  it('object-erase: a click erases the objects in the brush', () => {
    const r = setup('object-erase', { size: 40, scatterTemplates: [] });
    click(r.tool, [585, 710]);
    expect(r.doc.folder.doc.objects.some((o) => o.uid === 'o0001')).toBe(false);
    expect(r.doc.folder.doc.objects.length).toBe(9);
  });

  it('road: clicks add points and Enter makes the road', () => {
    const r = setup('road');
    click(r.tool, [100, 100]);
    click(r.tool, [400, 300]);
    r.tool.hover([600, 300]);
    expect(r.tool.preview).toEqual({ kind: 'polyline', points: [[100, 100], [400, 300], [600, 300]], closed: false });
    expect(r.doc.folder.doc.roads).toEqual([]);
    r.tool.commit();
    expect(r.doc.folder.doc.roads).toEqual([{ uid: 'r01', type: 'dirt', points: [[100, 100], [400, 300]], tight: false }]);
  });

  it('road: Escape throws the points away and a single point is refused', () => {
    const r = setup('road');
    click(r.tool, [100, 100]);
    r.tool.cancel();
    r.tool.commit();
    expect(r.doc.folder.doc.roads).toEqual([]);
    click(r.tool, [100, 100]);
    r.tool.commit();
    expect(r.errors[0]).toMatch(/at least 2 points/);
  });

  it('bridge: two clicks make a bridge', () => {
    const r = setup('bridge');
    click(r.tool, [100, 100]);
    click(r.tool, [250, 100]);
    expect(r.doc.folder.doc.bridges).toEqual([{ uid: 'b01', template: 'span', from: [100, 100], to: [250, 100], name: null }]);
  });

  it('water-polygon: clicks and Enter close a pond at the set height', () => {
    const r = setup('water-polygon', { waterHeight: 33 });
    for (const p of [[100, 100], [300, 100], [300, 300], [100, 300]] as Pt[]) click(r.tool, p);
    r.tool.commit();
    expect(r.doc.folder.doc.water[0]).toMatchObject({ kind: 'standing', height: 33 });
    expect(r.doc.folder.doc.water[0]?.points).toHaveLength(4);
  });

  it('water-river: a course with a width becomes a simple river polygon', () => {
    const r = setup('water-river', { riverWidth: 60, waterHeight: 12 });
    for (const p of [[100, 1000], [700, 1100], [1300, 1000]] as Pt[]) click(r.tool, p);
    r.tool.commit();
    const w = r.doc.folder.doc.water[0];
    expect(w).toMatchObject({ kind: 'river', height: 12 });
    expect(w?.points).toHaveLength(6);
    expect(riverPolygon([[0, 0]], 10)).toBeNull();
  });

  it('water-flood: a click on low ground floods it to the set height', () => {
    const r = setup('water-flood', { waterHeight: 20 });
    r.doc.apply({ op: 'height.brush', args: { mode: 'lower', size: 120, strength: 30, points: [[300, 300], [300, 300], [300, 300]] } });
    click(r.tool, [300, 300]);
    expect(r.doc.folder.doc.water).toHaveLength(1);
    click(r.tool, [1700, 1700]);
    expect(r.errors.at(-1)).toMatch(/nothing to flood|not below/);
  });

  it('start-add: a click adds a start', () => {
    const r = setup('start-add');
    click(r.tool, [300, 1700]);
    expect(r.doc.folder.doc.players).toHaveLength(3);
  });

  it('start-move: dragging a start moves it', () => {
    const r = setup('start-move');
    drag(r.tool, [[590, 490], [610, 500], [640, 520]]);
    expect(r.doc.folder.doc.players[0]?.start).toEqual([640, 520]);
  });

  it('start-remove: a click on a start removes it', () => {
    const r = setup('start-remove');
    click(r.tool, [1410, 1510]);
    expect(r.doc.folder.doc.players).toHaveLength(1);
  });

  it('start-team: a click on a start sets its team', () => {
    const r = setup('start-team', { team: 2 });
    click(r.tool, [590, 490]);
    expect(r.doc.folder.doc.players[0]?.team).toBe(2);
  });

  it('ai-waypoint-add: a click near a derived path adds a waypoint into it, nearest segment first', () => {
    const base: Pt[] = [[1000, 1000], [900, 830], [750, 690]];
    const r = setup('ai-waypoint-add', { aiLabel: 'center', aiTarget: 1 }, [{ label: 'center', target: 1, points: base }]);
    click(r.tool, [840, 750]);
    expect(r.doc.folder.doc.ai.paths).toEqual([{ label: 'center', target: 1, points: [[1000, 1000], [900, 830], [840, 750], [750, 690]], locked: true }]);
  });

  it('ai-waypoint-add: with no such path it says so', () => {
    const r = setup('ai-waypoint-add', { aiLabel: 'center', aiTarget: 1 });
    click(r.tool, [840, 750]);
    expect(r.errors[0]).toMatch(/no path center for start 1/);
  });

  it('ai-waypoint-move and ai-waypoint-remove edit a hand-made path', () => {
    const r = setup('ai-waypoint-move');
    r.doc.apply({ op: 'ai.path.set', args: { label: 'center', target: 1, points: [[1000, 1000], [900, 830], [750, 690]] } });
    drag(r.tool, [[900, 830], [920, 800]]);
    expect(r.doc.folder.doc.ai.paths[0]?.points[1]).toEqual([920, 800]);
    const rm = createTool('ai-waypoint-remove', r.doc);
    click(rm, [920, 800]);
    expect(r.doc.folder.doc.ai.paths[0]?.points).toEqual([[1000, 1000], [750, 690]]);
  });

  it('ai-area: clicks and Enter lock a named area', () => {
    const r = setup('ai-area', { areaName: 'CombatZone' });
    for (const p of [[900, 900], [1100, 900], [1100, 1100]] as Pt[]) click(r.tool, p);
    r.tool.commit();
    expect(r.doc.folder.doc.ai.areas).toEqual([{ name: 'CombatZone', points: [[900, 900], [1100, 900], [1100, 1100]], locked: true }]);
  });

  it('ai-lane: clicks and Enter set the lane of the chosen role and start', () => {
    const r = setup('ai-lane', { aiLabel: 'flank', aiTarget: 2 });
    for (const p of [[1000, 1000], [1200, 900], [1300, 1300]] as Pt[]) click(r.tool, p);
    r.tool.commit();
    expect(r.doc.folder.doc.ai.lanes.find((l) => l.role === 'flank' && l.target === 2)?.points).toEqual([[1000, 1000], [1200, 900], [1300, 1300]]);
  });

  it('select: a click reports what is under the pointer, and nothing on bare ground', () => {
    const doc = openDoc();
    const picks: (unknown)[] = [];
    const t = createTool('select', doc, defaultToolOptions(), { onPick: (r, add) => picks.push([r, add]) });
    t.down([585, 710], { shift: false });
    t.down([1900, 100], { shift: true });
    expect(picks).toEqual([[{ kind: 'object', uid: 'o0001' }, false], [null, true]]);
  });

  it('a refused command is reported, not thrown, and changes nothing', () => {
    const r = setup('object-place', { template: '' });
    const before = folderBytes(r.doc.folder);
    click(r.tool, [100, 100]);
    expect(r.errors[0]).toMatch(/needs a template/);
    expect(folderBytes(r.doc.folder)).toBe(before);
  });
});

describe('the tool list', () => {
  it('is the plan\'s list, and every tool in it was driven by a gesture above', () => {
    expect(TOOL_GROUPS['Height']).toEqual(['raise', 'lower', 'smooth', 'flatten', 'plateau', 'noise', 'ramp', 'eyedropper']);
    expect(ALL_TOOLS.length).toBe(Object.values(TOOL_GROUPS).flat().length);
    expect(ALL_TOOLS.length).toBeGreaterThan(30);
    expect(ALL_TOOLS.filter((id) => !driven.has(id))).toEqual([]);
    expect(() => create('nope' as ToolId, openDoc())).toThrow(/unknown tool/);
    for (const id of ALL_TOOLS) expect(create(id, openDoc()).hint.length).toBeGreaterThan(5);
  });
});
