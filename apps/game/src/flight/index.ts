// Owner: render. Starts the flight recorder once, in the browser, before any canvas exists (main.ts calls `installFlight()` first thing), and hands the same recorder to whoever asks.
// Production builds carry it: nothing here is dev-only. Without a canvas class (a worker, a test) it does nothing and `flight()` returns null.
import { browserLabel } from '../render/lossEvidence';
import { CanvasRegistry, installCanvasTracking } from './canvasRegistry';
import { FlightRecorder } from './flightRecorder';
import type { FlightHost } from './flightRecorder';
import { IdbFlightStore, localMarkerStore, MemoryFlightStore } from './flightStore';
import type { FlightStore } from './flightStore';

export { markCanvas } from './canvasRegistry';
export type { FlightRecorder } from './flightRecorder';

let recorder: FlightRecorder | null = null;

function realHost(): FlightHost {
  const w = window;
  const d = document;
  return {
    now: () => performance.now(),
    wallMs: () => Date.now(),
    userAgent: browserLabel(),
    env: () => ({
      dpr: w.devicePixelRatio, innerWidth: w.innerWidth, innerHeight: w.innerHeight, screenWidth: w.screen.width, screenHeight: w.screen.height, screenX: w.screenX, screenY: w.screenY,
      fullscreen: d.fullscreenElement !== null, visibility: d.visibilityState, focused: d.hasFocus(),
    }),
    heapMb: () => { const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory; return m === undefined ? null : Math.round(m.usedJSHeapSize / 1048576); },
    domCanvases: () => d.querySelectorAll('canvas').length,
    listen: (type, fn, target = 'window') => { (target === 'document' ? d : w).addEventListener(type, fn as EventListener, { capture: true }); },
    every: (fn, ms) => { w.setInterval(fn, ms); },
    after: (fn, ms) => { w.setTimeout(fn, ms); },
    probeContext: () => {
      const c = d.createElement('canvas');
      c.width = 1; c.height = 1;
      const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
      return { gl, release: () => { try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* already gone */ } c.width = 0; c.height = 0; } };
    },
  };
}

function realStore(): FlightStore | null {
  try { return typeof indexedDB === 'undefined' ? new MemoryFlightStore() : new IdbFlightStore(); } catch { return null; }
}

/** Installs the recorder (idempotent). Never throws: a page without the recorder is better than no page. */
export function installFlight(): FlightRecorder | null {
  if (recorder !== null) return recorder;
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof WeakRef === 'undefined') return null;
  try {
    const registry = new CanvasRegistry(() => performance.now());
    if (!installCanvasTracking(registry)) return null;
    let ls: Storage | null = null;
    try { ls = window.localStorage; } catch { ls = null; }
    recorder = new FlightRecorder(realHost(), registry, realStore(), localMarkerStore(ls));
    recorder.start();
  } catch (e) {
    console.warn('flight recorder not installed', e);
    recorder = null;
  }
  return recorder;
}

/** The running recorder, or null where it is not installed (tests, workers). */
export const flight = (): FlightRecorder | null => recorder;
