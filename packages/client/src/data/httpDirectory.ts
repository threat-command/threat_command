import type { DataDirectory } from '@threat-command/importer';
import { httpByteSource, type FetchFn } from './httpByteSource';
import { SERVER_INSTALL_ENABLED } from './serverInstall';

type Listing = ReadonlyArray<{ name: string; kind: 'file' | 'directory'; size?: number; mtime?: number }>;

/** A DataDirectory over the dev data endpoint (see src/dev/devDataPlugin.ts). */
export function httpDirectory(baseUrl: string, name: string, fetchImpl?: FetchFn): DataDirectory {
  const base = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  const doFetch: FetchFn = fetchImpl ?? ((u, i) => (globalThis as unknown as { fetch: FetchFn }).fetch(u, i));
  let cached: Listing | undefined;

  const list = async (): Promise<Listing> => {
    if (cached) return cached;
    const res = await doFetch(base);
    if (!res.ok) throw new Error(`list ${base}: HTTP ${res.status}`);
    cached = JSON.parse(new TextDecoder().decode(await res.arrayBuffer())) as Listing;
    return cached;
  };
  const child = (n: string): string => base + encodeURIComponent(n);

  return {
    name,
    list,
    async openFile(file) {
      const entry = (await list()).find((e) => e.name === file && e.kind === 'file');
      if (!entry) throw new Error(`no such file in ${base}: ${file}`);
      return httpByteSource(child(file), { fetch: doFetch, ...(entry.size !== undefined ? { size: entry.size } : {}) });
    },
    async openDirectory(dir) {
      const entry = (await list()).find((e) => e.name === dir && e.kind === 'directory');
      if (!entry) throw new Error(`no such directory in ${base}: ${dir}`);
      return httpDirectory(child(dir) + '/', dir, doFetch);
    },
  };
}

/** True when the dev data endpoint answers (only a private build served with GEN_ZH_DATA set does; a public build never asks). */
export async function probeDevData(fetchImpl?: FetchFn): Promise<{ zh: boolean; base: boolean } | null> {
  if (!SERVER_INSTALL_ENABLED) return null; // a public build never asks
  const doFetch: FetchFn = fetchImpl ?? ((u, i) => (globalThis as unknown as { fetch: FetchFn }).fetch(u, i));
  try {
    const res = await doFetch('/__gen/data/status');
    if (!res.ok) return null;
    const j = JSON.parse(new TextDecoder().decode(await res.arrayBuffer())) as { zh?: boolean; base?: boolean };
    return j.zh === true ? { zh: true, base: j.base === true } : null;
  } catch {
    return null; // not JSON (SPA fallback html) or network error: endpoint absent
  }
}
