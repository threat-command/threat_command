// The install worker: runs the full conversion (install/installAll.ts) off the page's thread. It is the only worker that loads the importer for a player's install; the play path
// has its own (no) worker and never imports it. Messages are plain data; the source folder and the target store are structured-cloned descriptions.
import { findBaseDirectory } from '@threat-command/importer';
import type { DetectReport } from '@threat-command/importer';
import { directoryFromInput } from '../data/directory';
import type { DirectoryInput } from '../data/directory';
import { InstallAborted, installAll } from '../install/installAll';
import type { InstallManifestV0 } from '../store/installManifest';
import type { PackLayout } from '../content/contentSet';
import { openTarget } from '../store/target';
import type { StoreTarget } from '../store/target';

export type InstallRequest = {
  t: 'install';
  zh: DirectoryInput;
  base: DirectoryInput | null;
  target: StoreTarget;
  layout: PackLayout;
  installId: string;
  report: Pick<DetectReport, 'profile' | 'edition' | 'language' | 'messages' | 'modArchives'>;
};
export type ToInstallWorker = InstallRequest | { t: 'abort' };
export type FromInstallWorker =
  | { t: 'progress'; phase: string; done: number; total: number }
  | { t: 'done'; manifest: InstallManifestV0 }
  | { t: 'error'; message: string; aborted: boolean };

interface Scope {
  postMessage(m: FromInstallWorker): void;
  addEventListener(type: 'message', l: (ev: { data: ToInstallWorker }) => void): void;
}

export function serveInstall(scope: Scope): void {
  const signal = { aborted: false };
  scope.addEventListener('message', (ev) => {
    const m = ev.data;
    if (m.t === 'abort') { signal.aborted = true; return; }
    void (async () => {
      try {
        const store = await openTarget(m.target);
        const zh = directoryFromInput(m.zh);
        const manifest = await installAll({
          zh, base: m.base ? directoryFromInput(m.base) : await findBaseDirectory(zh), store, installId: m.installId, layout: m.layout, report: m.report, signal,
          progress: (phase, done, total) => scope.postMessage({ t: 'progress', phase, done, total }),
        });
        scope.postMessage({ t: 'done', manifest });
      } catch (e) {
        scope.postMessage({ t: 'error', message: e instanceof Error ? e.message : String(e), aborted: e instanceof InstallAborted });
      }
    })();
  });
}

if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined') serveInstall(globalThis as unknown as Scope);
