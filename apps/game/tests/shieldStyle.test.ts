// The base shield's energy dome (render/shieldStyle.ts): how much ground shows through it, and the owner colours it reads, in the same order as the rim uniforms.
import { describe, expect, it } from 'vitest';
import { shieldUniforms, type ShieldMark } from '@threat-command/client/render/shieldLook';
import { POST_SHADER } from '../src/render/shroudLayer';
import { DOME_OPACITY, DOME_SEE_THROUGH, hexToRgb, shieldTints } from '../src/render/shieldStyle';

describe('dome see-through', () => {
  it('is the most see-through of the three steps offered to solar.io (0.3, 0.6, 0.9), his pick on 2026-12-12, under a surface that leaves a fifth of the plain picture (report threat_command-23)', () => {
    expect(DOME_SEE_THROUGH).toBe(0.9);
    expect(DOME_OPACITY).toBe(0.8);
  });
});

describe('shroud shader source', () => {
  // Babylon's GLSL preprocessor splits a line at its semicolons, so the tail of a trailing comment with one is compiled as code and the whole pass goes black
  it('has no semicolon inside a comment that follows code on its line', () => {
    const bad = POST_SHADER.split('\n').filter((line) => /^\s*[^\s/].*\/\/.*;/.test(line));
    expect(bad).toEqual([]);
  });
});

describe('shield tints', () => {
  it('turns hex colours into 0..1 channels, and anything unreadable into grey', () => {
    expect(hexToRgb('#ff8000')).toEqual([1, 128 / 255, 0]);
    expect(hexToRgb('#0f0')).toEqual([0, 1, 0]);
    expect(hexToRgb(null)).toEqual([0.6, 0.6, 0.6]);
    expect(hexToRgb('red')).toEqual([0.6, 0.6, 0.6]);
  });

  it('lists each shield\'s owner colour at the same index as its rim uniform (enemies first)', () => {
    const marks: ShieldMark[] = [
      { cx: 1, cy: 1, r: 10, owner: 1, kind: 'friend' },
      { cx: 60, cy: 36, r: 10, owner: 2, kind: 'enemy' },
      { cx: 30, cy: 5, r: 10, owner: 3, kind: 'cleared' },
    ];
    const colors: Record<number, string> = { 1: '#0000ff', 2: '#ff0000', 3: '#00ff00' };
    const rims = shieldUniforms(marks, 40, 4);
    const tints = shieldTints(marks, (o) => colors[o], 4);
    expect(rims.count).toBe(3);
    // index 0 is the enemy at cell (60, 36), owner 2, red
    expect(rims.data[0]).toBe(60.5 * 40);
    expect(Array.from(tints.slice(0, 4))).toEqual([1, 0, 0, 1]);
    // index 1 the cleared one (owner 3, green), index 2 the friend (owner 1, blue)
    expect(rims.data[4]).toBe(30.5 * 40);
    expect(Array.from(tints.slice(4, 8))).toEqual([0, 1, 0, 1]);
    expect(Array.from(tints.slice(8, 12))).toEqual([0, 0, 1, 1]);
    expect(Array.from(tints.slice(12, 16))).toEqual([0, 0, 0, 0]);
  });
});
