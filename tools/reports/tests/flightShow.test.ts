// `reports show` for a report that carries the flight recorder's record: the loss kind comes first, then contexts, canvases, probes, and the seconds before the loss.
import { describe, expect, it } from 'vitest';
import type { FlightSnapshot, FlightWindow, GraphicsReport, ReportContext } from '../../../packages/client/src/report/model.ts';
import { formatShow } from '../reports.ts';
import type { LoadedReport } from '../reports.ts';

const env = { dpr: 2, innerWidth: 2274, innerHeight: 1299, screenWidth: 3456, screenHeight: 2234, screenX: 0, screenY: 0, fullscreen: false, visibility: 'visible', focused: true, renderWidth: 4548, renderHeight: 2598, quality: 'full' };

// 3 frames: a normal one, a 277 ms stall 3.1 s before the loss at 1_834_200, and the last before the loss
const beforeLoss: FlightWindow = {
  atMs: 1_834_200,
  frames: { fields: ['tMs', 'frameMs', 'cpuMs', 'draws', 'indicesK'], flat: [1_831_000, 16.7, 5, 300, 90, 1_831_100, 277, 12.5, 410, 150.5, 1_834_190, 18, 6, 320, 95], count: 3, spanMs: 3190 },
  events: [
    { tMs: 1_804_000, kind: 'tex', data: { label: 'units/Pyre/albedo.ktx2', w: 4096, h: 4096, format: 'ASTC_4x4', bytes: 22_369_621, levels: 13, empty: true, call: 'texStorage2D' } },
    { tMs: 1_804_020, kind: 'tex', data: { label: 'canvas:minimap-fog', w: 64, h: 64, format: 'RGBA', bytes: 16384, levels: 1, empty: false, call: 'texImage2D', n: 40 } },
    { tMs: 1_830_000, kind: 'shader', data: { what: 'link', ms: 41.5 } },
    { tMs: 1_833_000, kind: 'quality', data: { from: 'full', to: 'scale 85%' } },
  ],
  samples: [
    { tMs: 1_770_000, heapMb: 1200, domCanvases: 45, glLive: 3, gpuMb: 800, textures: 120 },
    { tMs: 1_832_000, heapMb: 1610, domCanvases: 45, glLive: 3, gpuMb: 1037, textures: 160 },
  ],
  env,
};

function flight(over: Partial<FlightSnapshot> = {}): FlightSnapshot {
  return {
    version: 1, sessionId: 's1', startedAt: '2026-11-06T18:00:00.000Z', userAgent: 'Brave', atMs: 1_842_000,
    verdict: { kind: 'gpu-process-lost', summary: 'All 3 WebGL contexts (main-view#1, minimap#2, cameo#3) were lost within 12 ms of each other: the GPU process went, or the browser reset every context at once.', firstLostAtMs: 1_834_200, lostCount: 3, contextCount: 3, liveBefore: 3, spreadMs: 12 },
    contexts: [
      { id: 1, api: 'webgl2', role: 'main-view', madeAtMs: 900, lostAtMs: 1_834_200, restoredAtMs: null, lostNow: true, silent: false, forced: false, statusMessage: 'GPU stall', canvasW: 4548, canvasH: 2598 },
      { id: 2, api: 'webgl2', role: 'minimap', madeAtMs: 1200, lostAtMs: 1_834_212, restoredAtMs: null, lostNow: true, silent: true, forced: false, statusMessage: null, canvasW: 220, canvasH: 200 },
    ],
    canvases: { created: 47, alive: 45, collected: 2, inDom: 44, roles: [{ role: 'cameo', created: 30, alive: 30, gl: 0, twoD: 30, megapixels: 1.2 }, { role: 'main-view', created: 1, alive: 1, gl: 1, twoD: 0, megapixels: 11.82 }] },
    probes: [{ atMs: 1_834_250, afterLossMs: 50, outcome: 'ok' }, { atMs: 1_835_200, afterLossMs: 1000, outcome: 'no-context' }],
    totals: { uploads: 190, uploadMb: 1500, shaderLinks: 60, renderbuffers: 8, events: 400, frames: 90_000 },
    now: { ...beforeLoss, atMs: 1_842_000, events: [], frames: { fields: beforeLoss.frames.fields, flat: [], count: 0, spanMs: 0 } },
    atFirstLoss: beforeLoss,
    ...over,
  };
}

function loaded(graphics: Partial<GraphicsReport> | null, extra: Partial<ReportContext> = {}): LoadedReport {
  const context = {
    schema: 'gen.report/1', createdAt: '2026-11-06T18:31:00.000Z', url: 'https://game.example/?game=2050', game: '2050', screen: 'game', ui: { kind: 'html', mode: null, theme: null, shell: [] },
    map: { id: 'm', logicHash: 'h', seed: 1, identity: null }, sim: null, player: { index: 1, faction: 'argent' }, selection: { ids: [], templates: [] }, camera: null,
    viewport: { width: 2274, height: 1299, dpr: 2, screenWidth: 3456, screenHeight: 2234 }, build: { id: 'b', gitSha: null, dirty: null }, console: [], fps: null, editor: null,
    capture: { width: 1, height: 1, webgl: true, dom: 'ok', domProblem: null }, report: { tags: ['graphics'], notes: 'Automatic report', annotations: 0 },
    graphics: graphics === null ? null : {
      gpu: { renderer: 'ANGLE (Apple, M5 Max)', vendor: 'Apple', version: 'WebGL 2', unmasked: true }, render: { width: 4548, height: 2598, scale: 1 }, frame: { cpuMs: 5, gpuMs: null, drawCalls: 300, activeMeshes: 90, activeIndices: 90000 },
      memoryMb: 1037, memoryRows: [], quality: { enabled: true, level: 1, name: 'full', steps: { down: 0, up: 0 }, meanMs: 17 },
      context: { state: 'ok', losses: 3, restores: 3, recoveries: 1, replacements: 0, lastMs: 900, events: [{ at: '2026-11-06T18:30:00.000Z', kind: 'lost', facts: { lossKind: 'gpu-process-lost', jsHeapMb: 1610, canvases: 45 } }] },
      ...graphics,
    },
    ...extra,
  } as unknown as ReportContext;
  return { summary: { id: '20261106-183100-crash', dir: '/tmp/r', createdAt: context.createdAt, tags: ['graphics'], title: 't', game: '2050', screen: 'game', tick: null, files: [] }, notes: 'n', context };
}

describe('reports show with a flight record', () => {
  const text = formatShow(loaded({ flight: flight() }));
  const lines = text.split('\n');

  it('names the loss kind before anything else about the report', () => {
    const loss = lines.findIndex((l) => l.startsWith('  LOSS      GPU PROCESS LOST'));
    expect(loss).toBeGreaterThan(0);
    expect(loss).toBeLessThan(lines.findIndex((l) => l.startsWith('  url ')));
    expect(lines[loss + 1]).toContain('All 3 WebGL contexts');
  });

  it('lists the contexts, the canvases by role, and the probes', () => {
    expect(text).toContain('#1 main-view  webgl2  4548x2598  made 0.9 s  LOST at 1834.2 s, browser said "GPU stall"');
    expect(text).toContain('#2 minimap  webgl2  220x200  made 1.2 s  LOST at 1834.2 s with no event (found by asking)');
    expect(text).toContain('47 given a context, 45 still alive, 2 collected, 44 in the page now');
    expect(text).toContain('cameo               30 made, 30 alive (0 WebGL, 30 2D), 1.2 MP');
    expect(text).toContain('+0.05 s  ok');
    expect(text).toContain('+1.00 s  no-context');
  });

  it('reads the seconds before the loss: the stall, the big upload, the events, the trend', () => {
    expect(text).toContain('BEFORE THE FIRST LOSS');
    expect(text).toContain('worst 277 ms at -3.1 s');
    expect(text).toContain('-3.1 s  277 ms (render 12.5 ms, 410 draws, 150.5k indices)');
    expect(text).toContain('-30.2 s  texture 4096x4096 ASTC_4x4 (13 levels) 21.3 MB units/Pyre/albedo.ktx2 [texStorage2D, empty]');
    expect(text).toContain('-30.2 s  texture 64x64 RGBA 0.0 MB canvas:minimap-fog [texImage2D] x40');
    expect(text).toContain('-1.2 s  quality from=full to=scale 85%');
    expect(text).toContain('JS heap 1200 -> 1610 MB, GPU estimate 800 -> 1037 MB, textures 120 -> 160');
  });

  it('keeps the existing graphics lines and the loss event facts', () => {
    expect(text).toContain('gpu       ANGLE (Apple, M5 Max) / Apple');
    expect(text).toContain('lossKind=gpu-process-lost jsHeapMb=1610 canvases=45');
  });

  it('says so when a report has no flight record, and shows an attached previous page', () => {
    expect(formatShow(loaded({}))).toContain('no flight record in this report');
    const prev = formatShow(loaded({}, { previousSession: { ended: 'no-clean-close', sessionId: 'old', startedAt: '2026-11-06T17:00:00.000Z', lastSavedAt: '2026-11-06T17:50:00.000Z', flight: flight({ verdict: { ...flight().verdict, kind: 'none', summary: 'No WebGL context was lost.', firstLostAtMs: null, lostCount: 0 }, atFirstLoss: null }) } }));
    expect(prev).toContain('PREVIOUS  an earlier page of this browser ended without a clean close');
    expect(prev).toContain('PREVIOUS PAGE  ended without a clean close');
    expect(prev).toContain('NO LOSS');
  });
});
