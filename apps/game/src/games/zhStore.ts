// Starting Zero Hour from the player's stored install (docs/plans/two-paths.md 3.2 and 5.1): look at the library; if the install is there and readable, hand it over; if not, show Manage
// (a folder that needs one click, nothing installed, storage unavailable) or the intake until there is one. Everything here is the page's own UI; nothing loads the importer except the
// intake when the player actually adds a copy.
import { bootGate } from '../boot/bootGate';
import { mountIntake } from '../intake/intake';
import { mountManage } from '../intake/manage';
import { inspectLibrary } from '../intake/library';
import { probeDevData } from '@threat-command/client/data/httpDirectory';
import { devDataBase } from '@threat-command/client/data/serverInstall';
import type { LibraryState } from '../intake/library';

export type Installed = Extract<LibraryState, { kind: 'installed' }>;

/** Dev server only: the dev data endpoint as an install source, when it answers. A production build never asks. */
async function devSource(): Promise<{ zh: import('@threat-command/client/data/directory').DirectoryInput; base: import('@threat-command/client/data/directory').DirectoryInput | null; label: string } | null> {
  if (!import.meta.env.DEV) return null;
  const probe = await probeDevData().catch(() => null);
  if (probe === null) return null;
  return { zh: { kind: 'http', baseUrl: devDataBase(location.origin, 'zh') }, base: probe.base ? { kind: 'http', baseUrl: devDataBase(location.origin, 'base') } : null, label: 'Dev data (GEN_ZH_DATA)' };
}

/** Resolves with an installed library, showing Manage and the intake as long as there is none. `toDoor` leaves for the front door. */
export function resolveInstalled(parent: HTMLElement, first: LibraryState, toDoor: () => void): Promise<Installed> {
  return new Promise((resolve) => {
    const intake = (opts: { note?: string; backup?: File; source?: { zh: import('@threat-command/client/data/directory').DirectoryInput; label: string } }): void => {
      bootGate.shellVisible(); // a page of the app's own is about to be on screen: the boot splash goes
      void devSource().then((devSource) => mountIntake({
        parent, ...opts, ...(devSource === null ? {} : { devSource }), onInstalled: resolve,
        onCancel: () => { void inspectLibrary().then(manage); },
      }));
    };
    const manage = (state: LibraryState): void => {
      if (state.kind === 'installed') { resolve(state); return; }
      bootGate.shellVisible();
      mountManage({ parent, state, onPlay: resolve, onIntake: intake, onClose: toDoor });
    };
    // nothing installed and nothing to ask: go straight to the intake, the screen the card's Play opens
    if (first.kind === 'none') intake({});
    else manage(first);
  });
}
