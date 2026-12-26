// Every editor command (docs/plans/maps-2050.md 5.2): applied to First Light it does what it says, undo gives back the exact bytes, redo gives back the exact result.
// Each case names what only that command does, so deleting the command (or breaking it) fails its own named test.
import { describe, expect, it } from 'vitest';
import { ALL_OPS, EditError, MapDoc } from '../../src/editor';
import type { EditCommand } from '../../src/editor';
import { HEIGHT_UNIT } from '../../src';
import { folderBytes, hill, openDoc } from './helpers';

interface Case { name: string; cmds: EditCommand[]; check(d: MapDoc, before: MapDoc): void }

const h = (d: MapDoc, x: number, y: number): number => d.heightAt(x, y);
const O1 = { uid: 'o0001' };

const CASES: Case[] = [
  { name: 'height.brush raise lifts the ground under the stroke and leaves the far ground alone', cmds: [hill()], check: (d, b) => {
    expect(h(d, 1020, 1000)).toBeGreaterThan(h(b, 1020, 1000) + 5);
    expect(h(d, 400, 1800)).toBe(h(b, 400, 1800));
  } },
  { name: 'height.brush lower sinks the ground', cmds: [{ op: 'height.brush', args: { mode: 'lower', size: 100, strength: 10, points: [[1000, 1000]] } }], check: (d, b) => expect(h(d, 1000, 1000)).toBeLessThan(h(b, 1000, 1000) - 5) },
  { name: 'height.brush flatten pulls the ground to the target height', cmds: [{ op: 'height.brush', args: { mode: 'flatten', size: 100, strength: 1, falloff: 'linear', target: 50, points: [[1000, 1000]] } }], check: (d) => expect(Math.abs(h(d, 1000, 1000) - 50)).toBeLessThan(0.7) },
  { name: 'height.brush smooth lowers the largest local step', cmds: [hill(1000, 1000, 80), { op: 'height.brush', args: { mode: 'smooth', size: 150, strength: 1, points: [[1000, 1000], [1000, 1000], [1000, 1000]] } }], check: (d) => {
    const g = d.folder.doc.grid;
    let step = 0;
    for (let i = 95; i < 115; i++) step = Math.max(step, Math.abs((d.folder.height[130 * g.samplesX + i + 1] as number) - (d.folder.height[130 * g.samplesX + i] as number)) * HEIGHT_UNIT);
    expect(step).toBeLessThan(4);
  } },
  { name: 'height.brush plateau snaps the ground to the level', cmds: [{ op: 'height.brush', args: { mode: 'plateau', size: 200, strength: 1, level: 25, falloff: 'linear', points: [[1000, 1000]] } }], check: (d) => {
    const v = h(d, 1000, 1000);
    expect(Math.abs(v / 25 - Math.round(v / 25))).toBeLessThan(0.05);
  } },
  { name: 'height.brush noise roughens the ground', cmds: [{ op: 'height.brush', args: { mode: 'noise', size: 120, strength: 6, seed: 7, points: [[1000, 1000]] } }], check: (d, b) => expect(folderBytes(d.folder)).not.toBe(folderBytes(b.folder)) },
  { name: 'height.ramp slopes between the two end heights', cmds: [{ op: 'height.brush', args: { mode: 'raise', size: 60, strength: 40, points: [[1100, 900]] } }, { op: 'height.ramp', args: { from: [900, 900], to: [1100, 900], width: 60 } }], check: (d) => {
    expect(h(d, 1000, 900)).toBeGreaterThan(h(d, 900, 900) + 3);
    expect(h(d, 1000, 900)).toBeLessThan(h(d, 1100, 900) - 3);
  } },
  { name: 'paint.brush paints the texture in the brush', cmds: [{ op: 'paint.brush', args: { texture: 3, size: 50, points: [[1000, 1000]] } }], check: (d, b) => {
    expect(d.paintAt(1000, 1000)).toBe(3);
    expect(d.paintAt(100, 100)).toBe(b.paintAt(100, 100));
  } },
  { name: 'paint.fill floods the connected area of the clicked texture and stops at its edge', cmds: [{ op: 'paint.brush', args: { texture: 3, size: 50, points: [[1000, 1000]] } }, { op: 'paint.fill', args: { at: [1000, 1000], texture: 1 } }], check: (d, b) => {
    expect(d.paintAt(1000, 1000)).toBe(1);
    expect(d.paintAt(1040, 1000)).toBe(1);
    expect(d.paintAt(100, 100)).toBe(b.paintAt(100, 100));
  } },
  { name: 'paint.replace swaps one texture for another map-wide', cmds: [{ op: 'paint.replace', args: { from: 0, to: 1 } }], check: (d) => expect(d.folder.paint.includes(0)).toBe(false) },
  { name: 'paint.auto repaints steep ground as rock', cmds: [hill(1000, 1000, 100), { op: 'paint.replace', args: { from: 3, to: 0 } }, { op: 'paint.auto', args: { ground: [0, 1], rock: 3, slope: 2, seed: 3 } }], check: (d) => expect(d.folder.paint.includes(3)).toBe(true) },
  { name: 'texture.add appends a texture', cmds: [{ op: 'texture.add', args: { type: 'generic.terrain.Sand', tilesAcross: 2 } }], check: (d, b) => expect(d.folder.doc.textures.length).toBe(b.folder.doc.textures.length + 1) },
  { name: 'texture.reorder moves a texture and keeps the painted look', cmds: [{ op: 'texture.reorder', args: { order: [1, 0, 2, 3] } }], check: (d, b) => {
    expect(d.folder.doc.textures[0]?.type).toBe(b.folder.doc.textures[1]?.type);
    expect(d.paintAt(1000, 1000)).toBe([1, 0, 2, 3].indexOf(b.paintAt(1000, 1000)));
  } },
  { name: 'texture.remove drops an unused texture and renumbers the rest', cmds: [{ op: 'texture.add', args: { type: 'generic.terrain.Sand', tilesAcross: 2 } }, { op: 'texture.remove', args: { index: 4 } }, { op: 'meta.set', args: { title: 'x' } }], check: (d, b) => expect(d.folder.doc.textures).toEqual(b.folder.doc.textures) },
  { name: 'pass.brush forces cells impassable', cmds: [{ op: 'pass.brush', args: { value: 1, size: 40, points: [[1000, 1000]] } }], check: (d) => expect(d.folder.passability.includes(1)).toBe(true) },
  { name: 'object.place adds an object with a fresh uid', cmds: [{ op: 'object.place', args: { template: 'fx.SupplyDock', pos: [1000, 1000] } }], check: (d) => {
    expect(d.folder.doc.objects.at(-1)).toMatchObject({ uid: 'o0011', template: 'fx.SupplyDock', pos: [1000, 1000], owner: 'neutral' });
  } },
  { name: 'object.remove deletes an object', cmds: [{ op: 'object.remove', args: O1 }], check: (d) => expect(d.folder.doc.objects.some((o) => o.uid === 'o0001')).toBe(false) },
  { name: 'object.move keeps the uid and changes only the position', cmds: [{ op: 'object.move', args: { uid: 'o0001', pos: [650, 700] } }], check: (d) => expect(d.folder.doc.objects[0]).toMatchObject({ uid: 'o0001', pos: [650, 700] }) },
  { name: 'object.rotate sets the angle', cmds: [{ op: 'object.rotate', args: { uid: 'o0001', angle: 1.5 } }], check: (d) => expect(d.folder.doc.objects[0]?.angle).toBe(1.5) },
  { name: 'object.set changes the owner and name', cmds: [{ op: 'object.set', args: { uid: 'o0001', owner: 'civilian', name: 'Depot' } }], check: (d) => expect(d.folder.doc.objects[0]).toMatchObject({ owner: 'civilian', name: 'Depot' }) },
  { name: 'object.duplicate copies an object offset from the original', cmds: [{ op: 'object.duplicate', args: { uid: 'o0001', offset: [30, 0] } }], check: (d) => expect(d.folder.doc.objects.at(-1)).toMatchObject({ template: 'fx.SupplyDock', pos: [615, 710] }) },
  { name: 'object.scatter places spaced objects inside the disc', cmds: [{ op: 'object.scatter', args: { center: [300, 1700], radius: 150, templates: ['fx.SupplyDock'], minDistance: 40, count: 6, seed: 5 } }], check: (d, b) => {
    const added = d.folder.doc.objects.slice(b.folder.doc.objects.length);
    expect(added.length).toBeGreaterThan(2);
    for (const o of added) expect(Math.hypot(o.pos[0] - 300, o.pos[1] - 1700)).toBeLessThanOrEqual(150);
    for (const [i, a] of added.entries()) for (const c of added.slice(i + 1)) expect(Math.hypot(a.pos[0] - c.pos[0], a.pos[1] - c.pos[1])).toBeGreaterThanOrEqual(40);
  } },
  { name: 'object.erase removes the objects in the brush only', cmds: [{ op: 'object.erase', args: { center: [585, 710], radius: 30 } }], check: (d, b) => {
    expect(d.folder.doc.objects.length).toBe(b.folder.doc.objects.length - 1);
    expect(d.folder.doc.objects.some((o) => o.uid === 'o0001')).toBe(false);
  } },
  { name: 'road.add and road.set', cmds: [{ op: 'road.add', args: { type: 'dirt', points: [[100, 100], [500, 500]] } }, { op: 'road.set', args: { uid: 'r01', points: [[100, 100], [500, 500], [900, 500]] } }], check: (d) => expect(d.folder.doc.roads).toEqual([{ uid: 'r01', type: 'dirt', points: [[100, 100], [500, 500], [900, 500]], tight: false }]) },
  { name: 'road.remove deletes a road', cmds: [{ op: 'road.add', args: { type: 'dirt', points: [[100, 100], [500, 500]] } }, { op: 'road.remove', args: { uid: 'r01' } }, { op: 'meta.set', args: { title: 'x' } }], check: (d) => expect(d.folder.doc.roads).toEqual([]) },
  { name: 'bridge.add adds a bridge', cmds: [{ op: 'bridge.add', args: { template: 'span', from: [100, 100], to: [200, 100] } }], check: (d) => expect(d.folder.doc.bridges).toEqual([{ uid: 'b01', template: 'span', from: [100, 100], to: [200, 100], name: null }]) },
  { name: 'bridge.remove deletes a bridge', cmds: [{ op: 'bridge.add', args: { template: 'span', from: [100, 100], to: [200, 100] } }, { op: 'bridge.remove', args: { uid: 'b01' } }, { op: 'meta.set', args: { title: 'x' } }], check: (d) => expect(d.folder.doc.bridges).toEqual([]) },
  { name: 'water.add and water.set', cmds: [{ op: 'water.add', args: { kind: 'standing', height: 30, points: [[100, 100], [300, 100], [300, 300], [100, 300]] } }, { op: 'water.set', args: { uid: 'w01', height: 35 } }], check: (d) => expect(d.folder.doc.water[0]).toMatchObject({ uid: 'w01', height: 35, kind: 'standing' }) },
  { name: 'water.remove deletes water', cmds: [{ op: 'water.add', args: { kind: 'standing', height: 30, points: [[100, 100], [300, 100], [300, 300]] } }, { op: 'water.remove', args: { uid: 'w01' } }, { op: 'meta.set', args: { title: 'x' } }], check: (d) => expect(d.folder.doc.water).toEqual([]) },
  { name: 'water.flood fills the low ground connected to the click as a simple polygon', cmds: [{ op: 'height.brush', args: { mode: 'lower', size: 120, strength: 30, falloff: 'smooth', points: [[300, 300], [300, 300], [300, 300]] } }, { op: 'water.flood', args: { at: [300, 300], height: 20 } }], check: (d) => {
    const w = d.folder.doc.water[0];
    expect(w?.points.length).toBeGreaterThanOrEqual(4);
    expect(w?.height).toBe(20);
    expect(w?.points.some((p) => Math.hypot(p[0] - 300, p[1] - 300) < 140)).toBe(true);
  } },
  { name: 'player.add adds a start with lanes for it', cmds: [{ op: 'player.add', args: { start: [300, 1700] } }], check: (d) => {
    expect(d.folder.doc.players.length).toBe(3);
    expect(d.folder.doc.ai.lanes.filter((l) => l.target === 3).map((l) => l.role).sort()).toEqual(['backdoor', 'center', 'flank']);
  } },
  { name: 'player.remove drops a start, its lanes and renumbers the rest', cmds: [{ op: 'object.set', args: { uid: 'o0005', owner: 'player2' } }, { op: 'player.remove', args: { index: 1 } }], check: (d) => {
    expect(d.folder.doc.players.length).toBe(1);
    expect(d.folder.doc.ai.lanes.every((l) => l.target === 1)).toBe(true);
    expect(d.folder.doc.objects.find((o) => o.uid === 'o0005')?.owner).toBe('player1');
  } },
  { name: 'player.move moves the start', cmds: [{ op: 'player.move', args: { index: 1, pos: [600, 500] } }], check: (d) => expect(d.folder.doc.players[0]?.start).toEqual([600, 500]) },
  { name: 'player.team sets the team', cmds: [{ op: 'player.team', args: { index: 2, team: 1 } }], check: (d) => expect(d.folder.doc.players[1]?.team).toBe(1) },
  { name: 'ai.lane.set replaces a lane', cmds: [{ op: 'ai.lane.set', args: { role: 'center', target: 1, points: [[1000, 1000], [800, 800]] } }], check: (d) => expect(d.folder.doc.ai.lanes.find((l) => l.role === 'center' && l.target === 1)?.points).toEqual([[1000, 1000], [800, 800]]) },
  { name: 'ai.path.set locks a hand-made path', cmds: [{ op: 'ai.path.set', args: { label: 'center', target: 1, points: [[1000, 1000], [800, 800]] } }], check: (d) => expect(d.folder.doc.ai.paths).toEqual([{ label: 'center', target: 1, points: [[1000, 1000], [800, 800]], locked: true }]) },
  { name: 'ai.path.unlock returns a path to the derived ones', cmds: [{ op: 'ai.path.set', args: { label: 'center', target: 1, points: [[1000, 1000], [800, 800]] } }, { op: 'ai.path.unlock', args: { label: 'center', target: 1 } }, { op: 'meta.set', args: { title: 'x' } }], check: (d) => expect(d.folder.doc.ai.paths).toEqual([]) },
  { name: 'ai.waypoint.add inserts a point into a path taken from the derived points', cmds: [{ op: 'ai.waypoint.add', args: { label: 'center', target: 1, index: 1, point: [900, 900], base: [[1000, 1000], [750, 700]] } }], check: (d) => expect(d.folder.doc.ai.paths[0]).toEqual({ label: 'center', target: 1, points: [[1000, 1000], [900, 900], [750, 700]], locked: true }) },
  { name: 'ai.waypoint.move and ai.waypoint.remove edit a hand-made path', cmds: [{ op: 'ai.path.set', args: { label: 'flank', target: 2, points: [[1000, 1000], [900, 900], [800, 800]] } }, { op: 'ai.waypoint.move', args: { label: 'flank', target: 2, index: 1, point: [950, 900] } }, { op: 'ai.waypoint.remove', args: { label: 'flank', target: 2, index: 2 } }], check: (d) => expect(d.folder.doc.ai.paths[0]?.points).toEqual([[1000, 1000], [950, 900]]) },
  { name: 'ai.area.set locks an area', cmds: [{ op: 'ai.area.set', args: { name: 'CombatZone', points: [[900, 900], [1100, 900], [1100, 1100]] } }], check: (d) => expect(d.folder.doc.ai.areas).toEqual([{ name: 'CombatZone', points: [[900, 900], [1100, 900], [1100, 1100]], locked: true }]) },
  { name: 'ai.area.unlock returns an area to the derived ones', cmds: [{ op: 'ai.area.set', args: { name: 'CombatZone', points: [[900, 900], [1100, 900], [1100, 1100]] } }, { op: 'ai.area.unlock', args: { name: 'CombatZone' } }, { op: 'meta.set', args: { title: 'x' } }], check: (d) => expect(d.folder.doc.ai.areas).toEqual([]) },
  { name: 'ai.regenerate drops every hand-made path and area', cmds: [{ op: 'ai.path.set', args: { label: 'center', target: 1, points: [[1000, 1000], [800, 800]] } }, { op: 'ai.regenerate', args: {} }, { op: 'meta.set', args: { title: 'x' } }], check: (d) => expect(d.folder.doc.ai.paths).toEqual([]) },
  { name: 'meta.set changes the properties', cmds: [{ op: 'meta.set', args: { title: 'My Map', author: 'solar.io', timeOfDay: 'night' } }], check: (d) => expect(d.folder.doc.meta).toMatchObject({ title: 'My Map', author: 'solar.io', timeOfDay: 'night' }) },
  { name: 'map.resize crops from an anchor and keeps the ground under the entities', cmds: [{ op: 'map.resize', args: { cellsX: 160, cellsY: 160, anchor: 'sw' } }], check: (d, b) => {
    expect(d.folder.doc.grid.samplesX).toBe(160 + 1 + 60);
    expect(d.folder.doc.meta.sizeClass).toBe('custom');
    expect(d.heightAt(300, 300)).toBe(b.heightAt(300, 300));
    expect(d.folder.doc.objects.every((o) => o.pos[0] <= 1600 + 300 && o.pos[1] <= 1600 + 300)).toBe(true);
  } },
  { name: 'map.resize grows from the centre and shifts what is on it', cmds: [{ op: 'map.resize', args: { cellsX: 280, cellsY: 280, anchor: 'c' } }], check: (d, b) => {
    expect(d.folder.doc.meta.sizeClass).toBe('M');
    expect(d.folder.doc.players[0]?.start).toEqual([(b.folder.doc.players[0]?.start[0] as number) + 400, (b.folder.doc.players[0]?.start[1] as number) + 400]);
    expect(d.heightAt(1400, 1400)).toBe(b.heightAt(1000, 1000));
  } },
  { name: 'map.symmetry rotate-180 copies one half onto the other and mirrors objects', cmds: [hill(500, 500, 100), { op: 'map.symmetry', args: { mode: 'rotate-180' } }], check: (d) => {
    expect(d.heightAt(1500, 1500)).toBe(d.heightAt(500, 500));
    expect(d.folder.doc.objects.length).toBeGreaterThan(0);
    for (const o of d.folder.doc.objects) expect(d.folder.doc.objects.some((q) => Math.abs(q.pos[0] - (2000 - o.pos[0])) < 0.01 && Math.abs(q.pos[1] - (2000 - o.pos[1])) < 0.01)).toBe(true);
  } },
  { name: 'map.symmetry mirror-x mirrors the passability and roads', cmds: [{ op: 'pass.brush', args: { value: 1, size: 30, points: [[300, 500]] } }, { op: 'road.add', args: { type: 'dirt', points: [[100, 100], [400, 300]] } }, { op: 'map.symmetry', args: { mode: 'mirror-x', parts: ['passability', 'roads'] } }], check: (d) => {
    const g = d.folder.doc.grid;
    const cx = g.samplesX - 1;
    const cell = (x: number, y: number): number => d.folder.passability[(Math.floor(y / 10) + g.border) * cx + Math.floor(x / 10) + g.border] as number;
    expect(cell(305, 505)).toBe(1);
    expect(cell(1695, 505)).toBe(1);
    expect(d.folder.doc.roads.length).toBe(2);
  } },
];

describe('the command table', () => {
  it('has a case for every op', () => {
    const covered = new Set(CASES.flatMap((c) => c.cmds.map((x) => x.op)));
    expect([...covered].sort()).toEqual([...ALL_OPS].sort());
  });

  for (const c of CASES) {
    it(`${c.name}: applies, undoes to the exact bytes, redoes to the exact result`, () => {
      const d = openDoc();
      const before = openDoc();
      const original = folderBytes(d.folder);
      let applied = 0;
      for (const cmd of c.cmds) { const depth = d.undoDepth; d.apply(cmd); if (d.undoDepth > depth) applied++; }
      expect(applied, 'a command changed nothing').toBe(c.cmds.length);
      c.check(d, before);
      const after = folderBytes(d.folder);
      expect(after).not.toBe(original);
      expect(d.dirty).toBe(true);
      for (let i = 0; i < applied; i++) expect(d.undo()).toBe(true);
      expect(folderBytes(d.folder), 'undo is not exact').toBe(original);
      expect(d.dirty).toBe(false);
      for (let i = 0; i < applied; i++) expect(d.redo()).toBe(true);
      expect(folderBytes(d.folder), 'redo is not exact').toBe(after);
    });
  }
});

describe('refused commands leave the document as it was', () => {
  const refuse: [string, EditCommand][] = [
    ['an unknown uid', { op: 'object.remove', args: { uid: 'nope' } }],
    ['a point outside the map', { op: 'road.add', args: { type: 'dirt', points: [[0, 0], [9000, 0]] } }],
    ['a texture index past the list', { op: 'paint.brush', args: { texture: 9, size: 30, points: [[100, 100]] } }],
    ['a texture that is still painted', { op: 'texture.remove', args: { index: 0 } }],
    ['a flood where the ground is above the level', { op: 'water.flood', args: { at: [1000, 1000], height: 0 } }],
    ['a ninth start', { op: 'player.add', args: { start: [10, 10] } }],
    ['a size that is not a multiple of 8', { op: 'map.resize', args: { cellsX: 203, cellsY: 200 } }],
    ['a command that is not { op, args }', { op: 'height.brush' } as unknown as EditCommand],
    ['an unknown op', { op: 'wibble', args: {} } as unknown as EditCommand],
  ];
  for (const [name, cmd] of refuse) {
    it(name, () => {
      const d = openDoc();
      if (name === 'a ninth start') for (let i = 0; i < 6; i++) d.apply({ op: 'player.add', args: { start: [100 + i * 20, 100] } });
      const before = folderBytes(d.folder);
      const depth = d.undoDepth;
      expect(() => d.apply(cmd)).toThrow(EditError);
      expect(folderBytes(d.folder)).toBe(before);
      expect(d.undoDepth).toBe(depth);
    });
  }

  it('a uid that is already in use is refused and nothing changes', () => {
    const d = openDoc();
    d.apply({ op: 'object.place', args: { template: 'fx.SupplyDock', pos: [100, 100], uid: 'o0500' } });
    const before = folderBytes(d.folder);
    expect(() => d.apply({ op: 'object.place', args: { template: 'fx.SupplyDock', pos: [110, 100], uid: 'o0500' } })).toThrow(/already in use/);
    expect(folderBytes(d.folder)).toBe(before);
  });
});
