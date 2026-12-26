// `assets:fetch` from a hosted game: the base is the content directory the game itself reads (`index.json` and `c/<sha256>`, docs/formats/content-index.md),
// so one hosted copy serves players and developers. Every file is checked against its SHA-256 before it gets its name, `index.json` is written
// last, and a re-run downloads only what is missing.
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validateContentIndex } from '@threat-command/packs';
import type { ContentIndexV0 } from '@threat-command/packs';
import { LICENSE_FILE, RELEASE_INDEX, sha256File } from './common';
import { ArchiveIntegrityError, ReleaseError, download, fileSize } from './fetch';
import type { FetchResult } from './fetch';

const PARALLEL = 8;

export interface ContentFetch {
  /** A normalised base URL (ends with `/`). */
  base: string;
  /** The bytes of `<base>index.json`, already downloaded. */
  indexText: string;
  dest: string;
  cache: string;
  fetch: typeof fetch;
  log: (line: string) => void;
}

export async function fetchContent(opts: ContentFetch): Promise<FetchResult> {
  const { base, dest, cache, log, indexText } = opts;
  const v = validateContentIndex(JSON.parse(indexText));
  if (!v.ok || v.value === undefined) throw new ReleaseError(`${base}${RELEASE_INDEX} is not a valid content index`);
  const index: ContentIndexV0 = v.value;
  const blobs = new Map<string, number>();
  for (const files of Object.values(index.packs)) for (const f of Object.values(files)) blobs.set(f.hash, f.size);

  await mkdir(join(dest, 'c'), { recursive: true });
  await mkdir(cache, { recursive: true });
  const missing: [string, number][] = [];
  const present: string[] = [];
  // A blob only gets its name after its hash was checked, so name and size are enough to skip it.
  for (const [hash, size] of blobs) {
    if ((await fileSize(join(dest, 'c', hash))) === size) present.push(hash);
    else missing.push([hash, size]);
  }
  const bytes = missing.reduce((a, [, s]) => a + s, 0);
  log(`content ${index.game} ${index.version}: ${blobs.size} files, ${missing.length} to download (${(bytes / 1e9).toFixed(2)} GB)`);

  let next = 0;
  let done = 0;
  let failed = false;
  const worker = async (): Promise<void> => {
    while (!failed && next < missing.length) {
      const [hash, size] = missing[next++] as [string, number];
      const part = join(cache, `${hash}.part`);
      try {
        await download(new URL(`c/${hash}`, base).href, part, size, opts.fetch, log);
        const got = (await fileSize(part)) === size ? (await sha256File(part)).sha256 : null;
        if (got !== hash) {
          await rm(part, { force: true });
          throw new ArchiveIntegrityError(`c/${hash}: the download does not match its SHA-256 and size. It was discarded.`);
        }
        await rename(part, join(dest, 'c', hash));
      } catch (e) {
        failed = true;
        throw e;
      }
      if (++done % 500 === 0) log(`  ${done} of ${missing.length}`);
    }
  };
  // Every worker stops before the failure is reported, so nothing writes after this function returns.
  const results = await Promise.allSettled(Array.from({ length: PARALLEL }, worker));
  const bad = results.find((r) => r.status === 'rejected');
  if (bad !== undefined) throw (bad as PromiseRejectedResult).reason;

  const license = await opts.fetch(new URL(LICENSE_FILE, base).href, { cache: 'no-store' });
  if (license.ok) await writeFile(join(dest, LICENSE_FILE), Buffer.from(await license.arrayBuffer()));
  else log(`  ${LICENSE_FILE}: HTTP ${license.status}, not saved (the licence is in the repository)`);

  const tmp = join(dest, `${RELEASE_INDEX}.part`);
  await writeFile(tmp, indexText);
  await rename(tmp, join(dest, RELEASE_INDEX));
  log(`${dest}: ${blobs.size} files present, content ${index.version}`);
  return { version: index.version, applied: [], skipped: present, blobs: missing.length };
}
