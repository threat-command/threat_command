// Scorch marks of a skin with a `scorch.json` (2050 audit #1: black holes that never fade, 500 of them): the style parser, the fade, the cap, and the sheet the engine-generic pack ships.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EA_SCORCH_STYLE, MAX_SCORCH_MARKS, addScorchMark, parseScorchStyle, scorchFade, scorchGone, stepScorchFades } from '../../src/map/scorchGeometry';
import type { ScorchMark } from '../../src/map/scorchGeometry';

const PACK = join(fileURLToPath(new URL('../../../../', import.meta.url)), 'content/packs/engine-generic');

const style = parseScorchStyle(JSON.parse(readFileSync(join(PACK, 'scorch.json'), 'utf8')));

describe('the scorch style document', () => {
  it('is EA\'s marks when the skin has none (the Zero Hour import): alpha blended, never fading, 500 at most', () => {
    expect(parseScorchStyle(null)).toEqual(EA_SCORCH_STYLE);
    expect(parseScorchStyle({ blend: 'multiply' })).toEqual(EA_SCORCH_STYLE); // no schema tag: not a style
    expect(EA_SCORCH_STYLE).toEqual({ blend: 'alpha', holdSeconds: 0, fadeSeconds: 0, maxMarks: 500 });
    expect(MAX_SCORCH_MARKS).toBe(500);
    for (const age of [0, 100, 1e6]) expect(scorchFade(age, EA_SCORCH_STYLE)).toBe(1);
    expect(scorchGone(1e6, EA_SCORCH_STYLE)).toBe(false);
  });

  it('the engine-generic pack darkens the ground, holds, fades within 2 minutes and keeps about 60 marks', () => {
    expect(style.blend).toBe('multiply');
    expect(style.holdSeconds).toBeGreaterThan(0);
    expect(style.holdSeconds + style.fadeSeconds).toBeGreaterThanOrEqual(60);
    expect(style.holdSeconds + style.fadeSeconds).toBeLessThanOrEqual(120);
    expect(style.maxMarks).toBeGreaterThanOrEqual(40);
    expect(style.maxMarks).toBeLessThanOrEqual(80);
  });

  it('ignores a bad field and clamps a silly one', () => {
    const s = parseScorchStyle({ schema: 'gen.scorch/0', blend: 'weird', holdSeconds: 'x', fadeSeconds: -5, maxMarks: 99999 });
    expect(s).toEqual({ blend: 'alpha', holdSeconds: 0, fadeSeconds: 0, maxMarks: 500 });
  });
});

describe('a mark fades', () => {
  const s = { blend: 'multiply' as const, holdSeconds: 40, fadeSeconds: 60, maxMarks: 60 };

  it('is at full strength through the hold time, then falls in a straight line to nothing', () => {
    expect(scorchFade(0, s)).toBe(1);
    expect(scorchFade(40, s)).toBe(1);
    expect(scorchFade(70, s)).toBeCloseTo(0.5, 9);
    expect(scorchFade(100, s)).toBe(0);
    expect(scorchFade(500, s)).toBe(0);
  });

  it('is dropped once it has faded away, not before', () => {
    expect(scorchGone(99, s)).toBe(false);
    expect(scorchGone(100, s)).toBe(true);
  });
});

describe('the layer\'s fade step', () => {
  const s = { blend: 'multiply' as const, holdSeconds: 40, fadeSeconds: 60, maxMarks: 60 };
  const old: ScorchMark = { x: 0, y: 0, radius: 8, slot: 0, born: 0 };
  const young: ScorchMark = { x: 50, y: 0, radius: 8, slot: 0, born: 60 };
  const spans = [{ mark: old, first: 0, count: 4 }, { mark: young, first: 4, count: 3 }];
  const fresh = (): Float32Array => new Float32Array(7 * 4).fill(1);

  it('writes each mark\'s strength into the alpha of all its vertices and leaves the colour alone', () => {
    const colors = fresh();
    const r = stepScorchFades(spans, colors, 70, s); // old is 70 s old (half faded), young is 10 s old (full)
    expect(r.changed).toBe(true);
    expect(r.gone).toEqual([]);
    for (let v = 0; v < 4; v++) { expect(colors[v * 4 + 3]).toBeCloseTo(0.5, 6); expect(colors[v * 4]).toBe(1); }
    for (let v = 4; v < 7; v++) expect(colors[v * 4 + 3]).toBe(1);
  });

  it('reports a mark that has faded away, and says nothing changed when the strengths already match', () => {
    const colors = fresh();
    const r = stepScorchFades(spans, colors, 110, s); // old is 110 s old: gone; young is 50 s old: a tenth faded
    expect(r.gone).toEqual([old]);
    expect(colors[4 * 4 + 3]).toBeCloseTo(1 - 10 / 60, 6);
    expect(stepScorchFades([spans[1] as (typeof spans)[number]], colors, 110, s).changed).toBe(false);
  });

  it('does nothing to a mark of a style that never fades (EA\'s)', () => {
    const colors = fresh();
    const r = stepScorchFades(spans, colors, 1e6, EA_SCORCH_STYLE);
    expect(r).toEqual({ gone: [], changed: false });
    expect(colors.every((c) => c === 1)).toBe(true);
  });
});

describe('the cap', () => {
  const at = (i: number): ScorchMark => ({ x: i * 100, y: 0, radius: 8, slot: 0 });

  it('drops the oldest marks at the style\'s cap, not at 500', () => {
    const marks: ScorchMark[] = [];
    for (let i = 0; i < 200; i++) addScorchMark(marks, at(i), style.maxMarks);
    expect(marks.length).toBe(style.maxMarks);
    expect(marks[0]?.x).toBe((200 - style.maxMarks) * 100); // the newest 60 stay
    expect(marks[marks.length - 1]?.x).toBe(199 * 100);
  });

  it('is EA\'s 500 without a style', () => {
    const marks: ScorchMark[] = [];
    for (let i = 0; i < 520; i++) addScorchMark(marks, at(i));
    expect(marks.length).toBe(500);
  });
});

describe('which hits leave a mark', () => {
  const lists = JSON.parse(readFileSync(join(PACK, 'fx/fxlists.json'), 'utf8')) as { lists: { id: string; nuggets: { type: string; radius?: number }[] }[] };
  const scorch = (id: string): number[] => (lists.lists.find((l) => l.id === id)?.nuggets ?? []).flatMap((n) => (n.type === 'terrainScorch' ? [n.radius as number] : []));

  it('lasers and small arms leave none; shells, missiles, flames and explosions do', () => {
    for (const k of ['Laser', 'Rifle', 'Machinegun', 'Sniper', 'Flak']) expect(scorch(`gen.fx.Hit.${k}`), k).toEqual([]);
    for (const k of ['Cannon', 'Rocket', 'Missile', 'Artillery', 'Flame', 'Bomb']) expect(scorch(`gen.fx.Hit.${k}`).length, k).toBeGreaterThan(0);
    expect(scorch('gen.fx.Hit.Cannon')[0]).toBeLessThanOrEqual(5);
  });
});
