// The 2050 bar asks `IconImages.canvas` for the same icons on every refresh. A new canvas each time made ~58 a second (22,064 in 383 s, report 20261106-205800) and ran Brave out of
// IOSurfaces; a canvas that has left the page is handed out again instead (docs/client/context-loss.md, "Icon churn").
import { beforeEach, describe, expect, it } from 'vitest';
import { IconImages } from '../../src/ui/theme2050/icons';

interface FakeCanvas { width: number; height: number; className: string; dataset: Record<string, string>; isConnected: boolean; getContext(kind: string, opts?: unknown): null; addEventListener(): void }
const made: FakeCanvas[] = [];

beforeEach(() => {
  made.length = 0;
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (): FakeCanvas => {
      const c: FakeCanvas = { width: 0, height: 0, className: '', dataset: {}, isConnected: false, getContext: () => null, addEventListener: () => undefined };
      made.push(c);
      return c;
    },
  };
});

const ref = (atlas: string, w = 250, h = 250) => ({ atlas, rect: [0, 0, w, h] as [number, number, number, number], rotated: false }) as never;
const fake = (c: HTMLCanvasElement): FakeCanvas => c as unknown as FakeCanvas;
const ids = ['icon:a', 'icon:b', 'icon:c', 'icon:d', 'icon:e', 'icon:f', 'icon:g', 'icon:h', 'icon:i', 'icon:j'];

describe('IconImages.canvas', () => {
  it('stops creating canvases when a bar rebuilds the same ten icons 300 times', () => {
    const images = new IconImages({});
    let page: HTMLCanvasElement[] = [];
    for (let refresh = 0; refresh < 300; refresh++) {
      const next = ids.map((id) => images.canvas(ref(id)));
      for (const c of page) fake(c).isConnected = false; // the bar replaced its children
      for (const c of next) fake(c).isConnected = true;
      page = next;
    }
    expect(made.length).toBeLessThanOrEqual(30); // old code: 3000
    expect(images.made).toBe(made.length);
  });

  it('never hands one canvas to two tiles of the same pass, nor one that is still in the page', () => {
    const images = new IconImages({});
    const a = images.canvas(ref('icon:a'));
    const b = images.canvas(ref('icon:a')); // asked again before the first was attached
    expect(b).not.toBe(a);
    fake(a).isConnected = true;
    expect(images.canvas(ref('icon:a'))).not.toBe(a);
  });

  it('hands a canvas out again after it was in the page and left it, and keeps sizes apart', () => {
    const images = new IconImages({});
    const a = images.canvas(ref('icon:a'));
    fake(a).isConnected = true;
    images.canvas(ref('icon:z')); // a later call to the same key sees `a` attached
    images.canvas(ref('icon:a'));
    fake(a).isConnected = false;
    expect(images.canvas(ref('icon:a'))).toBe(a);
    expect(images.canvas(ref('icon:a', 64, 64))).not.toBe(a);
  });

  it('makes crops that the caller owns, never a shared canvas', async () => {
    const images = new IconImages({});
    const a = images.canvas(ref('icon:a'));
    fake(a).isConnected = true;
    images.canvas(ref('icon:a'));
    fake(a).isConnected = false;
    const before = made.length;
    const crop = await images.crop(ref('icon:a'));
    expect(crop).toBeNull(); // an unknown icon has no picture
    expect(made.length).toBe(before + 1); // its own canvas, not the pooled one the page may hold
    expect(images.canvas(ref('icon:a'))).toBe(a); // and the pool still has `a`
  });
});
