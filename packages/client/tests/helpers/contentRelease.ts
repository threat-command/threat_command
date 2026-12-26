// A synthetic content release for the downloader tests: files by name, the index that describes them, and a fake server that answers `fetch` from them and records every request.
import { createHash } from 'node:crypto';
import type { ContentGroupV0, ContentIndexV0 } from '@threat-command/packs';
import type { FetchLike } from '../../src/content/download';

export const sha = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');
export const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

export interface ReleaseSpec {
  version: string;
  engine?: string;
  /** "pack:path" -> text content */
  files: Record<string, string>;
  /** group id -> refs (a missing list means the group holds every file whose path starts with the group's unit name) */
  groups: Record<string, { kind: 'core' | 'unit' | 'closeup' | 'audio'; files: string[] }>;
  units?: Record<string, { pack: string; group: string }>;
}

export function makeIndex(spec: ReleaseSpec): ContentIndexV0 {
  const packs: ContentIndexV0['packs'] = {};
  const sizes = new Map<string, number>();
  for (const [ref, text] of Object.entries(spec.files)) {
    const i = ref.indexOf(':');
    const pack = ref.slice(0, i);
    const path = ref.slice(i + 1);
    const bytes = enc(text);
    (packs[pack] ??= {})[path] = { hash: sha(bytes), size: bytes.length };
    sizes.set(ref, bytes.length);
  }
  const groups: Record<string, ContentGroupV0> = {};
  for (const [id, g] of Object.entries(spec.groups)) {
    const distinct = new Map<string, number>();
    for (const ref of g.files) { const i = ref.indexOf(':'); distinct.set(packs[ref.slice(0, i)]?.[ref.slice(i + 1)]?.hash ?? '', sizes.get(ref) ?? 0); }
    groups[id] = { kind: g.kind, bytes: [...distinct.values()].reduce((a, b) => a + b, 0), files: g.files };
  }
  return { schema: 'gen.content-index/0', game: 'test', version: spec.version, engine: spec.engine ?? '0.1', packs, groups, units: spec.units ?? {} };
}

export interface FakeServer {
  fetch: FetchLike;
  /** Every URL asked for, in order. */
  urls: string[];
  /** The `c/<hash>` requests only. */
  blobRequests(): string[];
  /** Publishes a release: its index at index.json and its files at c/<hash>. */
  publish(spec: ReleaseSpec): void;
  /** Corrupts what one hash serves (the integrity test). */
  corrupt(hash: string): void;
  /** Requests in flight right now and the most there ever were. */
  inflight: { now: number; max: number };
  /** When set, each blob request waits this long (ms) so concurrency is observable. */
  latency: number;
  /** When true every request fails (the network is down). */
  offline: boolean;
}

export function fakeServer(base = 'http://game.test/__gen/content/'): FakeServer {
  const blobs = new Map<string, Uint8Array>();
  let index = '';
  const bad = new Set<string>();
  const srv: FakeServer = {
    urls: [], inflight: { now: 0, max: 0 }, latency: 0, offline: false,
    blobRequests() { return this.urls.filter((u) => u.includes('/c/')); },
    publish(spec) {
      for (const [, text] of Object.entries(spec.files)) blobs.set(sha(enc(text)), enc(text));
      index = JSON.stringify(makeIndex(spec));
    },
    corrupt(hash) { bad.add(hash); },
    fetch: async (url) => {
      srv.urls.push(url);
      if (srv.offline) throw new TypeError('Failed to fetch');
      const ok = (body: Uint8Array | string): ReturnType<FetchLike> => {
        const bytes = typeof body === 'string' ? enc(body) : body;
        return Promise.resolve({ ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, text: async () => new TextDecoder().decode(bytes) });
      };
      if (url === `${base}index.json`) return ok(index);
      const m = url.startsWith(`${base}c/`) ? url.slice(`${base}c/`.length) : null;
      if (m !== null && blobs.has(m)) {
        srv.inflight.now++;
        srv.inflight.max = Math.max(srv.inflight.max, srv.inflight.now);
        if (srv.latency > 0) await new Promise((r) => setTimeout(r, srv.latency));
        srv.inflight.now--;
        return ok(bad.has(m) ? enc('corrupted') : (blobs.get(m) as Uint8Array));
      }
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0), text: async () => '' };
    },
  };
  return srv;
}

/** Two units and a core: u1 (3 files), u2 (2 files), core (2 files), a shared texture used by both units. */
export function baseRelease(version = '1'): ReleaseSpec {
  const files = {
    'p:pack.json': '{"id":"p"}', 'p:bindings.json': '{"schema":"gen.skin-bindings/0","bindings":{}}',
    'p:models/u1.glb': 'model-u1-'.repeat(100), 'p:visual-states/u1.json': '{"id":"u1"}', 'p:textures/shared.ktx2': 'shared-texture-'.repeat(200),
    'p:models/u2.glb': 'model-u2-'.repeat(100), 'p:visual-states/u2.json': '{"id":"u2"}',
  };
  return {
    version, files,
    groups: {
      core: { kind: 'core', files: ['p:pack.json', 'p:bindings.json'] },
      'unit:u1': { kind: 'unit', files: ['p:models/u1.glb', 'p:visual-states/u1.json', 'p:textures/shared.ktx2'] },
      'unit:u2': { kind: 'unit', files: ['p:models/u2.glb', 'p:visual-states/u2.json', 'p:textures/shared.ktx2'] },
    },
    units: { u1: { pack: 'p', group: 'unit:u1' }, u2: { pack: 'p', group: 'unit:u2' } },
  };
}
