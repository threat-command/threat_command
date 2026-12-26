// The minimap's baked terrain and fog canvases are drawn once and kept; Chrome blanks a canvas it holds in GPU memory when the GPU process is reset, so after a WebGL context loss the radar
// showed its dark backdrop and nothing else ("the minimap was black", 20261025-154545 / 154825). `repaintAfterLoss` paints them again from the CPU copy. No DOM here: a fake canvas
// whose pixels a `clearRect` zeroes, the way the browser's reset does.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Minimap } from '../src/ui/minimap';

class FakeCtx {
  constructor(private readonly c: FakeCanvas) {}
  putImageData(d: { data: Uint8ClampedArray }): void { this.c.pixels = Uint8ClampedArray.from(d.data); this.c.puts++; }
  getImageData(): { data: Uint8ClampedArray } { return { data: this.c.pixels }; }
  clearRect(): void { this.c.pixels = new Uint8ClampedArray(this.c.pixels.length); }
  fillRect(): void {}
  drawImage(): void {}
  strokeRect(): void {}
  beginPath(): void {}
  arc(): void {}
  stroke(): void {}
  moveTo(): void {}
  lineTo(): void {}
  closePath(): void {}
  fill(): void {}
  set fillStyle(_v: string) {}
  set strokeStyle(_v: string) {}
  set lineWidth(_v: number) {}
  set globalAlpha(_v: number) {}
  set imageSmoothingEnabled(_v: boolean) {}
}
class FakeCanvas {
  width = 150; height = 150; pixels = new Uint8ClampedArray(0); puts = 0;
  private readonly ctx = new FakeCtx(this);
  getContext(): FakeCtx { return this.ctx; }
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

const image = { width: 4, height: 4, data: Uint8ClampedArray.from({ length: 64 }, (_, i) => 1 + (i % 200)) };
const sum = (a: Uint8ClampedArray): number => a.reduce((n, v) => n + v, 0);
const frame = { radarOn: true, marks: [], camera: [], pings: [], tick: 1, colorOf: () => '#fff', shroud: { cellsX: 2, cellsY: 2, cells: new Uint8Array([2, 1, 0, 0]) } as never };

describe('minimap after a context loss', () => {
  it('paints the baked terrain again from the kept image when the canvas came back blank', () => {
    const m = new Minimap(new FakeCanvas() as unknown as HTMLCanvasElement, { onLook() {}, onOrder() {} });
    m.setMap(image, { width: 100, height: 100 });
    const painted = m.terrainSum();
    expect(painted).toBe(sum(image.data));
    m.blankKeptCanvases();
    expect(m.terrainSum()).toBe(0);
    m.repaintAfterLoss();
    expect(m.terrainSum()).toBe(painted);
  });

  it('notices a terrain canvas blanked after the recovery\'s own repaint, and paints it again while it draws', () => {
    const m = new Minimap(new FakeCanvas() as unknown as HTMLCanvasElement, { onLook() {}, onOrder() {} });
    m.setMap(image, { width: 100, height: 100 });
    const painted = m.terrainSum();
    for (let i = 0; i < 29; i++) m.draw(frame, 5);
    m.blankKeptCanvases();
    expect(m.terrainSum()).toBe(0);
    m.draw(frame, 5); // the 30th draw looks
    expect(m.terrainSum()).toBe(painted);
  });

  it('rebuilds the fog picture on the next draw, though the shroud did not change', () => {
    const m = new Minimap(new FakeCanvas() as unknown as HTMLCanvasElement, { onLook() {}, onOrder() {} });
    m.setMap(image, { width: 100, height: 100 });
    m.draw(frame, 5);
    const fog = made[made.length - 1] as FakeCanvas;
    expect(fog.puts).toBe(1);
    m.draw(frame, 5);
    expect(fog.puts).toBe(1); // same revision: kept
    m.blankKeptCanvases();
    m.repaintAfterLoss();
    m.draw(frame, 5);
    expect(fog.puts).toBe(2);
    expect(sum(fog.pixels)).toBeGreaterThan(0);
  });
});
