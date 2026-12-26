// `reports show` of a record whose own context list is empty (the recorder's cap once dropped the WebGL entry) rebuilds the contexts and the loss kind from the `ctx` events.
import { describe, expect, it } from 'vitest';
import type { FlightSnapshot, FlightWindow } from '../../../packages/client/src/report/model.ts';
import { formatFlight, repairFlight } from '../flightFormat.ts';

const env = { dpr: 2, innerWidth: 2274, innerHeight: 1299, screenWidth: 3456, screenHeight: 2234, screenX: 0, screenY: 0, fullscreen: false, visibility: 'visible', focused: true } as FlightWindow['env'];
const win = (atMs: number, events: FlightWindow['events']): FlightWindow => ({ atMs, frames: { fields: ['tMs', 'frameMs', 'cpuMs', 'draws', 'indicesK'], flat: [], count: 0, spanMs: 0 }, events, samples: [], env });

// solar.io's page of 2026-11-06 20:56: the one context lost at 372.0 s, restored, a replacement made at 380.6 s and lost at 383.1 s; the record's own list and verdict say nothing happened
const events: FlightWindow['events'] = [
  { tMs: 372_048, kind: 'ctx', data: { what: 'lost', via: 'event', id: 1, role: 'main-view', silent: false, status: null, live: 0 } },
  { tMs: 374_488, kind: 'ctx', data: { what: 'restored', role: 'scene' } },
  { tMs: 380_567, kind: 'ctx', data: { what: 'made', id: 20823, role: 'main-view', api: 'webgl2', w: 2501, h: 1428, live: 1 } },
  { tMs: 383_091, kind: 'ctx', data: { what: 'lost', via: 'event', id: 20823, role: 'main-view', silent: false, status: null, live: 0 } },
];
const broken = (): FlightSnapshot => ({
  version: 1, sessionId: 's', startedAt: '2026-11-07T02:50:45.858Z', userAgent: 'Brave', atMs: 383_100,
  verdict: { kind: 'none', summary: 'No WebGL context was lost.', firstLostAtMs: null, lostCount: 0, contextCount: 0, liveBefore: 0, spreadMs: null },
  contexts: [], canvases: { created: 22064, alive: 400, collected: 21664, inDom: 41, roles: [] }, probes: [],
  totals: { uploads: 0, uploadMb: 0, shaderLinks: 0, renderbuffers: 0, events: 4, frames: 0 },
  now: win(383_100, events), atFirstLoss: win(372_048, events.slice(0, 1)),
});

describe('a flight record that lost its contexts', () => {
  it('is repaired from the ctx events: two contexts, the first restored, the loss kind named', () => {
    const { flight, repaired } = repairFlight(broken());
    expect(repaired).toBe(true);
    expect(flight.contexts.map((c) => [c.id, c.lostAtMs, c.restoredAtMs])).toEqual([[1, 372_048, 374_488], [20823, 383_091, null]]);
    expect(flight.verdict.kind).toBe('sole-context-lost');
    expect(flight.verdict.firstLostAtMs).toBe(372_048);
  });

  it('prints LOSS with the kind and counts the contexts, not "NO LOSS" and "0"', () => {
    const text = formatFlight(broken()).join('\n');
    expect(text).toContain('SOLE CONTEXT LOST');
    expect(text).not.toContain('NO LOSS');
    expect(text).toContain('2 WebGL context(s) made by this page');
    expect(text).toContain('LOST at 372.0 s, restored 374.5 s');
  });

  it('leaves a healthy record, and one with no ctx events, alone', () => {
    const none = { ...broken(), now: win(1, []), atFirstLoss: null };
    expect(repairFlight(none).repaired).toBe(false);
    const ok = { ...broken(), contexts: [{ id: 1, api: 'webgl2', role: 'main-view', madeAtMs: 1, lostAtMs: null, restoredAtMs: null, lostNow: false, silent: false, forced: false, statusMessage: null, canvasW: 1, canvasH: 1 }] };
    expect(repairFlight(ok).repaired).toBe(false);
  });
});
