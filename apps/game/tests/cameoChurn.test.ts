// The Zero Hour .wnd bar and the HTML bar ask `CameoImages.canvas` for the same pictures on every refresh. A new canvas each time ran Brave out of IOSurfaces in the 2050 bar
// (report 20261106-205800); a canvas that has left the page is handed out again instead (docs/client/context-loss.md, "Icon churn").
import { beforeEach, describe, expect, it } from 'vitest';
import { CameoImages } from '../src/ui/cameoImages';

interface FakeCanvas { width: number; height: number; className: string; isConnected: boolean; dataset: Record<string, string>; getContext(): null; addEventListener(): void; removeAttribute(n: string): void; styled: boolean }
const made: FakeCanvas[] = [];
beforeEach(() => {
  made.length = 0;
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (): FakeCanvas => {
      const c: FakeCanvas = { width: 0, height: 0, className: '', isConnected: false, dataset: {}, getContext: () => null, addEventListener: () => undefined, removeAttribute() { this.styled = false; }, styled: false };
      made.push(c);
      return c;
    },
  };
});

const ref = (atlas: string, x = 0) => ({ atlas, rect: [x, 0, 64, 48] as [number, number, number, number], rotated: false });
const fake = (c: HTMLCanvasElement): FakeCanvas => c as unknown as FakeCanvas;

describe('CameoImages.canvas', () => {
  it('stops creating canvases when a bar rebuilds the same twelve cameos 300 times', () => {
    const images = new CameoImages({});
    let page: HTMLCanvasElement[] = [];
    for (let i = 0; i < 300; i++) {
      const next = Array.from({ length: 12 }, (_, k) => images.canvas(ref('SAUserInterface512_001', k * 64)));
      for (const c of page) fake(c).isConnected = false;
      for (const c of next) fake(c).isConnected = true;
      page = next;
    }
    expect(made.length).toBeLessThanOrEqual(36); // old code: 3600
    expect(images.cameoMade).toBe(made.length);
  });

  it('never gives one canvas to two tiles of a pass or one still in the page, and hands a reused one out as made', () => {
    const images = new CameoImages({});
    const a = images.canvas(ref('p'));
    expect(images.canvas(ref('p'))).not.toBe(a);
    fake(a).isConnected = true;
    expect(images.canvas(ref('p'))).not.toBe(a);
    fake(a).className = 'cameo-img wnd-img at';
    fake(a).styled = true;
    fake(a).isConnected = false;
    const again = images.canvas(ref('p'));
    expect(again).toBe(a);
    expect(fake(again).className).toBe('cameo-img');
    expect(fake(again).styled).toBe(false);
  });
});
