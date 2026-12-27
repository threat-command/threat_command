// A unit-art load (App.requestSkin) that settles after its match was quit or a new one started must touch nothing of the new match: not its caches, not its retry
// ledger, not its unit layer, and not its render list (a stale success could also ask for a wreck's art). The match that asked still retries, and a pre-match
// request (the setup and placement callers) still gets its art: only a new match, the epoch, drops an answer.
import { NullEngine, Scene } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app';
import { RetryLedger } from '../src/content/retryLedger';
import { UnitLayer, type SyncOptions } from '../src/render/units';
import { SkinTemplate } from '../src/render/skin';
import { MemoryPackSource } from '@threat-command/packs';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { AltSkins } from '../src/games/altSkins';
import type { Pose } from '../src/sim/snapshotStore';
import type { TemplateInfo } from '../src/sim/protocol';

type Timer = { fn: () => void; ms: number };

/** The App fields `requestSkin`, `loadSkins` and `endArtRetries` read, as the real App carries them. */
type Host = {
  skinRequested: Set<string>;
  skinLoading: Map<string, Promise<SkinTemplate | null>>;
  fetchSkin: unknown;
  skinTemplates: Map<string, SkinTemplate>;
  altSkins: AltSkins;
  units: { setSkin(t: string, s: SkinTemplate): void; markNoSkin(t: string): void };
  diag: (t: string) => void;
  skinRetries: RetryLedger;
  skinsLive: boolean;
  skinEpoch: number;
  skinsOpen: boolean;
  gs: { scene: Scene };
  instancing: boolean;
  requestSkin(t: string): Promise<SkinTemplate | null>;
};

const requestSkin = (App.prototype as unknown as { requestSkin(this: Host, t: string): Promise<SkinTemplate | null> }).requestSkin;
const fetchSkin = (App.prototype as unknown as { fetchSkin: unknown }).fetchSkin;
const loadSkins = (App.prototype as unknown as { loadSkins(this: Host, templates: readonly string[], onEach?: (done: number, total: number) => void): Promise<void> }).loadSkins;
const endArtRetries = (App.prototype as unknown as { endArtRetries?(this: Host): void }).endArtRetries;

class FakeCanvas {
  constructor(public width: number, public height: number) {}
  getContext(): unknown {
    const grad = { addColorStop: () => undefined };
    return new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => grad : k === 'canvas' ? this : () => undefined), set: () => true });
  }
}
(globalThis as unknown as { OffscreenCanvas: unknown }).OffscreenCanvas = FakeCanvas;

const tank: TemplateInfo = { id: 'x.Tank', kinds: ['vehicle'], layer: 'ground', geometry: { shape: 'box', majorRadius: 18, minorRadius: 10, height: 8 }, garrisonMax: 0, stealth: false };
const pose = (id: number): Pose => ({
  id, template: 'x.Tank', owner: 1, x: 100, y: 50, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1,
  veterancy: 'regular', dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false,
  garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0,
});
const opts = (): SyncOptions => ({ selected: new Set(), hovered: null, viewer: 1, isFriend: (o) => o === 1, dt: 0.016, nowMs: 0, prev: new Map() });
const unit = (id: string): LoadedUnit => ({
  id, pack: new MemoryPackSource({}), diagnostics: [],
  visualStates: { schema: 'gen.visual-states/1', id, parts: [], warnings: [], shadow: { type: 'none', texture: null, size: 0, offset: 0 } } as unknown as VisualStatesV1,
});

const engine = new NullEngine();
const scene = new Scene(engine);

/** A host with recorder units, so every effect a settlement could have is visible. */
function host(load: (id: string) => Promise<LoadedUnit>): Host & { setSkin: string[]; noSkin: string[] } {
  const setSkin: string[] = [];
  const noSkin: string[] = [];
  const alias: Record<string, string> = { 'x.Tank': 'unit-x' };
  for (let i = 1; i <= 8; i++) alias[`x.T${i}`] = `unit-${i}`; // a match's load is more than one batch of four
  const h: Host & { setSkin: string[]; noSkin: string[] } = {
    skinRequested: new Set<string>(),
    skinLoading: new Map(),
    fetchSkin,
    skinTemplates: new Map<string, SkinTemplate>(),
    altSkins: { label: 'qa', alias, wreck: { 'x.Tank': 'unit-x-wreck' }, load },
    units: { setSkin: (t) => { setSkin.push(t); }, markNoSkin: (t) => { noSkin.push(t); } },
    diag: () => undefined,
    skinRetries: new RetryLedger([2000, 6000], { repeatMs: 60_000 }),
    skinsLive: true,
    skinEpoch: 1,
    skinsOpen: true,
    gs: { scene },
    instancing: false,
    requestSkin: (t: string) => requestSkin.call(h, t),
    setSkin,
    noSkin,
  };
  return h;
}

/** What a match change does to the App: the old match's timers stop, the next setup clears the sets and bumps the epoch. */
function startNextMatch(h: Host): void {
  h.skinsLive = false; h.skinEpoch++;
  h.skinRequested.clear(); h.skinRetries.clear(); h.skinEpoch++; h.skinsLive = true;
}

const realWindow = (globalThis as { window?: unknown }).window;
let timers: Timer[] = [];
let cleared: number[] = [];
beforeEach(() => {
  timers = [];
  cleared = [];
  (globalThis as { window?: unknown }).window = { setTimeout: (fn: () => void, ms: number) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: (id: number) => { cleared.push(id); } };
});
afterEach(() => {
  (globalThis as { window?: unknown }).window = realWindow;
  timers = [];
});

describe('art retries belong to the match that asked', () => {
  it('a late success from the match before is dropped before it can touch the next match', async () => {
    let resolveA!: (u: LoadedUnit) => void;
    const loads: string[] = [];
    const h = host((id) => { loads.push(id); return new Promise<LoadedUnit>((res) => { resolveA = res; }); });
    const p = requestSkin.call(h, 'x.Tank');
    expect(h.skinRequested.has('x.Tank')).toBe(true);
    startNextMatch(h); // the old match left while its art was still loading
    resolveA(unit('x.Tank'));
    await expect(p).resolves.toBeNull();
    expect(loads).toEqual(['unit-x']); // and no wreck art was asked for by the old match
    expect(h.skinTemplates.size).toBe(0);
    expect(h.setSkin).toEqual([]);
    expect(h.skinRequested.size).toBe(0);
    // the new match's ledger was not reset by the old match's forget
    expect([h.skinRetries.next('x.Tank'), h.skinRetries.next('x.Tank')]).toEqual([2000, 6000]);
    expect(timers).toEqual([]);
  });

  it('a late failure from the match before arms no retry, marks no layer and deletes nothing', async () => {
    let rejectA!: (e: Error) => void;
    const h = host(() => new Promise<LoadedUnit>((_, rej) => { rejectA = rej; }));
    const p = requestSkin.call(h, 'x.Tank');
    startNextMatch(h);
    h.skinRequested.add('x.Tank'); // the new match asked for the same template
    rejectA(new Error('stalled after 60 s'));
    await expect(p).resolves.toBeNull();
    expect(timers).toEqual([]);
    expect(h.noSkin).toEqual([]);
    expect(h.skinRequested.has('x.Tank')).toBe(true); // the new match's request is still its own
    expect([h.skinRetries.next('x.Tank'), h.skinRetries.next('x.Tank')]).toEqual([2000, 6000]);
  });

  it('a match that starts during a match load stops the rest of that load', async () => {
    const loads: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const h = host(async (id) => { loads.push(id); if (loads.length === 1) await gate; return unit(id); });
    const p = loadSkins.call(h, ['x.T1', 'x.T2', 'x.T3', 'x.T4', 'x.T5', 'x.T6', 'x.T7', 'x.T8']);
    expect(loads.length).toBe(4); // the first batch is in flight
    startNextMatch(h); // the match that asked for the rest left before the next batch
    release();
    await p;
    expect(loads.length).toBe(4); // the second batch is not the next match's to ask for
  });

  it('a failure in the match that asked still retries, and the retry asks again', async () => {
    const loads: string[] = [];
    const answers: ((u: LoadedUnit) => void)[] = [];
    const failures: ((e: Error) => void)[] = [];
    const h = host((id) => {
      loads.push(id);
      return new Promise<LoadedUnit>((res, rej) => { answers.push(res); failures.push(rej); });
    });
    const p = requestSkin.call(h, 'x.Tank');
    failures[0]?.(new Error('stalled'));
    await expect(p).resolves.toBeNull();
    expect(timers.map((t) => t.ms)).toEqual([2000]);
    timers[0]?.fn(); // the match is still up: the retry asks again
    expect(loads).toEqual(['unit-x', 'unit-x']);
    answers[1]?.(unit('x.Tank'));
    await Promise.resolve();
    await Promise.resolve();
    expect(h.skinTemplates.has('x.Tank')).toBe(true);
    expect(h.setSkin).toContain('x.Tank'); // the retry's art, then the wreck it asks for
  });

  it('a pre-match request still gets its art: only a new match drops an answer', async () => {
    const h = host(async () => unit('x.Tank'));
    h.skinsLive = false; // the setup screen's caller, before any match started
    await expect(requestSkin.call(h, 'x.Tank')).resolves.toBeInstanceOf(SkinTemplate);
    expect(h.skinTemplates.has('x.Tank')).toBe(true);
    expect(h.setSkin).toContain('x.Tank');
  });

  it('a failure with no match live arms no retry', async () => {
    const h = host(async () => { throw new Error('offline'); });
    h.skinsLive = false;
    await expect(requestSkin.call(h, 'x.Tank')).resolves.toBeNull();
    expect(timers).toEqual([]);
    expect(h.noSkin).toEqual(['x.Tank']); // the current caller still gets its stand-in
  });

  it('ending the art retry lifetime stops a live match and clears its ledger', () => {
    const h = host(async () => unit('x.Tank'));
    h.skinRetries.next('x.Tank'); // a retry already counted
    expect(endArtRetries).toBeTypeOf('function');
    endArtRetries?.call(h);
    expect(h.skinsLive).toBe(false);
    expect(h.skinEpoch).toBe(2);
    expect(h.skinRetries.next('x.Tank')).toBe(2000); // cleared: a new match starts its own list
  });
});

describe('the real skin path', () => {
  it('a late success in the match that asked replaces the stand-in box with the model', async () => {
    const layer = new UnitLayer(scene, new Map([[tank.id, tank]]), () => '#ffffff');
    layer.pendingStandIns = true;
    layer.expectSkins = true;
    const h = host(async () => unit('x.Tank'));
    h.units = layer;
    layer.markNoSkin('x.Tank'); // the first load failed: the stand-in meanwhile
    layer.sync([pose(1)], opts());
    expect(scene.meshes.map((m) => m.name)).toContain('body1');
    expect(layer.stats().skinned).toBe(0);
    await requestSkin.call(h, 'x.Tank'); // the retry succeeded
    layer.sync([pose(1)], opts());
    expect(layer.stats().skinned).toBe(1);
    expect(scene.meshes.map((m) => m.name)).not.toContain('body1');
  });

  it('the connection coming back asks again at once, not after the pause; only once, and never for a match that was left', async () => {
    const network = new EventTarget();
    vi.stubGlobal('addEventListener', network.addEventListener.bind(network));
    vi.stubGlobal('removeEventListener', network.removeEventListener.bind(network));
    try {
      let down = true;
      const loads: string[] = [];
      const h = host((id) => { loads.push(id); return down ? Promise.reject(new Error('Failed to fetch')) : Promise.resolve(unit('x.Tank')); });
      await expect(requestSkin.call(h, 'x.Tank')).resolves.toBeNull();
      down = false;
      network.dispatchEvent(new Event('online'));
      await vi.waitFor(() => expect(h.setSkin).toContain('x.Tank'));
      expect(cleared).toEqual([1]); // the pause it was sitting out is dropped
      const asked = loads.filter((id) => id === 'unit-x').length;
      network.dispatchEvent(new Event('online'));
      expect(loads.filter((id) => id === 'unit-x')).toHaveLength(asked);

      down = true;
      const left = host((id) => { loads.push(id); return Promise.reject(new Error('Failed to fetch')); });
      await requestSkin.call(left, 'x.Tank');
      startNextMatch(left);
      const before = loads.length;
      network.dispatchEvent(new Event('online'));
      expect(loads).toHaveLength(before);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
