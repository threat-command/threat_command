// Pack readers. A PackSource gives read access to the files of ONE pack by pack-relative path.
import type { PackSource } from './schema';
import { isSafePackPath } from './validate';

export class PackPathError extends Error {
  constructor(readonly path: string, reason: string) {
    super(`bad pack path "${path}": ${reason}`);
    this.name = 'PackPathError';
  }
}
export class PackNotFoundError extends Error {
  constructor(readonly path: string) {
    super(`pack file not found: ${path}`);
    this.name = 'PackNotFoundError';
  }
}

function assertSafe(path: string): void {
  if (!isSafePackPath(path)) throw new PackPathError(path, 'must be relative, use "/" and contain no "." or ".." segments');
}

/**
 * Resolves `ref` (as written in a file, e.g. a glTF URI '../textures/a.png') against the
 * directory of `fromFile` (a pack path, e.g. 'models/a.glb'). Returns the pack path, or
 * null when the reference leaves the pack root or is absolute / has a scheme.
 */
export function resolvePackPath(fromFile: string, ref: string): string | null {
  if (ref.startsWith('/') || ref.includes('\\') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(ref)) return null;
  const stack = fromFile.split('/').slice(0, -1);
  for (const seg of ref.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (stack.length === 0) return null;
      stack.pop();
    } else stack.push(seg);
  }
  const out = stack.join('/');
  return isSafePackPath(out) ? out : null;
}

export class MemoryPackSource implements PackSource {
  private readonly files = new Map<string, Uint8Array>();

  constructor(entries?: Iterable<readonly [string, Uint8Array | ArrayBuffer]> | Record<string, Uint8Array | ArrayBuffer>) {
    if (!entries) return;
    const it = Symbol.iterator in entries ? (entries as Iterable<readonly [string, Uint8Array | ArrayBuffer]>) : Object.entries(entries);
    for (const [path, data] of it) this.set(path, data);
  }

  set(path: string, data: Uint8Array | ArrayBuffer): void {
    assertSafe(path);
    this.files.set(path, data instanceof Uint8Array ? data : new Uint8Array(data));
  }

  paths(): string[] { return [...this.files.keys()].sort(); }

  async read(path: string): Promise<Uint8Array> {
    assertSafe(path);
    const data = this.files.get(path);
    if (!data) throw new PackNotFoundError(path);
    return data;
  }

  async has(path: string): Promise<boolean> {
    assertSafe(path);
    return this.files.has(path);
  }
}

export type FetchLike = (input: string, init?: { method?: string }) => Promise<{
  ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer>;
}>;

/** Reads a pack served over HTTP at `baseUrl` (files at `<baseUrl>/<path>`). */
export class HttpPackSource implements PackSource {
  private readonly base: string;
  constructor(baseUrl: string, private readonly fetchImpl: FetchLike = (u, i) => (globalThis as unknown as { fetch: FetchLike }).fetch(u, i)) {
    this.base = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  }

  private url(path: string): string {
    assertSafe(path);
    return this.base + path.split('/').map(encodeURIComponent).join('/');
  }

  async read(path: string): Promise<Uint8Array> {
    const res = await this.fetchImpl(this.url(path));
    if (res.status === 404) throw new PackNotFoundError(path);
    if (!res.ok) throw new Error(`pack read ${path}: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async has(path: string): Promise<boolean> {
    const res = await this.fetchImpl(this.url(path), { method: 'HEAD' });
    if (res.status === 404) return false;
    if (!res.ok) throw new Error(`pack has ${path}: HTTP ${res.status}`);
    return true;
  }
}
