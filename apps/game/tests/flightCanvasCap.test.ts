// The recorder's list of canvases is capped; the cap must never push the page's WebGL context out of it.
import { describe, expect, it } from 'vitest';
import { CanvasRegistry, markCanvas } from '../src/flight/canvasRegistry';

const canvas = (w = 100, h = 50, extra: Record<string, unknown> = {}) => ({ width: w, height: h, ...extra });
const gl = () => { const s = { lost: false, isContextLost: () => s.lost }; return s; };

describe('CanvasRegistry cap', () => {
  it('keeps the WebGL context when thousands of 2D canvases pass through (report 20261106-205800 said "no loss, 0 contexts")', () => {
    const reg = new CanvasRegistry(() => 1);
    const main = canvas(10, 10, { id: 'scene' });
    const g = gl();
    reg.noteContext(main, 'webgl2', g);
    for (let i = 0; i < 3000; i++) reg.noteContext(markCanvas(canvas(250, 250), 'icon'), '2d', {});
    expect(reg.created).toBe(3001);
    expect(reg.glContexts()).toHaveLength(1);
    g.lost = true;
    reg.poll();
    expect(reg.facts().filter((f) => f.lostAtMs !== null)).toHaveLength(1);
    expect(reg.roleSummary().roles.find((r) => r.role === 'main-view')).toMatchObject({ gl: 1 });
  });
});
