import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// @threat-command/formats runs in the browser: no fs, no Buffer, no node: imports anywhere under src.
const SRC = join(__dirname, '..', '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));
}

/** Strip comments so prose mentioning "Buffer" or "fs" does not trip the scan. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('@threat-command/formats stays browser-safe', () => {
  const all = files(SRC);

  it('scans the whole source tree, including the new compress and map folders', () => {
    expect(all.length).toBeGreaterThan(30);
    for (const must of ['compress/refpack.ts', 'map/parse.ts', 'map/decompress.ts', 'image/pngRaw.ts', 'testing/mapBuilder.ts']) {
      expect(all.some((f) => f.replaceAll('\\', '/').endsWith(must)), must).toBe(true);
    }
  });

  it('no node: imports, require, Buffer or process in src', () => {
    const offenders: string[] = [];
    for (const f of all) {
      const text = code(readFileSync(f, 'utf8'));
      if (/from\s+['"]node:|from\s+['"](fs|path|zlib|stream|crypto)['"]|\brequire\s*\(|\bBuffer\b|\bprocess\.|__dirname/.test(text)) offenders.push(f.slice(SRC.length + 1));
    }
    expect(offenders).toEqual([]);
  });
});
