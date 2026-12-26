// Where Zero Hour's data comes from in this browser (the "play from this server's install" bypass). Two sources exist: the player's own install in the browser's store (the intake)
// and the server's install, read through the read-only dev data endpoint (`/__gen/data/`, GEN_ZH_DATA). `?dev-data=1` always meant the second; this remembers the choice per browser
// so no URL parameter is needed. Pure functions over a query string and a storage, shared by the front door, the game and the mod app. Nothing here writes to the install.

import { SERVER_INSTALL_ENABLED } from '@threat-command/client/data/serverInstall';

/** `server`: the server's install through the dev data endpoint. `own`: the install in this browser, even where the server has one. */
export type ZhData = 'server' | 'own';

export const DATA_KEY = 'gen.data.source';
/** The key this choice was first stored under (it named the game). Read once and moved to DATA_KEY so a stored choice survives the rename; the only `zh.` literal this file keeps. */
const LEGACY_DATA_KEY = 'gen.zh.data';

/** The remembered choice, or null (nothing stored, an unknown value, or storage blocked: the page works without it). */
export function zhDataChoice(storage?: Pick<Storage, 'getItem'> & Partial<Pick<Storage, 'setItem' | 'removeItem'>>): ZhData | null {
  try {
    const s = storage ?? localStorage;
    const v = s.getItem(DATA_KEY);
    if (v === 'server' || v === 'own') return v;
    const old = s.getItem(LEGACY_DATA_KEY);
    if (old !== 'server' && old !== 'own') return null;
    try { s.setItem?.(DATA_KEY, old); s.removeItem?.(LEGACY_DATA_KEY); } catch { /* the choice still reads */ }
    return old;
  } catch { return null; }
}

/** Remember a choice, or forget it with null (back to the default: the server's install is used when it answers). */
export function setZhDataChoice(choice: ZhData | null, storage?: Pick<Storage, 'setItem' | 'removeItem'>): void {
  try {
    const s = storage ?? localStorage;
    if (choice === null) { s.removeItem(DATA_KEY); s.removeItem(LEGACY_DATA_KEY); } else s.setItem(DATA_KEY, choice);
  } catch { /* not persisted */ }
}

/**
 * Should Zero Hour read the server's install? `?data=store` says no and `?dev-data=1` says yes, whatever was remembered (QA links keep meaning what they say). Otherwise a remembered
 * `own` says no, and anything else says yes exactly when the endpoint answered (`probed`), as a Zero Hour start has done since the probe was added.
 */
export function useServerData(params: URLSearchParams, probed: boolean, choice: ZhData | null): boolean {
  if (!SERVER_INSTALL_ENABLED) return false; // a public build has no server install, whatever the URL or the remembered choice says
  if (params.get('data') === 'store') return false;
  if (params.get('dev-data') === '1') return true;
  return choice !== 'own' && probed;
}

/** True when the page may skip the probe: a start that cannot use the server's install anyway makes no request for it. */
export const skipsServerData = (params: URLSearchParams, choice: ZhData | null): boolean =>
  params.get('data') === 'store' || (params.get('dev-data') !== '1' && choice === 'own');
