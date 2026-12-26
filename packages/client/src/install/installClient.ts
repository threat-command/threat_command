// The page's side of the install worker: starts a conversion, reports progress, can stop it. Imports only types from the importer, so the intake page can show its UI without loading it.
import type { InstallManifestV0 } from '../store/installManifest';
import type { FromInstallWorker, InstallRequest, ToInstallWorker } from '../worker/installWorker';

export interface InstallWorkerLike {
  postMessage(m: ToInstallWorker): void;
  addEventListener(type: 'message', l: (ev: { data: FromInstallWorker }) => void): void;
  addEventListener(type: 'error', l: (ev: { message?: string }) => void): void;
  terminate(): void;
}

export class InstallStopped extends Error {
  constructor() { super('the install was stopped; starting it again continues where it left off'); this.name = 'InstallStopped'; }
}

export interface RunningInstall {
  done: Promise<InstallManifestV0>;
  /** Asks the worker to stop at its next write; `done` rejects with `InstallStopped`. */
  stop(): void;
}

export function startInstall(worker: InstallWorkerLike, request: Omit<InstallRequest, 't'>, onProgress: (phase: string, done: number, total: number) => void): RunningInstall {
  const done = new Promise<InstallManifestV0>((resolve, reject) => {
    worker.addEventListener('message', (ev) => {
      const m = ev.data;
      if (m.t === 'progress') onProgress(m.phase, m.done, m.total);
      else if (m.t === 'done') { worker.terminate(); resolve(m.manifest); }
      else { worker.terminate(); reject(m.aborted ? new InstallStopped() : new Error(m.message)); }
    });
    worker.addEventListener('error', (ev) => { worker.terminate(); reject(new Error(ev.message ?? 'the install worker crashed')); });
    worker.postMessage({ t: 'install', ...request });
  });
  return { done, stop: () => worker.postMessage({ t: 'abort' }) };
}
