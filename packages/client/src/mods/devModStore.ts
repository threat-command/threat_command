// The dev store's browser client: `GET /__gen/overlays/status` says whether the server keeps mods, `GET` / `PUT /__gen/mods/<game>.json` read and write
// them (`dev/overlayStorePlugin.ts`). The only fetches here are relative same-origin URLs (the privacy scan allows exactly this file to fetch).

import { serializeModState, parseModStateText } from './modStateIo';
import type { SaveResult, ModStore } from './store';
import type { ModState } from './modState';

export const MODS_ENDPOINT = '/__gen/mods/';
export const MODS_STATUS_ENDPOINT = '/__gen/overlays/status';
export const MODS_WRITE_HEADER = 'X-Gen-Overlay-Write';

export type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ status: number; ok: boolean; text(): Promise<string> }>;

export class DevModStore implements ModStore {
  readonly kind = 'dev' as const;

  constructor(private readonly doFetch: FetchLike = (url, init) => fetch(url, init)) {}

  async available(): Promise<boolean> {
    try {
      const r = await this.doFetch(MODS_STATUS_ENDPOINT);
      if (!r.ok) return false;
      return (JSON.parse(await r.text()) as { mods?: unknown }).mods === true;
    } catch {
      return false;
    }
  }

  async load(game: string): Promise<ModState | null> {
    const r = await this.doFetch(`${MODS_ENDPOINT}${encodeURIComponent(game)}.json`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`the mod store answered ${r.status}`);
    const parsed = parseModStateText(await r.text());
    if (!parsed.ok) throw new Error(`the stored mods for ${game} cannot be read: ${parsed.message}`);
    return parsed.state;
  }

  async save(state: ModState, expectedRev: number): Promise<SaveResult> {
    const next: ModState = { ...state, rev: expectedRev + 1 };
    let r: Awaited<ReturnType<FetchLike>>;
    try {
      r = await this.doFetch(`${MODS_ENDPOINT}${encodeURIComponent(state.game)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', [MODS_WRITE_HEADER]: '1', 'If-Match': String(expectedRev) },
        body: serializeModState(next),
      });
    } catch (e) {
      return { ok: false, reason: 'unavailable', message: e instanceof Error ? e.message : String(e) };
    }
    if (r.ok) return { ok: true, state: next, via: 'dev' };
    const text = await r.text().catch(() => '');
    if (r.status === 409) {
      const parsed = parseModStateText(text);
      return { ok: false, reason: 'conflict', current: parsed.ok ? parsed.state : null };
    }
    return { ok: false, reason: 'refused', message: text === '' ? `the mod store answered ${r.status}` : text };
  }
}
