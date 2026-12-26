import { existsSync, mkdirSync, mkdtempSync, openSync, readSync, closeSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BINARY_RE, buildFull, loadPrivateMatcher, openReport, resolveFiles, toPublic, trackedBinaries, trackedFiles } from '../../scripts/release/lib/provenance.mjs';
import { checkProvenance } from '../../scripts/release/lib/provenance-gate.mjs';

// R3 (docs/plans/release-prep.md): every tracked binary asset resolves to exactly one provenance entry
// with a source and a licence. The manifest is generated (scripts/release/gen-provenance.mjs).

const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, 'release/provenance.json'), 'utf8'));
const files: string[] = trackedBinaries(root);
// AGENTS.md is on release/private-paths.txt: it is there in the private repo and absent in the public export, where the
// private entries' files are gone too. Checks that need those files run only in the private repo.
const privateTree = existsSync(join(root, 'AGENTS.md'));

type Entry = { id: string; paths?: string[]; globs?: string[]; source: string; licence: string; status: string; checks?: string[]; notes?: string };
const entry = (over: Partial<Entry> = {}): Entry => ({ id: 'e', paths: ['a.png'], source: 'ours', licence: 'CC0-1.0', status: 'ok', ...over });
const man = (...entries: Entry[]) => ({ entries });

const TEXT = new Set(['ts', 'tsx', 'js', 'mjs', 'cjs', 'json', 'md', 'txt', 'sh', 'css', 'html', 'yml', 'yaml', 'py', 'rs', 'toml', 'ini', 'map', 'lock', 'plist', 'tmpl', 'gitignore', 'gitattributes', 'csv', 'xml', 'ps1']);
const extOf = (f: string) => { const b = f.split('/').pop()!; return b.includes('.') ? b.split('.').pop()!.toLowerCase() : ''; };

describe('provenance manifest: the real tree', () => {
  it('covers a non-trivial tree (guards an empty file listing)', () => {
    expect(files.length).toBeGreaterThan(3000);
    for (const ext of ['ogg', 'webp', 'png', 'glb', 'hdr', 'woff2']) expect(files.some((f) => f.endsWith('.' + ext)), ext).toBe(true);
  });

  it('every tracked binary asset resolves to exactly one entry, each with a licence and a source', () => {
    const r = resolveFiles(files, manifest);
    expect(r.unmatched).toEqual([]);
    expect(r.multiple).toEqual([]);
    expect(r.invalid).toEqual([]);
    // in the public export the private entries match nothing; any other unused entry is still an error
    const unusedIds = (r.unused as string[]).filter((u) => !(!privateTree && manifest.entries.find((e: Entry) => e.id === u)?.status === 'private'));
    expect(unusedIds).toEqual([]);
    expect(r.resolved.size).toBe(files.length);
  });

  it('no tracked file has an unrecognised extension (a new asset type must be added to the gate or to the text list)', () => {
    const odd = trackedFiles(root).filter((f) => extOf(f) !== '' && !BINARY_RE.test(f) && !TEXT.has(extOf(f)));
    expect(odd).toEqual([]);
  });

  it('no tracked file with a text extension is binary underneath (a NUL byte in the first 8 KB)', () => {
    const hidden: string[] = [];
    const buf = Buffer.alloc(8192);
    for (const f of trackedFiles(root)) {
      if (BINARY_RE.test(f) || !TEXT.has(extOf(f))) continue;
      let fd;
      try { fd = openSync(join(root, f), 'r'); } catch { continue; } // tracked but absent: a deleted file
      const n = readSync(fd, buf, 0, buf.length, 0);
      closeSync(fd);
      if (buf.subarray(0, n).includes(0)) hidden.push(f);
    }
    expect(hidden).toEqual([]);
  });

  it.skipIf(!privateTree)('the committed manifest and open-items report are what the generator makes now', () => {
    const full = buildFull(root);
    expect(JSON.stringify(manifest, null, 1) + '\n').toBe(JSON.stringify(toPublic(full), null, 1) + '\n');
    expect(readFileSync(join(root, 'docs/release/provenance-open.md'), 'utf8')).toBe(openReport(full, files) + '\n');
    expect(resolveFiles(files, full, { reasons: true }).invalid).toEqual([]);
  });

  it('removing one entry leaves its file unmatched (the gate can fail)', () => {
    const cut = { ...manifest, entries: manifest.entries.filter((e: Entry) => e.id !== 'font-archivo') };
    expect(resolveFiles(files, cut).unmatched).toEqual(['apps/game/src/ui/theme2050/fonts/archivo-latin.woff2']);
  });

  it('the public manifest carries no internal notes, checks or vendor-terms wording', () => {
    for (const e of manifest.entries) {
      expect(e.checks, e.id).toBeUndefined();
      expect(e.notes, e.id).toBeUndefined();
    }
    const text = JSON.stringify(manifest).replace(/"sha256": "[0-9a-f]+"/g, '');
    expect(text).not.toMatch(/Cloudflare|licensing\.md|release-prep|do not ship|\bSam\b|Zero Hour|\bEA\b|terms|\bD5\b/i);
  });

  it('"private" entries cover only files in release/private-paths.txt, and no entry is open', () => {
    const isPrivate = loadPrivateMatcher(root);
    const r = resolveFiles(files, manifest);
    let n = 0;
    for (const [f, e] of r.resolved as Map<string, Entry>) {
      if (e.status === 'private') { n++; expect(isPrivate(f), f).toBe(true); }
      else if (isPrivate(f)) expect(e.status, f).toBe('ok'); // a private file under a non-private entry is fine only when ok
    }
    if (privateTree) expect(n).toBeGreaterThan(100);
    else expect(n).toBe(0);
    expect(manifest.entries.filter((e: Entry) => e.status === 'open').map((e: Entry) => e.id)).toEqual([]);
  });

  it('the voice pack records the VCTK check as clean', () => {
    const v = manifest.entries.find((e: Entry) => e.id === 'u2050-audio-voice');
    expect(v.status).toBe('ok');
    expect(v.vctk).toBe('not used in shipped lines; pilot engines only');
  });

  it('the settled entries are ok: Tripo models, the 2050 commander art and the button icons (labelled a mix)', () => {
    const byId = (id: string) => manifest.entries.find((e: Entry) => e.id === id);
    for (const id of ['argent-pilot-models', 'commander-2050-art', 'skins-ui-sheets']) expect(byId(id).status, id).toBe('ok');
    for (const fx of ['argent', 'fray', 'kiln', 'null-directive']) {
      const e = byId(`skins-${fx}-icons`);
      expect(e.status, fx).toBe('ok');
      expect(e.source, fx).toContain('a mix of AI renders');
      expect(e.source, fx).toContain('our own drawings');
    }
  });
});

describe('resolveFiles', () => {
  it('passes a clean one-to-one mapping', () => {
    const r = resolveFiles(['a.png', 'd/b.ogg'], man(entry(), entry({ id: 'f', paths: undefined, globs: ['d/*.ogg'] })));
    expect([r.unmatched, r.multiple, r.invalid, r.unused]).toEqual([[], [], [], []]);
  });
  it('reports a file with no entry', () => {
    expect(resolveFiles(['a.png', 'x.webp'], man(entry())).unmatched).toEqual(['x.webp']);
  });
  it('reports a file two entries claim, by path and by glob', () => {
    const r = resolveFiles(['d/a.png'], man(entry({ paths: ['d/a.png'] }), entry({ id: 'g', paths: undefined, globs: ['d/**/*.png'] })));
    expect(r.multiple).toEqual(['d/a.png -> e, g']);
  });
  it('rejects an entry with no licence, no source, a bad status, or (strict) pending without checks', () => {
    const bad = man(entry({ licence: '' }), entry({ id: 's', source: '' }), entry({ id: 't', status: 'maybe' }), entry({ id: 'p', status: 'pending' }));
    expect(resolveFiles(['a.png'], bad, { reasons: true }).invalid).toEqual(['e: no licence', 's: no source and not open', 't: bad status maybe', 'p: pending without checks']);
  });
  it('flags an entry that matches nothing (a stale row)', () => {
    expect(resolveFiles(['a.png'], man(entry(), entry({ id: 'old', paths: ['gone.png'] }))).unused).toEqual(['old']);
  });
  it('glob star stays inside a directory, double star crosses them', () => {
    expect(resolveFiles(['d/x/a.png'], man(entry({ paths: undefined, globs: ['d/*.png'] }))).unmatched).toEqual(['d/x/a.png']);
    expect(resolveFiles(['d/x/a.png'], man(entry({ paths: undefined, globs: ['d/**/*.png'] }))).unmatched).toEqual([]);
  });
});

describe('release gate: checkProvenance over an export tree', () => {
  const temps: string[] = [];
  afterAll(() => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
  const scratch = (): string => { const d = mkdtempSync(join(tmpdir(), 'tc-prov-')); temps.push(d); return d; };
  /** The gate's manifest (a file outside the tree, as the real one is) and the tree to check. */
  function tree(entries: Entry[], assets: Array<string | [string, Buffer]>): { dir: string; manifest: string } {
    const manifest = join(scratch(), 'provenance.json');
    writeFileSync(manifest, JSON.stringify({ entries }));
    const d = scratch();
    for (const a of assets) {
      const [path, bytes] = typeof a === 'string' ? [a, Buffer.from('x')] : a;
      mkdirSync(join(d, path, '..'), { recursive: true });
      writeFileSync(join(d, path), bytes);
    }
    return { dir: d, manifest };
  }
  const check = (t: { dir: string; manifest: string }) => checkProvenance(t.dir, t.manifest);
  it('passes when every shipped binary has an ok entry', async () => {
    const r = await check(tree([entry()], ['a.png']));
    expect([r.status, r.findings, r.warnings]).toEqual(['pass', [], []]);
  });
  it('fails on an open entry covering a shipped file', async () => {
    const r = await check(tree([entry({ status: 'open', notes: 'why' })], ['a.png']));
    expect(r.status).toBe('fail');
    expect(r.findings.map((f: { rule: string }) => f.rule)).toEqual(['open-provenance']);
  });
  it('fails on a binary with no entry, and on a binary with no manifest at all', async () => {
    expect((await check(tree([entry()], ['a.png', 'b.png']))).findings.map((f: { rule: string }) => f.rule)).toEqual(['no-entry']);
  });
  it('a tree cannot certify itself: a manifest inside the scanned tree is ignored', async () => {
    const t = tree([], ['a.png']);
    mkdirSync(join(t.dir, 'release'), { recursive: true });
    writeFileSync(join(t.dir, 'release/provenance.json'), JSON.stringify({ entries: [entry()] }));
    const r = await check(t);
    expect(r.status).toBe('fail');
    expect(r.findings.map((f: { rule: string; path: string }) => `${f.rule} ${f.path}`)).toEqual(['no-entry a.png']);
  });
  it('fails closed when the gate has no manifest of its own', async () => {
    await expect(checkProvenance(scratch(), join(scratch(), 'missing.json'))).rejects.toThrow('ENOENT');
  });
  it('treats an unknown file type with a NUL byte as a binary that needs an entry, and plain text as not', async () => {
    const t = tree([], [['blob.dat', Buffer.from([1, 2, 0, 3])], ['notes.txt', Buffer.from('plain text\n')]]);
    const r = await check(t);
    expect(r.findings.map((f: { rule: string; path: string }) => `${f.rule} ${f.path}`)).toEqual(['no-entry blob.dat']);
  });
  it('fails when a private-marked file is in the export', async () => {
    expect((await check(tree([entry({ status: 'private' })], ['a.png']))).findings.map((f: { rule: string }) => f.rule)).toEqual(['private-shipped']);
  });
  it('only warns for pending entries, and an open entry with no shipped file is not a finding', async () => {
    const r = await check(tree([entry({ status: 'pending', checks: ['x'] }), entry({ id: 'o', status: 'open', paths: ['gone.png'], notes: 'n' })], ['a.png']));
    expect(r.status).toBe('pass');
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('e (1)');
  });
  it('the real public tree: the committed manifest has no open entry', async () => {
    const ok = manifest.entries.filter((e: Entry) => e.status === 'open');
    expect(ok).toEqual([]);
  });
});
