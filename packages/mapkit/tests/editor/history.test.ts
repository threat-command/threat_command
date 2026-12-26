// Undo and redo (docs/plans/maps-2050.md 5.5 criterion 1): for every kind of command, in any order, undo gives back the exact bytes and the exact `logicHash`.
import { describe, expect, it } from 'vitest';
import { autosavePayload, decodeFolder, compile, sourceHashOf } from '../../src';
import { MapDoc } from '../../src/editor';
import type { DocChange, EditCommand } from '../../src/editor';
import { palette } from '../helpers';
import { folderBytes, hill, openDoc } from './helpers';

/** A deterministic stream for the random walk (not the engine's: a test needs only variety). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function randomCommand(r: () => number, d: MapDoc): EditCommand {
  const at = (): [number, number] => [Math.round(100 + r() * 1800), Math.round(100 + r() * 1800)];
  const pts = (): [number, number][] => { const a = at(); return [a, [a[0] + 20, a[1]], [a[0] + 40, a[1] + 15]]; };
  const objs = d.folder.doc.objects;
  switch (Math.floor(r() * 16)) {
    case 0: return { op: 'height.brush', args: { mode: 'raise', size: 40 + r() * 80, strength: 6, points: pts() } };
    case 1: return { op: 'height.brush', args: { mode: 'lower', size: 40 + r() * 80, strength: 6, points: pts() } };
    case 2: return { op: 'height.brush', args: { mode: 'smooth', size: 60, strength: 0.8, points: pts() } };
    case 3: return { op: 'height.brush', args: { mode: 'noise', size: 60, strength: 5, seed: Math.floor(r() * 99), points: pts() } };
    case 4: return { op: 'paint.brush', args: { texture: Math.floor(r() * 4), size: 50, points: pts() } };
    case 5: return { op: 'pass.brush', args: { value: (1 + Math.floor(r() * 2)) as 1 | 2, size: 30, points: pts() } };
    case 6: return { op: 'object.place', args: { template: 'fx.SupplyDock', pos: at() } };
    case 7: return objs.length > 0 ? { op: 'object.move', args: { uid: (objs[Math.floor(r() * objs.length)] as { uid: string }).uid, pos: at() } } : { op: 'meta.set', args: { title: `t${Math.floor(r() * 1e6)}` } };
    case 8: return objs.length > 0 ? { op: 'object.remove', args: { uid: (objs[Math.floor(r() * objs.length)] as { uid: string }).uid } } : { op: 'meta.set', args: { title: `t${Math.floor(r() * 1e6)}` } };
    case 9: return { op: 'object.scatter', args: { center: at(), radius: 120, templates: ['fx.SupplyDock'], minDistance: 30, count: 5, seed: Math.floor(r() * 99) } };
    case 10: return { op: 'road.add', args: { type: 'dirt', points: [at(), at()] } };
    case 11: return { op: 'water.add', args: { kind: 'standing', height: 20, points: [[200, 200], [400, 200], [400, 400]] } };
    case 12: return { op: 'paint.replace', args: { from: Math.floor(r() * 4), to: Math.floor(r() * 4) } };
    case 13: return { op: 'player.move', args: { index: 1 + Math.floor(r() * 2), pos: at() } };
    case 14: return { op: 'ai.path.set', args: { label: 'center', target: 1 + Math.floor(r() * 2), points: [at(), at()] } };
    default: return { op: 'meta.set', args: { title: `t${Math.floor(r() * 1e6)}`, timeOfDay: r() < 0.5 ? 'morning' : 'evening' } };
  }
}

describe('undo and redo are exact', () => {
  it('after 60 random commands, undoing all of them gives the original bytes and redoing all gives the final bytes', () => {
    const d = openDoc();
    const original = folderBytes(d.folder);
    const r = lcg(12345);
    const seen: string[] = [original];
    let n = 0;
    while (n < 60) {
      const before = folderBytes(d.folder);
      try { d.apply(randomCommand(r, d)); } catch { continue; }
      if (folderBytes(d.folder) !== before) { n++; seen.push(folderBytes(d.folder)); }
    }
    expect(d.undoDepth).toBe(60);
    // every state on the way back is the state on the way forward
    for (let i = 59; i >= 0; i--) { expect(d.undo()).toBe(true); expect(folderBytes(d.folder), `undo to step ${i}`).toBe(seen[i]); }
    expect(d.undo()).toBe(false);
    for (let i = 1; i <= 60; i++) { expect(d.redo()).toBe(true); expect(folderBytes(d.folder), `redo to step ${i}`).toBe(seen[i]); }
    expect(d.redo()).toBe(false);
  });

  it('undo gives back the exact logicHash of the compiled map, and redo the edited one', async () => {
    const d = openDoc();
    const original = (await compile(d.folder, { palette })).logicHash;
    d.apply(hill(1000, 1000, 140));
    d.apply({ op: 'object.move', args: { uid: 'o0002', pos: [830, 560] } });
    d.apply({ op: 'ai.waypoint.add', args: { label: 'center', target: 1, index: 1, point: [900, 850], base: [[1000, 1000], [750, 690]] } });
    d.apply({ op: 'pass.brush', args: { value: 1, size: 25, points: [[700, 900]] } });
    const edited = (await compile(d.folder, { palette })).logicHash;
    expect(edited).not.toBe(original);
    while (d.undo()) { /* all the way back */ }
    expect((await compile(d.folder, { palette })).logicHash).toBe(original);
    while (d.redo()) { /* and forward */ }
    expect((await compile(d.folder, { palette })).logicHash).toBe(edited);
  });

  it('renaming does not move the logicHash, moving one supply site does (docs 8, acceptance 2)', async () => {
    const d = openDoc();
    const base = (await compile(d.folder, { palette })).logicHash;
    d.apply({ op: 'meta.set', args: { title: 'Renamed', author: 'solar.io' } });
    expect((await compile(d.folder, { palette })).logicHash).toBe(base);
    d.apply({ op: 'object.move', args: { uid: 'o0002', pos: [807, 533] } });
    expect((await compile(d.folder, { palette })).logicHash).not.toBe(base);
  });

  it('a mutation that drops one tile from a raster inverse is caught', () => {
    // the property test above compares every state; this shows it can fail: a patch with a tile missing leaves the stroke's trace behind
    const d = openDoc();
    const original = folderBytes(d.folder);
    d.apply(hill(1000, 1000, 200));
    const entries = (d as unknown as { entries: { patch: { tiles: unknown[] } }[] }).entries;
    entries[0]?.patch.tiles.pop();
    d.undo();
    expect(folderBytes(d.folder)).not.toBe(original);
  });
});

describe('the history', () => {
  it('a new command after an undo drops what could be redone', () => {
    const d = openDoc();
    d.apply(hill(500, 500));
    d.apply(hill(1500, 1500));
    d.undo();
    expect(d.canRedo).toBe(true);
    d.apply({ op: 'meta.set', args: { title: 'Z' } });
    expect(d.canRedo).toBe(false);
    expect(d.undoDepth).toBe(2);
  });

  it('keeps at most maxDepth commands: the oldest cannot be undone any more', () => {
    const d = new MapDoc(openDoc().folder, { maxDepth: 3 });
    for (let i = 0; i < 5; i++) d.apply({ op: 'object.place', args: { template: 'fx.SupplyDock', pos: [100 + i * 50, 100] } });
    expect(d.undoDepth).toBe(3);
    while (d.undo()) { /* */ }
    expect(d.folder.doc.objects.length).toBe(10 + 2);
  });

  it('keeps at most maxBytes of patches', () => {
    const d = new MapDoc(openDoc().folder, { maxBytes: 20_000 });
    for (let i = 0; i < 12; i++) d.apply(hill(300 + i * 100, 600, 150));
    expect(d.historyBytes).toBeLessThanOrEqual(20_000 + 40_000);
    expect(d.undoDepth).toBeLessThan(12);
    expect(d.undoDepth).toBeGreaterThanOrEqual(1);
  });

  it('dirty follows the saved state: undo back to it is clean, a new branch past it is dirty for good', () => {
    const d = openDoc();
    expect(d.dirty).toBe(false);
    d.apply(hill(500, 500));
    expect(d.dirty).toBe(true);
    d.markSaved();
    expect(d.dirty).toBe(false);
    d.apply(hill(900, 900));
    expect(d.dirty).toBe(true);
    d.undo();
    expect(d.dirty).toBe(false);
    d.undo();
    expect(d.dirty).toBe(true);
    d.apply({ op: 'meta.set', args: { title: 'Elsewhere' } });
    d.undo();
    d.redo();
    d.undo();
    expect(d.dirty, 'the saved state is on a dropped branch').toBe(true);
  });

  it('a command that changes nothing is not a history entry', () => {
    const d = openDoc();
    d.apply({ op: 'meta.set', args: { title: d.folder.doc.meta.title } });
    d.apply({ op: 'player.move', args: { index: 1, pos: d.folder.doc.players[0]?.start as [number, number] } });
    expect(d.undoDepth).toBe(0);
    expect(d.dirty).toBe(false);
  });

  it('commands() lists what is applied, oldest first, and follows undo', () => {
    const d = openDoc();
    d.apply(hill());
    d.apply({ op: 'meta.set', args: { title: 'B' } });
    expect(d.commands().map((c) => c.op)).toEqual(['height.brush', 'meta.set']);
    d.undo();
    expect(d.commands().map((c) => c.op)).toEqual(['height.brush']);
  });

  it('reset replaces the document and clears the history', () => {
    const d = openDoc();
    d.apply(hill());
    d.reset(openDoc().folder);
    expect(d.undoDepth).toBe(0);
    expect(d.dirty).toBe(false);
    expect(folderBytes(d.folder)).toBe(folderBytes(openDoc().folder));
  });
});

describe('identity', () => {
  it('Save as changes the id and lineage outside the history, and no undo brings the old id back', () => {
    const d = openDoc();
    const oldId = d.folder.doc.meta.id;
    d.apply({ op: 'meta.set', args: { title: 'Mine' } });
    d.apply({ op: 'map.resize', args: { cellsX: 160, cellsY: 160 } });
    d.setIdentity('user.mine-abcdef', { id: oldId, logicHash: 'LH' }, 'Mine 1');
    expect(d.folder.doc.meta).toMatchObject({ id: 'user.mine-abcdef', title: 'Mine 1', lineage: { from: { id: oldId, logicHash: 'LH' } } });
    d.undo();
    d.undo();
    expect(d.folder.doc.meta.id).toBe('user.mine-abcdef');
    expect(d.folder.doc.meta.lineage.from).toEqual({ id: oldId, logicHash: 'LH' });
    d.redo();
    d.redo();
    expect(d.folder.doc.meta.id).toBe('user.mine-abcdef');
    expect(d.folder.doc.meta.title).toBe('Mine');
  });

  it('a meta.set patch holds only the properties it changed', () => {
    const d = openDoc();
    d.apply({ op: 'meta.set', args: { author: 'solar.io' } });
    d.setIdentity('user.other-000001', null);
    d.undo();
    expect(d.folder.doc.meta.author).toBe('generator');
    expect(d.folder.doc.meta.id).toBe('user.other-000001');
  });
});

describe('strokes', () => {
  const header = { op: 'height.brush', args: { mode: 'raise', size: 80, strength: 8, points: [] } } as const;

  it('are one history entry however many points they have, and merge to the same bytes as one command', () => {
    const pts: [number, number][] = [[800, 800], [830, 800], [860, 805], [890, 815], [920, 830]];
    const a = openDoc();
    const s = a.beginStroke(header);
    for (const p of pts) s.add([p]);
    expect(s.commit()).not.toBeNull();
    expect(a.undoDepth).toBe(1);
    const b = openDoc();
    b.apply({ op: 'height.brush', args: { ...header.args, points: pts } });
    expect(folderBytes(a.folder)).toBe(folderBytes(b.folder));
    expect(a.commands()[0]).toEqual({ op: 'height.brush', args: { ...header.args, points: pts } });
    const original = folderBytes(openDoc().folder);
    a.undo();
    expect(folderBytes(a.folder)).toBe(original);
  });

  it('show their effect while the button is held and tell the listeners which samples changed', () => {
    const d = openDoc();
    const seen: DocChange[][] = [];
    d.onChange((c) => seen.push(c));
    const s = d.beginStroke(header);
    s.add([[1000, 1000]]);
    expect(d.heightAt(1000, 1000)).toBeGreaterThan(openDoc().heightAt(1000, 1000) + 2);
    const box = seen[0]?.[0];
    expect(box).toMatchObject({ kind: 'raster', layer: 'height' });
    if (box?.kind === 'raster') {
      expect(box.x1 - box.x0).toBeLessThan(40);
      expect(box.x0).toBeLessThanOrEqual(130);
      expect(box.x1).toBeGreaterThanOrEqual(130);
    }
    s.commit();
  });

  it('cancel puts everything back and leaves no history', () => {
    const d = openDoc();
    const original = folderBytes(d.folder);
    const s = d.beginStroke(header);
    s.add([[1000, 1000], [1030, 1000]]);
    s.cancel();
    expect(folderBytes(d.folder)).toBe(original);
    expect(d.undoDepth).toBe(0);
    expect(d.dirty).toBe(false);
  });

  it('refuse other edits and undo while one is open', () => {
    const d = openDoc();
    d.apply(hill());
    const s = d.beginStroke(header);
    expect(() => d.apply(hill())).toThrow(/stroke is in progress/);
    expect(d.canUndo).toBe(false);
    s.cancel();
    expect(d.canUndo).toBe(true);
  });

  it('a stroke that changes nothing leaves no history entry', () => {
    const d = openDoc();
    const s = d.beginStroke({ op: 'paint.brush', args: { texture: 0, size: 5, points: [] } });
    s.add([[1000, 1000]]);
    s.commit();
    s.cancel();
    // texture 0 may already be there; either way a no-op stroke must not count
    const depth = d.undoDepth;
    const s2 = d.beginStroke({ op: 'paint.brush', args: { texture: d.paintAt(1000, 1000), size: 5, points: [] } });
    s2.add([[1000, 1000]]);
    expect(s2.commit()).toBeNull();
    expect(d.undoDepth).toBe(depth);
  });
});

describe('autosave', () => {
  it('the payload decodes back to the same document, with the same sourceHash', async () => {
    const d = openDoc();
    d.apply(hill(900, 900, 150));
    d.apply({ op: 'paint.brush', args: { texture: 3, size: 40, points: [[900, 900]] } });
    d.apply({ op: 'object.place', args: { template: 'fx.SupplyDock', pos: [400, 400] } });
    const files = autosavePayload(d);
    expect(Object.keys(files).sort()).toEqual(['height.png', 'map.json', 'paint.png', 'passability.png']);
    const back = await decodeFolder(files);
    expect(folderBytes(back)).toBe(folderBytes(d.folder));
    expect(await sourceHashOf(back)).toBe(await sourceHashOf(d.folder));
  });
});
