import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { checkNoEaData, MIN_FINGERPRINT_BYTES, signatureOf } from '../../scripts/release/lib/no-ea-data.mjs';
import { gitEntries, treeEntries } from '../../scripts/release/lib/source.mjs';
import { bigArchive, gitIn, makeDir, noise, removeDir, tree, writeTree } from './fixtures.ts';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function scanTree(dir: string, opts: { installDir?: string | null; requireFingerprint?: boolean } = {}) {
  return checkNoEaData(treeEntries(dir), opts);
}

const OGG = Buffer.concat([Buffer.from('OggS', 'latin1'), Buffer.alloc(64, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(64, 2)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 3)]);
const PACK_OK = JSON.stringify({ schema: 'gen.pack/0', id: 'u2050.rules', generator: { name: 'tools/content' } });

describe('check-no-ea-data: clean trees pass', () => {
  it('passes a tree of ordinary text and open formats', async () => {
    const t = await tree({
      'README.md': '# project\n',
      'content/audio/a.ogg': OGG,
      'docs/shot.png': PNG,
      'docs/photo.jpg': JPEG,
      'content/packs/u2050-rules/pack.json': PACK_OK,
    });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir);
    expect(r.status).toBe('pass');
    expect(r.findings).toEqual([]);
    expect(r.files).toBe(5);
  });

  it('says loudly that the fingerprint did not run when GEN_ZH_DATA is absent', async () => {
    const t = await tree({ 'a.txt': 'x' });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir, { installDir: null });
    expect(r.status).toBe('pass');
    expect(r.fingerprint.ran).toBe(false);
    expect(r.warnings.join('\n')).toContain('byte fingerprint NOT RUN');
  });

  it('fails when the fingerprint is required and cannot run', async () => {
    const t = await tree({ 'a.txt': 'x' });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir, { installDir: null, requireFingerprint: true });
    expect(r.status).toBe('fail');
    expect(r.findings.map((f) => f.rule)).toContain('fingerprint-required');
  });
});

describe('check-no-ea-data: planted violations fail', () => {
  it.each([
    ['BIG archive header', 'content/x.dat', Buffer.concat([Buffer.from('BIGF', 'latin1'), Buffer.alloc(60)]), 'BIG archive'],
    ['BIG4 archive header', 'content/y.dat', Buffer.concat([Buffer.from('BIG4', 'latin1'), Buffer.alloc(60)]), 'BIG archive'],
    ['CSF string table header', 'content/s.dat', Buffer.concat([Buffer.from(' FSC', 'latin1'), Buffer.alloc(60)]), 'CSF string table'],
    ['Bink video header', 'content/v.dat', Buffer.concat([Buffer.from('BIKi', 'latin1'), Buffer.alloc(60)]), 'Bink video'],
    ['WAV header', 'content/w.dat', Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.alloc(4), Buffer.from('WAVE', 'latin1'), Buffer.alloc(40)]), 'WAV audio'],
    ['ID3 tag', 'content/m.dat', Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.alloc(60)]), 'MP3 (ID3 tag)'],
    ['MPEG frame sync', 'content/f.dat', Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(60)]), 'MPEG audio frame'],
    ['DDS texture header', 'content/t.dat', Buffer.concat([Buffer.from('DDS ', 'latin1'), Buffer.alloc(60)]), 'DDS texture'],
  ])('flags a %s', async (_label, path, content, detail) => {
    const t = await tree({ [path]: content });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir);
    expect(r.status).toBe('fail');
    expect(r.findings).toEqual([expect.objectContaining({ path, rule: 'signature', detail })]);
  });

  it('flags a TGA v2 footer at the end of the file', async () => {
    const footer = Buffer.from('TRUEVISION-XFILE.\0', 'latin1');
    const t = await tree({ 'content/img.dat': Buffer.concat([Buffer.alloc(100, 7), footer]) });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir);
    expect(r.findings).toEqual([expect.objectContaining({ rule: 'signature', detail: 'TGA (v2 footer)' })]);
  });

  it('flags a denylisted extension even when the content is harmless', async () => {
    const t = await tree({ 'content/Launcher.ini': 'harmless text' });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir);
    expect(r.findings).toEqual([expect.objectContaining({ path: 'content/Launcher.ini', rule: 'extension' })]);
  });

  it('flags a file under a gitignored output or the EA source reference path', async () => {
    const t = await tree({ 'packs/2050-dist/index.json': '{}', '.ref/CnC/readme.txt': 'x' });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir);
    expect(r.findings.map((f) => f.rule)).toEqual(['path', 'path']);
  });

  it('flags a symlink, which could point at an install', async () => {
    const t = await tree({ 'real.txt': 'x' });
    cleanups.push(t.cleanup);
    const { symlinkSync } = await import('node:fs');
    symlinkSync('/etc/hosts', `${t.dir}/link.txt`);
    const r = await scanTree(t.dir);
    expect(r.findings).toEqual([expect.objectContaining({ path: 'link.txt', rule: 'symlink' })]);
  });

  it('flags a converted Zero Hour pack by generator name', async () => {
    const t = await tree({ 'packs/zh-rules/pack.json': JSON.stringify({ id: 'x', generator: { name: 'gen-importer' } }) });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir);
    expect(r.findings.map((f) => f.rule)).toContain('pack-marker');
  });

  it('flags a pack whose id starts with zh-', async () => {
    const t = await tree({ 'content/packs/any/pack.json': JSON.stringify({ id: 'zh-maps', generator: { name: 'x' } }) });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir);
    expect(r.findings).toEqual([expect.objectContaining({ rule: 'pack-marker' })]);
  });

  it('flags an index that lists a converted zh- pack', async () => {
    const t = await tree({ 'content/packs/index.json': JSON.stringify({ packs: [{ id: 'u2050.audio' }, { id: 'zh-audio' }] }) });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir);
    expect(r.findings).toEqual([expect.objectContaining({ rule: 'pack-marker' })]);
  });
});

describe('check-no-ea-data: signatures are exact', () => {
  it('does not treat ordinary formats as EA containers', () => {
    expect(signatureOf(Buffer.from('OggS'), Buffer.alloc(0))).toBeNull();
    expect(signatureOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(0))).toBeNull();
    expect(signatureOf(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(0))).toBeNull();
    expect(signatureOf(Buffer.from('BIGX'), Buffer.alloc(0))).toBeNull();
  });
});

describe('check-no-ea-data: byte fingerprint against an install', () => {
  async function fakeInstall(payload: Buffer, looseBytes: Buffer) {
    const install = await makeDir('tc-fake-install-');
    cleanups.push(() => removeDir(install));
    await writeTree(install, {
      'Data/loose.bin': looseBytes,
      'INIZH.big': bigArchive('Data\\INI\\AIData.ini', payload),
    });
    return install;
  }

  it('flags a file byte-identical to a loose install file', async () => {
    const loose = noise(MIN_FINGERPRINT_BYTES * 3);
    const install = await fakeInstall(noise(200), loose);
    const t = await tree({ 'content/copied.dat': loose });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir, { installDir: install });
    expect(r.fingerprint.ran).toBe(true);
    expect(r.findings).toEqual([expect.objectContaining({ path: 'content/copied.dat', rule: 'fingerprint' })]);
    expect(r.findings[0].detail).toContain('Data/loose.bin');
  });

  it('flags a file byte-identical to an entry inside a BIG archive', async () => {
    const entry = noise(300);
    const install = await fakeInstall(entry, noise(100));
    const t = await tree({ 'content/extracted.bin': entry });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir, { installDir: install });
    expect(r.findings).toEqual([expect.objectContaining({ rule: 'fingerprint' })]);
    expect(r.findings[0].detail).toContain('INIZH.big:Data\\INI\\AIData.ini');
  });

  it('does not flag a different file of the same size (the match is by bytes, not size)', async () => {
    const install = await fakeInstall(noise(200), noise(200));
    const t = await tree({ 'content/same-size.dat': noise(200) });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir, { installDir: install });
    expect(r.fingerprint.ran).toBe(true);
    expect(r.findings).toEqual([]);
  });

  it('fails loudly when GEN_ZH_DATA names a path that is not a directory', async () => {
    const t = await tree({ 'a.txt': 'x' });
    cleanups.push(t.cleanup);
    const { resolveInstall } = await import('../../scripts/release/lib/args.mjs');
    await expect(resolveInstall({ install: `${t.dir}/a.txt` }, {})).rejects.toThrow('not a directory');
    await expect(resolveInstall({}, { GEN_ZH_DATA: `${t.dir}/missing` })).rejects.toThrow('does not exist');
    await expect(resolveInstall({}, { GEN_ZH_DATA: '' })).resolves.toBeNull();
  });
});

describe('check-no-ea-data: git range source', () => {
  it('finds a BIG archive that was committed and then deleted', async () => {
    const dir = await makeDir('tc-ea-history-');
    cleanups.push(() => removeDir(dir));
    execFileSync('git', ['init', '-q', dir]);
    await writeTree(dir, { 'data/game.big': bigArchive('x', noise(80)) });
    gitIn(dir, ['add', '-A']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'add data']);
    gitIn(dir, ['rm', '-q', 'data/game.big']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'remove data']);
    const r = await checkNoEaData(gitEntries(dir, '--all'));
    expect(r.status).toBe('fail');
    expect(r.findings.map((f) => f.rule)).toEqual(expect.arrayContaining(['signature', 'extension']));
  });

  it('passes a clean history', async () => {
    const dir = await makeDir('tc-ea-clean-history-');
    cleanups.push(() => removeDir(dir));
    execFileSync('git', ['init', '-q', dir]);
    await writeTree(dir, { 'README.md': 'hello\n', 'content/a.ogg': OGG });
    gitIn(dir, ['add', '-A']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init']);
    const r = await checkNoEaData(gitEntries(dir, '--all'));
    expect(r.status).toBe('pass');
    expect(r.files).toBe(2);
  });

  it('judges a blob under every path it was committed under, not only the newest', async () => {
    const dir = await makeDir('tc-ea-renamed-blob-');
    cleanups.push(() => removeDir(dir));
    execFileSync('git', ['init', '-q', dir]);
    await writeTree(dir, { 'zz.ini': 'plain text, harmless content\n' });
    gitIn(dir, ['add', '-A']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'add ini']);
    gitIn(dir, ['mv', 'zz.ini', 'a.txt']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'rename to txt']);
    const r = await checkNoEaData(gitEntries(dir, '--all'));
    expect(r.findings).toEqual([expect.objectContaining({ path: 'zz.ini', rule: 'extension' })]);
  });
});

describe('check-no-ea-data: nested repositories are findings, the root .git is not', () => {
  it('flags a nested .git, which carries history the gates do not judge', async () => {
    const t = await tree({ 'sub/.git/HEAD': 'ref: refs/heads/main\n', 'README.md': '# project\n' });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir);
    expect(r.status).toBe('fail');
    expect(r.findings).toEqual([expect.objectContaining({ path: 'sub/.git', rule: 'nested-git' })]);
  });

  it('skips the root .git (the checkout itself), so a clean tree with one passes', async () => {
    const t = await tree({ '.git/HEAD': 'ref: refs/heads/main\n', 'README.md': '# project\n' });
    cleanups.push(t.cleanup);
    const r = await scanTree(t.dir);
    expect(r.status).toBe('pass');
    expect(r.files).toBe(1);
  });
});
