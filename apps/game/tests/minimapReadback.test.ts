// The minimap reads its baked terrain canvas back (blank check, QA sum), so that canvas's 2D context must be created with willReadFrequently (Windows pass D8: Chrome's
// "Canvas2D: Multiple readback operations" console warning). Only the FIRST getContext call's attributes count, so every call on the terrain canvas must pass it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Minimap } from '../src/ui/minimap';

class FakeCanvas {
  width = 150; height = 150;
  calls: unknown[] = [];
  getContext(_kind: string, attrs?: unknown): unknown {
    this.calls.push(attrs);
    return { putImageData() {}, getImageData: () => ({ data: new Uint8ClampedArray(4 * 16) }), clearRect() {} };
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

const made: FakeCanvas[] = [];
const g = globalThis as unknown as Record<string, unknown>;
let savedDoc: unknown, savedImageData: unknown;
beforeEach(() => {
  made.length = 0;
  savedDoc = g['document']; savedImageData = g['ImageData'];
  g['document'] = { createElement: () => { const c = new FakeCanvas(); made.push(c); return c; } };
  g['ImageData'] = class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
});
afterEach(() => { g['document'] = savedDoc; g['ImageData'] = savedImageData; });

describe('minimap terrain canvas readback', () => {
  it('asks for willReadFrequently on the terrain canvas, on its first context and every later one', () => {
    const mm = new Minimap(new FakeCanvas() as never, {} as never);
    mm.setMap({ width: 4, height: 4, data: Uint8ClampedArray.from({ length: 64 }, (_, i) => 1 + i) } as never, { x0: 0, y0: 0, x1: 100, y1: 100 } as never);
    mm.terrainSum();
    mm.repaintAfterLoss();
    const terrain = made[0] as FakeCanvas;
    expect(terrain.calls.length).toBeGreaterThan(2);
    for (const a of terrain.calls) expect(a).toEqual({ willReadFrequently: true });
  });
});
