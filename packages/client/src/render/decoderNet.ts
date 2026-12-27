// The decoders' own files over a connection that can drop. Babylon fetches them late, from inside the KTX2 workers (a new one each time the pool has been idle) and from a
// script tag, and recovers from neither failure: a worker whose `importScripts` fails leaves its decode promise unsettled for good, and a failed meshopt script stays a
// rejected promise until the page reloads. Either way a match load stops at "Placing the scenery". Here each file is fetched once by the page, asked for again until it
// arrives, and handed on as a `blob:` URL, so nothing Babylon loads afterwards touches the network.
import { KhronosTextureContainer2, MeshoptCompression, Tools } from '@babylonjs/core';
import { initializeWebWorker, workerFunction, applyConfig } from '@babylonjs/core/Misc/khronosTextureContainer2Worker';
import { AutoReleaseWorkerPool } from '@babylonjs/core/Misc/workerPool';
import { onlineOrAfter } from '../content/online';

/** The pauses between tries; the last one repeats, and the browser's `online` cuts any of them short. */
const RETRY_MS = [1_000, 2_000, 5_000, 10_000];
/** A request that is neither answered nor refused is given up and made again. The largest file is under 500 KB. */
const TIMEOUT_MS = 30_000;

let stuck = 0;
const listeners = new Set<(waiting: boolean) => void>();

/** Calls `f` now and at each change with whether a decoder is waiting for a file that failed to arrive; the returned function stops the calls. */
export function onDecoderWait(f: (waiting: boolean) => void): () => void {
  listeners.add(f);
  f(stuck > 0);
  return () => listeners.delete(f);
}

function tell(change: 1 | -1): void {
  stuck += change;
  for (const f of listeners) f(stuck > 0);
}

/** `attempt`, again until it succeeds. */
async function persist<T>(what: string, attempt: () => Promise<T>): Promise<T> {
  let failures = 0;
  try {
    for (;;) {
      try {
        return await attempt();
      } catch (e) {
        if (failures === 0) { console.warn(`decoders: ${what} failed, trying again`, e); tell(1); }
        await onlineOrAfter(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)] as number);
      }
    }
  } finally {
    if (failures > 0) tell(-1);
  }
}

const files = new Map<string, Promise<string>>();

/** The `blob:` URL of a decoder file, fetched at most once; it never rejects, so no failure is remembered. */
export function decoderFile(url: string): Promise<string> {
  let file = files.get(url);
  if (file === undefined) {
    file = persist(url, async () => {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      // instantiateStreaming refuses a wasm module under any other type
      return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: url.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' }));
    });
    files.set(url, file);
  }
  return file;
}

async function ktx2Worker(urls: Readonly<Record<string, string>>): Promise<Worker> {
  const local = Object.fromEntries(await Promise.all(Object.entries(urls).map(async ([key, url]) => [key, await decoderFile(url)] as const)));
  // the script Babylon's own pool builds its workers from
  const script = URL.createObjectURL(new Blob([`${applyConfig}(${workerFunction})()`], { type: 'text/javascript' }));
  try {
    return await persist('a texture worker', async () => {
      const worker = new Worker(script);
      try {
        return await initializeWebWorker(worker, undefined, { wasmBaseUrl: Tools.ScriptBaseUrl, ...local } as Parameters<typeof initializeWebWorker>[2]);
      } catch (e) {
        worker.terminate();
        throw e;
      }
    });
  } finally {
    URL.revokeObjectURL(script);
  }
}

let pool: AutoReleaseWorkerPool | null = null;

/** Gives Babylon's two decoders loaders that outlast a lost connection. Without workers or a document (Node) Babylon's own stay. */
export function installDecoderLoaders(ktx2: Readonly<Record<string, string>>, meshoptUrl: string): void {
  if (typeof Worker === 'function') {
    pool?.dispose();
    pool = new AutoReleaseWorkerPool(Math.max(1, KhronosTextureContainer2.DefaultNumWorkers), () => ktx2Worker(ktx2));
    KhronosTextureContainer2.WorkerPool = pool;
  }
  if (typeof document === 'undefined') return;
  let ready: Promise<void> | null = null;
  const load = async (): Promise<void> => {
    await Tools.LoadBabylonScriptAsync(await decoderFile(meshoptUrl));
    await (globalThis as unknown as { MeshoptDecoder: { ready: Promise<void> } }).MeshoptDecoder.ready;
  };
  // Babylon keeps one instance with the promise of its script; this one asks for the script only when geometry is first decoded and keeps no rejection
  const meshopt = Object.create(MeshoptCompression.prototype) as MeshoptCompression;
  Object.defineProperty(meshopt, '_decoderModulePromise', { configurable: true, get: () => (ready ??= load().catch((e: unknown) => { ready = null; throw e; })) });
  (MeshoptCompression as unknown as { _Default: MeshoptCompression })._Default = meshopt;
}
