import type { ContentStore } from './contentStore';
import { acquireLock } from './lock';

export const MAX_REPLAYS = 20;
export const MAX_REPLAY_BYTES = 32 * 1024 * 1024;
const DIR = 'replays';
const INDEX = `${DIR}/library.json`;
const enc = new TextEncoder();
const dec = new TextDecoder();

interface ReplayKey { readonly id: string; readonly finishedAt: string }
export interface CompletedMatch<T, S> { entry: T; summary: S; replayId: string | null }
interface Indexed<T, S> { entry: T; summary: S; bytes: number }
const safeId = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(id);
const file = (id: string): string => `${DIR}/${id}.json`;

/** Whole record files, with the index published last. Unindexed files from interrupted writes are reclaimed on the next write. */
export class ReplayLibrary<T extends ReplayKey, S> {
  private writes: Promise<unknown> = Promise.resolve();

  constructor(readonly store: ContentStore, private readonly owner: string, private readonly limits = { count: MAX_REPLAYS, bytes: MAX_REPLAY_BYTES }) {}

  private async index(): Promise<Indexed<T, S>[]> {
    const bytes = await this.store.read(INDEX);
    if (bytes === null) return [];
    try {
      const doc = JSON.parse(dec.decode(bytes)) as { schema?: unknown; records?: Indexed<T, S>[] };
      if (doc.schema !== 'gen.replay-library/0' || !Array.isArray(doc.records) || !doc.records.every((r) =>
        safeId(r?.entry?.id) && typeof r.entry.finishedAt === 'string' && r.summary !== undefined && Number.isSafeInteger(r.bytes) && r.bytes >= 0)) throw new Error();
      return doc.records;
    } catch { throw new Error('The replay library index cannot be read.'); }
  }

  async list(): Promise<T[]> { return (await this.index()).filter((r) => r.bytes > 0).map((r) => r.entry); }

  async completed(): Promise<CompletedMatch<T, S>[]> {
    return (await this.index()).map(({ entry, summary, bytes }) => ({ entry, summary, replayId: bytes === 0 ? null : entry.id }));
  }

  async read(id: string): Promise<unknown | null> {
    if (!safeId(id)) return null;
    const indexed = (await this.index()).find((r) => r.entry.id === id);
    if (indexed === undefined || indexed.bytes === 0) return null;
    const size = await this.store.size(file(id));
    if (size === null || size !== indexed.bytes || size > this.limits.bytes) throw new Error('This replay is missing or damaged.');
    const bytes = await this.store.read(file(id));
    if (bytes === null || bytes.byteLength !== size) throw new Error('This replay is missing or damaged.');
    try { return JSON.parse(dec.decode(bytes)) as unknown; }
    catch { throw new Error('This replay is damaged and cannot be opened.'); }
  }

  write(entry: T, summary: S, record: unknown): Promise<void> {
    const write = this.writes.then(() => this.writeOne(entry, summary, record));
    this.writes = write.catch(() => undefined);
    return write;
  }

  private async writeOne(entry: T, summary: S, record: unknown): Promise<void> {
    if (!safeId(entry.id)) throw new Error('Invalid replay id.');
    const got = await acquireLock(this.store, this.owner);
    if (!got.ok) throw new Error('The match library is in use by another window.');
    try {
      const old = await this.index();
      if (old.some((r) => r.entry.id === entry.id)) return; // the first completed recording is immutable
      const data = enc.encode(JSON.stringify(record));
      const oversize = data.byteLength > this.limits.bytes;
      const sorted = [{ entry, summary, bytes: oversize ? 0 : data.byteLength }, ...old].sort((a, b) => b.entry.finishedAt.localeCompare(a.entry.finishedAt));
      let left = this.limits.bytes;
      let count = 0;
      const kept = sorted.map((row) => {
        if (row.bytes === 0) return row;
        if (count >= this.limits.count || row.bytes > left) { left = 0; return { ...row, bytes: 0 }; }
        count++;
        left -= row.bytes;
        return row;
      });
      const ids = new Set(kept.filter((r) => r.bytes > 0).map((r) => r.entry.id));
      const oldNames = new Set(old.filter((r) => r.bytes > 0).map((r) => `${r.entry.id}.json`));
      const known = (name: string): boolean => name !== 'library.json' && name.endsWith('.json') && safeId(name.slice(0, -5));
      for (const e of await this.store.list(DIR)) if (e.kind === 'file' && known(e.name) && !oldNames.has(e.name)) await this.store.remove(`${DIR}/${e.name}`);
      if (ids.has(entry.id)) await this.store.write(file(entry.id), data);
      await this.store.write(INDEX, enc.encode(JSON.stringify({ schema: 'gen.replay-library/0', records: kept })));
      for (const r of old) if (r.bytes > 0 && !ids.has(r.entry.id)) await this.store.remove(file(r.entry.id));
      if (oversize) throw new Error('This replay is too large for the replay library.');
    } finally { await got.lock.release(); }
  }
}
