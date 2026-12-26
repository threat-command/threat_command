// Main-thread side of the worker protocol: request/response correlation by reqId.
import type { Diagnostic, LoadPlan, SkinDocId } from '@threat-command/importer';
import type { AudioEventsV0, MapIndexV0, SkinBindingsV0, UnitsFileV0 } from '@threat-command/packs';
import type { CacheRequest } from '../cache/fingerprint';
import type { DirectoryInput, FromWorker, ToWorker } from './protocol';

/** The slice of Worker the client needs (lets tests inject a fake). */
export interface WorkerLike {
  postMessage(message: ToWorker, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (ev: { data: FromWorker }) => void): void;
  addEventListener(type: 'error', listener: (ev: { message?: string }) => void): void;
  terminate(): void;
}

export interface ProgressEvent { phase: string; done: number; total: number }

type Pending = {
  resolve: (m: FromWorker) => void;
  reject: (e: Error) => void;
  onProgress?: (p: ProgressEvent) => void;
};

export class WorkerClient {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor(private readonly worker: WorkerLike) {
    worker.addEventListener('message', (ev) => this.onMessage(ev.data));
    worker.addEventListener('error', (ev) => this.failAll(new Error(ev.message ?? 'worker crashed')));
  }

  private onMessage(m: FromWorker): void {
    const p = this.pending.get(m.reqId);
    if (!p) return; // late reply for a request we no longer care about
    if (m.t === 'progress') { p.onProgress?.({ phase: m.phase, done: m.done, total: m.total }); return; }
    this.pending.delete(m.reqId);
    if (m.t === 'error') p.reject(new Error(m.message));
    else p.resolve(m);
  }

  private failAll(e: Error): void {
    for (const p of this.pending.values()) p.reject(e);
    this.pending.clear();
  }

  private request(build: (reqId: number) => ToWorker, onProgress?: (p: ProgressEvent) => void): Promise<FromWorker> {
    const reqId = this.nextId++;
    return new Promise<FromWorker>((resolve, reject) => {
      this.pending.set(reqId, { resolve, reject, ...(onProgress ? { onProgress } : {}) });
      try { this.worker.postMessage(build(reqId)); } catch (e) {
        this.pending.delete(reqId);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  async open(zh: DirectoryInput, base: DirectoryInput | null, profile: 'stock' | 'installed', onProgress?: (p: ProgressEvent) => void, cache?: CacheRequest): Promise<LoadPlan> {
    const m = await this.request((reqId) => ({ t: 'open', reqId, zh, base, profile, ...(cache ? { cache } : {}) }), onProgress);
    if (m.t !== 'opened') throw new Error(`unexpected reply ${m.t}`);
    return m.plan;
  }

  async units(onProgress?: (p: ProgressEvent) => void): Promise<{ units: UnitsFileV0; bindings: SkinBindingsV0 }> {
    const m = await this.request((reqId) => ({ t: 'units', reqId }), onProgress);
    if (m.t !== 'units') throw new Error(`unexpected reply ${m.t}`);
    return { units: m.units, bindings: m.bindings };
  }

  async convertUnit(id: string, onProgress?: (p: ProgressEvent) => void): Promise<{ files: [string, ArrayBuffer][]; diagnostics: Diagnostic[] }> {
    const m = await this.request((reqId) => ({ t: 'convertUnit', reqId, id }), onProgress);
    if (m.t !== 'unit') throw new Error(`unexpected reply ${m.t}`);
    return { files: m.files, diagnostics: m.diagnostics };
  }

  async maps(onProgress?: (p: ProgressEvent) => void): Promise<MapIndexV0> {
    const m = await this.request((reqId) => ({ t: 'maps', reqId }), onProgress);
    if (m.t !== 'maps') throw new Error(`unexpected reply ${m.t}`);
    return m.index;
  }

  /** `files` are pack-qualified by the importer's pack names. */
  async convertMap(id: string, onProgress?: (p: ProgressEvent) => void): Promise<{ files: [string, ArrayBuffer][]; objectIds: string[]; diagnostics: Diagnostic[] }> {
    const m = await this.request((reqId) => ({ t: 'convertMap', reqId, id }), onProgress);
    if (m.t !== 'map') throw new Error(`unexpected reply ${m.t}`);
    return { files: m.files, objectIds: m.objectIds, diagnostics: m.diagnostics };
  }

  /** `files` are skin-pack-relative, as for convertUnit. */
  async convertUnits(ids: string[], onProgress?: (p: ProgressEvent) => void): Promise<{ files: [string, ArrayBuffer][]; diagnostics: Diagnostic[] }> {
    const m = await this.request((reqId) => ({ t: 'convertUnits', reqId, ids }), onProgress);
    if (m.t !== 'unitsConverted') throw new Error(`unexpected reply ${m.t}`);
    return { files: m.files, diagnostics: m.diagnostics };
  }

  /** The install's audio catalogue (`gen.audio/0` with the samples still in the install), or null when it has none. */
  async audioCatalog(): Promise<AudioEventsV0 | null> {
    const m = await this.request((reqId) => ({ t: 'audioCatalog', reqId }));
    if (m.t !== 'audioCatalog') throw new Error(`unexpected reply ${m.t}`);
    return m.events;
  }

  /** One catalogue sample as a playable WAV, or null. */
  async audioSample(path: string): Promise<Uint8Array | null> {
    const m = await this.request((reqId) => ({ t: 'audioSample', reqId, path }));
    if (m.t !== 'audioSample') throw new Error(`unexpected reply ${m.t}`);
    return m.bytes === null ? null : new Uint8Array(m.bytes);
  }

  /** Look milestone: one skin document of the importer's registry (a `key` for a keyed one such as a `.wnd` layout); null when the install has none. The caller validates and types it. */
  async skinDoc(doc: SkinDocId, key?: string): Promise<unknown | null> {
    const m = await this.request((reqId) => ({ t: 'skinDoc', reqId, doc, ...(key === undefined ? {} : { key }) }));
    if (m.t !== 'skinDoc') throw new Error(`unexpected reply ${m.t}`);
    return m.json;
  }

  /** Look milestone: a generated binary file of the skin pack (`textures/x.png`, `audio/music/x.mp3`) by its skin-pack-relative path, or null. */
  async skinFile(path: string): Promise<Uint8Array | null> {
    const m = await this.request((reqId) => ({ t: 'skinFile', reqId, path }));
    if (m.t !== 'skinFile') throw new Error(`unexpected reply ${m.t}`);
    return m.bytes === null ? null : new Uint8Array(m.bytes);
  }

  get inFlight(): number { return this.pending.size; }

  dispose(): void {
    this.failAll(new Error('worker client disposed'));
    this.worker.terminate();
  }
}
