// A left press on the radar while a power is armed fires it at that point (Kaiya's playtest of 2.5: "clicking the minimap only moved the camera"). Without an armed power it still looks; a press
// the aim declines (an object-only power) still looks too; a right press still orders. No DOM: a fake canvas that keeps its listeners.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Minimap } from '../src/ui/minimap';

type Listener = (e: unknown) => void;
class FakeCtx {
  fillRect(): void {} drawImage(): void {} strokeRect(): void {} beginPath(): void {} arc(): void {} stroke(): void {} moveTo(): void {} lineTo(): void {} closePath(): void {} fill(): void {}
  putImageData(): void {} getImageData(): { data: Uint8ClampedArray } { return { data: new Uint8ClampedArray(0) }; } clearRect(): void {}
  set fillStyle(_v: string) {} set strokeStyle(_v: string) {} set lineWidth(_v: number) {} set globalAlpha(_v: number) {} set imageSmoothingEnabled(_v: boolean) {}
}
class FakeCanvas {
  width = 200; height = 200;
  readonly listeners = new Map<string, Listener>();
  private readonly ctx = new FakeCtx();
  getContext(): FakeCtx { return this.ctx; }
  addEventListener(type: string, fn: Listener): void { this.listeners.set(type, fn); }
  removeEventListener(): void {}
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } { return { left: 0, top: 0, width: 200, height: 200 }; }
  setPointerCapture(): void {}
}
const g = globalThis as unknown as Record<string, unknown>;
let savedDoc: unknown;
beforeEach(() => { savedDoc = g['document']; g['document'] = { createElement: () => new FakeCanvas() }; });
afterEach(() => { g['document'] = savedDoc; });

function radar(onAim: ((x: number, y: number) => boolean) | undefined) {
  const looks: [number, number][] = [];
  const orders: [number, number][] = [];
  const canvas = new FakeCanvas();
  const m = new Minimap(canvas as unknown as HTMLCanvasElement, { onLook: (x, y) => { looks.push([x, y]); }, onOrder: (x, y) => { orders.push([x, y]); }, ...(onAim === undefined ? {} : { onAim }) });
  m.setMap(null, { width: 1000, height: 1000 });
  m.radarOn = true;
  const press = (button: number): void => canvas.listeners.get('pointerdown')!({ button, clientX: 100, clientY: 100, pointerId: 1, preventDefault() {} });
  return { looks, orders, press };
}

describe('the minimap with a power armed', () => {
  it('a left press fires the armed power at the pressed point and does not move the camera', () => {
    const aimed: [number, number][] = [];
    const r = radar((x, y) => { aimed.push([x, y]); return true; });
    r.press(0);
    expect(aimed).toHaveLength(1);
    expect(aimed[0]![0]).toBeGreaterThan(300);
    expect(aimed[0]![0]).toBeLessThan(700);
    expect(r.looks).toEqual([]);
  });
  it('a press the aim declines still looks', () => {
    const r = radar(() => false);
    r.press(0);
    expect(r.looks).toHaveLength(1);
  });
  it('with no aim handler (nothing armed) a left press looks, and a right press orders without aiming', () => {
    let asked = 0;
    const r = radar(() => { asked++; return true; });
    r.press(2);
    expect(r.orders).toHaveLength(1);
    expect(asked).toBe(0);
    const plain = radar(undefined);
    plain.press(0);
    expect(plain.looks).toHaveLength(1);
  });
});

describe('the minimap while the radar is dark (1.1\'s blackout)', () => {
  const dark = (looksWhenDark: boolean) => {
    const looks: [number, number][] = [], orders: [number, number][] = [], aimed: [number, number][] = [];
    const canvas = new FakeCanvas();
    const m = new Minimap(canvas as unknown as HTMLCanvasElement, {
      onLook: (x, y) => { looks.push([x, y]); }, onOrder: (x, y) => { orders.push([x, y]); }, onAim: (x, y) => { aimed.push([x, y]); return true; }, looksWhenDark: () => looksWhenDark,
    });
    m.setMap(null, { width: 1000, height: 1000 });
    const press = (button: number): void => canvas.listeners.get('pointerdown')!({ button, clientX: 100, clientY: 100, pointerId: 1, preventDefault() {} });
    return { looks, orders, aimed, press };
  };
  it('a left press still moves the camera where the game says so, and neither orders nor aims', () => {
    const r = dark(true);
    r.press(0);
    r.press(2);
    expect(r.looks).toHaveLength(1);
    expect(r.orders).toEqual([]);
    expect(r.aimed).toEqual([]);
  });
  it('elsewhere a dark radar takes no press at all', () => {
    const r = dark(false);
    r.press(0);
    r.press(2);
    expect([r.looks, r.orders, r.aimed]).toEqual([[], [], []]);
  });
});
