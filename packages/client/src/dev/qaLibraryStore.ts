// DEV-ONLY QA seam (`?qa-library=http`): a ContentStore over the dev server's /__gen/qa-library/ endpoint (qaLibraryPlugin.ts), standing in for "a folder the player picked".
// The native folder picker is an OS dialog that automation cannot drive, and Brave (the agent browser) has no showDirectoryPicker at all. This is NOT part of the shipped game:
// it is loaded by a dynamic import guarded by `import.meta.env.DEV` (store/target.ts) and the production build contains neither it nor its server half.
import { ReadOnlyStoreError } from '../store/contentStore';
import type { ContentStore, StoreEntry } from '../store/contentStore';

export function qaHttpStore(base: string): ContentStore {
  const url = (path: string): string => `${base}${path.split('/').map(encodeURIComponent).join('/')}`;
  return {
    kind: 'folder',
    writable: true,
    label: 'QA folder',
    async read(path) {
      const r = await fetch(url(path));
      return r.status === 404 ? null : r.ok ? new Uint8Array(await r.arrayBuffer()) : Promise.reject(new Error(`qa-library read ${path}: HTTP ${r.status}`));
    },
    async blob(path) {
      const r = await fetch(url(path));
      return r.status === 404 ? null : r.ok ? r.blob() : Promise.reject(new Error(`qa-library blob ${path}: HTTP ${r.status}`));
    },
    async size(path) {
      const r = await fetch(url(path), { method: 'HEAD' });
      return r.status === 404 ? null : r.ok ? Number(r.headers.get('content-length') ?? 0) : Promise.reject(new Error(`qa-library size ${path}: HTTP ${r.status}`));
    },
    async write(path, bytes) {
      const r = await fetch(url(path), { method: 'PUT', body: bytes as BodyInit, headers: { 'x-gen-qa-library-write': '1' } });
      if (!r.ok) throw new Error(`qa-library write ${path}: HTTP ${r.status}`);
    },
    async list(dir) {
      const r = await fetch(`${url(dir)}${dir === '' ? '' : '/'}?list=1`);
      return r.ok ? ((await r.json()) as StoreEntry[]) : [];
    },
    async remove(path) {
      const r = await fetch(url(path), { method: 'DELETE', headers: { 'x-gen-qa-library-write': '1' } });
      if (!r.ok && r.status !== 404) throw new ReadOnlyStoreError(`qa-library remove ${path}: HTTP ${r.status}`);
    },
  };
}
