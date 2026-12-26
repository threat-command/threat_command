// Import worker: builds the VFS and converts one unit on demand (phase 2 fills in the backend).
import type { FromWorker, ToWorker } from './protocol';
import { createImporterBackend, type ImportBackend } from './backend';
import { createCachedBackend } from '../cache/cachedBackend';
import { openIdbCacheStore } from '../cache/store';

interface WorkerScope {
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (ev: { data: ToWorker }) => void): void;
}

/** Files as transferable buffers. Copies only when a view does not own its whole buffer, so transfer is exact; a buffer shared by two paths is copied for the second. */
function transferable(files: Map<string, Uint8Array>): [string, ArrayBuffer][] {
  const out: [string, ArrayBuffer][] = [];
  const used = new Set<ArrayBuffer>();
  for (const [path, bytes] of files) {
    const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && !used.has(bytes.buffer as ArrayBuffer);
    const buf = (whole ? bytes.buffer : bytes.slice().buffer) as ArrayBuffer;
    used.add(buf);
    out.push([path, buf]);
  }
  return out;
}

/** Message loop, separate from the global scope so tests can drive it directly. */
export function serve(scope: WorkerScope, backend: ImportBackend): void {
  const reply = (m: FromWorker, transfer?: Transferable[]) => scope.postMessage(m, transfer);
  scope.addEventListener('message', (ev) => {
    const msg = ev.data;
    void (async () => {
      try {
        switch (msg.t) {
          case 'open':
            reply({ t: 'opened', reqId: msg.reqId, plan: await backend.open(msg.zh, msg.base, msg.profile, (phase, done, total) =>
              reply({ t: 'progress', reqId: msg.reqId, phase, done, total }), msg.cache) });
            break;
          case 'units': {
            const { units, bindings } = await backend.units((phase, done, total) => reply({ t: 'progress', reqId: msg.reqId, phase, done, total }));
            reply({ t: 'units', reqId: msg.reqId, units, bindings });
            break;
          }
          case 'convertUnit': {
            const { files, diagnostics } = await backend.convertUnit(msg.id, (phase, done, total) =>
              reply({ t: 'progress', reqId: msg.reqId, phase, done, total }));
            const out = transferable(files);
            reply({ t: 'unit', reqId: msg.reqId, id: msg.id, files: out, diagnostics }, out.map(([, b]) => b));
            break;
          }
          case 'maps': {
            const index = await backend.maps((phase, done, total) => reply({ t: 'progress', reqId: msg.reqId, phase, done, total }));
            reply({ t: 'maps', reqId: msg.reqId, index });
            break;
          }
          case 'convertMap': {
            const { files, objectIds, diagnostics } = await backend.convertMap(msg.id, (phase, done, total) =>
              reply({ t: 'progress', reqId: msg.reqId, phase, done, total }));
            const out = transferable(files);
            reply({ t: 'map', reqId: msg.reqId, id: msg.id, files: out, objectIds, diagnostics }, out.map(([, b]) => b));
            break;
          }
          case 'audioCatalog':
            reply({ t: 'audioCatalog', reqId: msg.reqId, events: await backend.audioCatalog() });
            break;
          case 'audioSample': {
            const bytes = await backend.audioSample(msg.path);
            const buf = bytes === null ? null : ((bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer) as ArrayBuffer);
            reply({ t: 'audioSample', reqId: msg.reqId, path: msg.path, bytes: buf }, buf === null ? [] : [buf]);
            break;
          }
          case 'skinDoc':
            reply({ t: 'skinDoc', reqId: msg.reqId, doc: msg.doc, key: msg.key ?? null, json: await backend.skinDoc(msg.doc, msg.key) });
            break;
          case 'skinFile': {
            const bytes = await backend.skinFile(msg.path);
            const buf = bytes === null ? null : ((bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer) as ArrayBuffer);
            reply({ t: 'skinFile', reqId: msg.reqId, path: msg.path, bytes: buf }, buf === null ? [] : [buf]);
            break;
          }
          case 'convertUnits': {
            const { files, diagnostics } = await backend.convertUnits(msg.ids, (phase, done, total) =>
              reply({ t: 'progress', reqId: msg.reqId, phase, done, total }));
            const out = transferable(files);
            reply({ t: 'unitsConverted', reqId: msg.reqId, files: out, diagnostics }, out.map(([, b]) => b));
            break;
          }
        }
      } catch (e) {
        reply({ t: 'error', reqId: msg.reqId, message: e instanceof Error ? e.message : String(e) });
      }
    })();
  });
}

// Auto-start only inside a real dedicated worker (not when imported by tests).
// (module workers have no importScripts, so test for the WorkerGlobalScope constructor.)
if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined') {
  serve(globalThis as unknown as WorkerScope, createCachedBackend({
    makeInner: (complete) => createImporterBackend(undefined, { complete }),
    openStore: openIdbCacheStore,
    log: (line) => console.log(line),
  }));
}
