// release/trial-export.mjs must fail when a private marker is hidden behind a NUL byte, sits in a path name, or arrives through a tracked symlink.
// Each test builds a throwaway git repo in a temp folder and runs the real export over it.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

type Result = { copied: number; skipped: number; hits: string[]; problems: string[] };
const modPath = fileURLToPath(new URL('../../release/trial-export.mjs', import.meta.url));
const { runExport, loadDenylist } = (await import(modPath)) as {
  runExport(root: string, dest: string, deny: string): Result;
  loadDenylist(text: string): (path: string) => boolean;
};

const temps: string[] = [];
const tmp = (p: string): string => { const d = mkdtempSync(join(tmpdir(), p)); temps.push(d); return d; };
afterAll(() => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });

// literal markers, built here so this file is not itself a hit
const TAILNET = 'tailb3d4' + 'b8';

/** A git repo holding `files` (path to bytes) and `links` (path to target); returns the export result. */
function exportOf(files: Record<string, Buffer | string>, links: Record<string, string> = {}, deny = ''): Result & { dest: string } {
  const root = tmp('gen-trial-src-');
  const dest = tmp('gen-trial-out-');
  execFileSync('git', ['init', '-q'], { cwd: root });
  for (const [p, b] of Object.entries(files)) { mkdirSync(join(root, p, '..'), { recursive: true }); writeFileSync(join(root, p), b); }
  for (const [p, t] of Object.entries(links)) symlinkSync(t, join(root, p));
  execFileSync('git', ['add', '-A'], { cwd: root });
  return { ...runExport(root, dest, deny), dest };
}

describe('trial export', () => {
  it('passes a clean tree', () => {
    const r = exportOf({ 'a.txt': 'hello', 'sub/b.ts': 'export const x = 1;' });
    expect(r.hits).toEqual([]);
    expect(r.problems).toEqual([]);
    expect(r.copied).toBe(2);
  });

  it('finds a marker in a file that has a NUL byte in its first bytes', () => {
    const r = exportOf({ 'sneaky.dat': Buffer.concat([Buffer.from([0, 1, 2, 0]), Buffer.from(`host x.${TAILNET}.ts.net`)]) });
    expect(r.hits).toEqual([`sneaky.dat: tailnet name`]);
  });

  it('reads media files too: a marker inside a fake .glb is found, as UTF-8 and as UTF-16LE', () => {
    const utf8 = Buffer.concat([Buffer.from('glTF'), Buffer.from([0, 0, 0]), Buffer.from('/Users/' + 'sgal' + 'lant/x.blend')]);
    expect(exportOf({ 'model.glb': utf8 }).hits).toEqual(['model.glb: home path', 'model.glb: owner name']);
    expect(exportOf({ 'clip.ogg': Buffer.from('/Users/' + 'sgal' + 'lant', 'utf16le') }).hits).toEqual(['clip.ogg: home path', 'clip.ogg: owner name']);
  });

  it('matches names and hosts in any case', () => {
    expect(exportOf({ 'a.txt': `X.${TAILNET.toUpperCase()}.TS.NET` }).hits).toEqual(['a.txt: tailnet name']);
    expect(exportOf({ 'b.txt': 'by gal' + 'LANT' }).hits).toEqual(['b.txt: owner name']);
    expect(exportOf({ 'c.txt': 'by sol' + 'ar-io' }).hits).toEqual([]); // the public name
  });

  it('finds a marker in a path name', () => {
    const r = exportOf({ [`docs/${TAILNET}-notes.txt`]: 'clean body' });
    expect(r.hits).toEqual([`docs/${TAILNET}-notes.txt: tailnet name (in the path name)`]);
  });

  it('refuses a tracked symlink and copies nothing through it', () => {
    const outside = tmp('gen-trial-outside-');
    writeFileSync(join(outside, 'secret.txt'), `private ${TAILNET}`);
    const r = exportOf({ 'ok.txt': 'fine' }, { 'link.txt': join(outside, 'secret.txt') });
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toContain('link.txt');
    expect(readdirSync(r.dest).sort()).toEqual(['ok.txt']);
    expect(r.hits).toEqual([]);
  });

  it('leaves denylisted paths out and does not scan them', () => {
    const r = exportOf({ 'private/x.txt': TAILNET, 'pub.txt': 'ok' }, {}, 'private/\n');
    expect(r.hits).toEqual([]);
    expect(r.skipped).toBe(1);
  });

  it('a pattern with no slash matches that name at any depth and in any case; a pattern with a slash stays rooted', () => {
    const r = exportOf({
      'AGENTS.md': 'x', 'packages/a/AGENTS.md': 'x', 'docs/Agents.MD': 'x', 'pkg/deep/er/logs/run.log': 'x',
      'docs/handoff/a.md': 'x', 'pkg/docs/handoff/a.md': 'x', 'src/AGENTS.mdx': 'x', 'blogs/a.txt': 'x',
    }, {}, 'AGENTS.md\n*.log\nlogs/\ndocs/handoff/\n');
    // left out: the root and nested AGENTS.md, the other-case one, the nested .log (also under logs/), the root-level docs/handoff/
    expect(r.skipped).toBe(5);
    expect(readdirSync(join(r.dest, 'pkg'))).toEqual(['docs']); // pkg/docs/handoff is not the rooted docs/handoff/, so it ships
    expect(readdirSync(join(r.dest, 'src'))).toEqual(['AGENTS.mdx']);
    expect(readdirSync(join(r.dest, 'blogs'))).toEqual(['a.txt']);
  });

  describe('the real release/private-paths.txt', () => {
    const isPrivate = loadDenylist(readFileSync(fileURLToPath(new URL('../../release/private-paths.txt', import.meta.url)), 'utf8'));
    it('keeps the marker digests and scanner suppression files out of the export, at any depth', () => {
      for (const p of ['scripts/release/private-markers.json', '.gitleaksignore', 'pkg/.betterleaksignore', 'x/y/.gitleaks.toml', '.betterleaks.toml']) {
        expect(isPrivate(p), p).toBe(true);
      }
    });
    it('keeps nested agent and handoff files out, and still ships look-alike names', () => {
      for (const p of ['AGENTS.md', 'packages/a/AGENTS.md', 'apps/b/claude.md', 'docs/sub/Tasks.md', 'x/deploy-dev.sh']) expect(isPrivate(p), p).toBe(true);
      for (const p of ['src/AGENTS.mdx', 'docs/handoff.md', 'x/docs/handoff/a.md', 'scripts/release/private-paths.txt']) expect(isPrivate(p), p).toBe(false);
    });
  });
});
