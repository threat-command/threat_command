// The copy detector on synthetic installs built in the test (no EA data). One test per case in docs/plans/two-paths.md 5.4; the mutation that flips each verdict is named in its comment.
import { describe, expect, it } from 'vitest';
import { readBigIndex, memorySource } from '@threat-command/formats';
import { classifyDropped, detectInstall } from '../../src/source/detect';
import { dirHashOf, sha256Hex } from '../../src/source/knownInstalls';
import type { KnownArchive } from '../../src/source/knownInstalls';
import { missingSlots, resolveRequirements, ZH_SLOTS } from '../../src/source/requirements';
import { big, memoryDirectory } from '../helpers/memoryDirectory';
import type { MemoryTree } from '../helpers/memoryDirectory';

const archive = (tag: string): Uint8Array => big({ [`data/${tag}.txt`]: tag });
const EXE = new Uint8Array([0x4d, 0x5a, 1, 2, 3, 4]);

/** Every archive a stock Zero Hour install needs, small and synthetic. */
function zhFiles(): MemoryTree {
  const t: MemoryTree = { 'Generals.exe': EXE, 'Game.dat': EXE, 'Data': { 'Scripts': { 'x.scb': 'x' } } };
  for (const n of ['INIZH.big', 'PatchINI.big', 'MapsZH.big', 'W3DZH.big', 'TexturesZH.big', 'TerrainZH.big', 'EnglishZH.big', 'AudioZH.big', 'AudioEnglishZH.big', 'MusicZH.big', 'WindowZH.big']) t[n] = archive(n);
  return t;
}
function baseFiles(): MemoryTree {
  const t: MemoryTree = {};
  for (const n of ['INI.big', 'W3D.big', 'Textures.big', 'Terrain.big', 'maps.big', 'English.big', 'Audio.big', 'Window.big']) t[n] = archive(`base-${n}`);
  return t;
}
const install = (zh: MemoryTree = zhFiles(), base: MemoryTree = baseFiles()): MemoryTree => ({ ...zh, ZH_Generals: base });

/** A known-stock lookup for synthetic archives: size, directory hash and (for the INI) the full hash of the given bytes. */
async function knownFor(files: Record<string, Uint8Array>): Promise<(key: string) => { edition: { id: string; label: string; archives: Record<string, KnownArchive> }; archive: KnownArchive } | null> {
  const archives: Record<string, KnownArchive> = {};
  for (const [key, bytes] of Object.entries(files)) {
    archives[key] = { size: bytes.length, sha256: await sha256Hex(bytes), dirHash: await dirHashOf(await readBigIndex(memorySource(bytes))) };
  }
  const edition = { id: 'synthetic-1', label: 'Synthetic', archives };
  return (key) => (archives[key] === undefined ? null : { edition, archive: archives[key] as KnownArchive });
}

describe('detectInstall', () => {
  it('a clean copy is ready, with no warnings, and only .big files are opened', async () => {
    const dir = memoryDirectory(install());
    const known = await knownFor({ 'inizh.big': archive('INIZH.big') });
    const r = await detectInstall(dir, { known });
    expect(r.verdict).toBe('ready');
    expect(r.profile).toBe('stock');
    expect(r.edition).toBe('synthetic-1');
    expect(r.messages.filter((m) => m.level !== 'info')).toEqual([]);
    // executables, scripts and everything that is not an archive are never opened
    expect(dir.opened.length).toBeGreaterThan(5);
    expect(dir.opened.every((o) => /\.big$/i.test(o.name))).toBe(true);
  });

  it('a folder with no archives is not a game folder', async () => {
    const r = await detectInstall(memoryDirectory({ 'Generals.exe': EXE, 'readme.txt': 'hello' }));
    expect(r.verdict).toBe('blocked');
    expect(r.messages[0]).toEqual({ level: 'block', code: 'not-a-game-folder', text: 'This folder has no game archives. Pick the folder that contains `INIZH.big`.' });
  });

  it('base Generals without Zero Hour is refused and named', async () => {
    const r = await detectInstall(memoryDirectory(baseFiles()));
    expect(r.verdict).toBe('blocked');
    expect(r.messages[0]).toEqual({ level: 'block', code: 'base-only', text: 'This is Command & Conquer Generals. The Zero Hour expansion is needed (its files end in `ZH.big`).' });
  });

  it('Zero Hour without the base game asks for the Generals folder', async () => {
    const r = await detectInstall(memoryDirectory(zhFiles()));
    expect(r.verdict).toBe('needs-base');
    expect(r.messages[0]).toEqual({ level: 'ask', code: 'needs-base', text: 'Zero Hour needs the original Generals files too. Pick the Generals folder.' });
    // handing the base folder in separately resolves it
    const again = await detectInstall(memoryDirectory(zhFiles()), { base: memoryDirectory(baseFiles()) });
    expect(again.verdict).toBe('ready');
  });

  it('mod archives are ignored, counted, and never opened', async () => {
    const tree = install({ ...zhFiles(), '!HotkeysA.big': archive('a'), '!HotkeysB.big': archive('b'), '310_Lobby.big': archive('c'), '990_Decals.big': archive('d') });
    const dir = memoryDirectory(tree);
    const r = await detectInstall(dir);
    expect(r.verdict).toBe('ready');
    expect(r.messages.find((m) => m.code === 'mods-ignored')?.text).toBe('Ignoring 4 mod archives (`!HotkeysA.big`, `!HotkeysB.big`, `310_Lobby.big` …).');
    expect(r.modArchives).toHaveLength(4);
    expect(dir.opened.some((o) => /^[!0-9]/.test(o.name))).toBe(false);
  });

  it('an edited INIZH.big with a .stock.bak is read from the backup, silently, and the edited file is not hashed', async () => {
    const stock = archive('INIZH.big');
    const known = await knownFor({ 'inizh.big': stock });
    const tree = install({ ...zhFiles(), 'INIZH.big': archive('EDITED'), 'INIZH.big.stock.bak': stock });
    const dir = memoryDirectory(tree);
    const r = await detectInstall(dir, { known });
    expect(r.verdict).toBe('ready');
    expect(r.profile).toBe('stock');
    expect(r.stockBakUsed).toEqual(['INIZH.big.stock.bak']);
    expect(r.messages.filter((m) => m.level === 'warn' || m.level === 'block')).toEqual([]);
    expect(dir.opened.map((o) => o.name)).not.toContain('INIZH.big');
  });

  it('an edited INIZH.big with no backup is a modded warning, and the install is marked modded', async () => {
    const known = await knownFor({ 'inizh.big': archive('INIZH.big') });
    const tree = install({ ...zhFiles(), 'INIZH.big': archive('EDITED') });
    const r = await detectInstall(memoryDirectory(tree), { known });
    expect(r.verdict).toBe('ready');
    expect(r.profile).toBe('modded');
    expect(r.messages.find((m) => m.code === 'modded')?.text).toBe('Your `INIZH.big` is not the stock file (a mod or an editor changed it). Unit stats may differ from the original.');
  });

  it('a corrupt critical archive blocks, and a corrupt media archive degrades', async () => {
    const truncated = archive('MapsZH.big').subarray(0, 20);
    const blocked = await detectInstall(memoryDirectory(install({ ...zhFiles(), 'MapsZH.big': truncated })));
    expect(blocked.verdict).toBe('blocked');
    expect(blocked.corrupt).toMatchObject([{ file: 'MapsZH.big', critical: true }]);
    expect(blocked.messages.find((m) => m.code === 'corrupt-archive')?.text).toMatch(/^`MapsZH\.big` is damaged \(.+\)\. Copy the game files again and pick the folder\.$/);

    const degraded = await detectInstall(memoryDirectory(install({ ...zhFiles(), 'TexturesZH.big': new Uint8Array(64) })));
    expect(degraded.verdict).toBe('ready');
    expect(degraded.corrupt).toMatchObject([{ file: 'TexturesZH.big', critical: false }]);
    expect(degraded.messages.find((m) => m.code === 'corrupt-archive')?.level).toBe('warn');
  });

  it('an entry that runs past the end of the file is a corrupt archive', async () => {
    const good = archive('INIZH.big');
    // make the declared size of the only entry larger than the file
    const bad = good.slice();
    const view = new DataView(bad.buffer);
    const tableAt = 16;
    view.setUint32(tableAt + 4, 0x7fffffff);
    const r = await detectInstall(memoryDirectory(install({ ...zhFiles(), 'INIZH.big': bad })));
    expect(r.verdict).toBe('blocked');
    expect(r.corrupt[0]?.error).toMatch(/past end of file/);
  });

  it('a missing critical archive names the archive, the slot in words and both ways out', async () => {
    const tree = zhFiles();
    delete tree['MapsZH.big'];
    const r = await detectInstall(memoryDirectory(install(tree)));
    expect(r.verdict).toBe('blocked');
    expect(r.messages.find((m) => m.code === 'missing-archive')?.text).toBe('Your copy is missing `MapsZH.big`, which holds the skirmish maps. Point at the full Zero Hour folder, or drop that file here.');
  });

  it('a missing media archive is a warning that says what becomes a stand-in', async () => {
    const tree = zhFiles();
    delete tree['TexturesZH.big'];
    const r = await detectInstall(memoryDirectory(install(tree)));
    expect(r.verdict).toBe('ready');
    expect(r.missing.map((m) => m.slot)).toEqual(['skin.textures']);
    expect(r.messages.find((m) => m.code === 'missing-archive')).toMatchObject({ level: 'warn' });
  });
});

describe('classifyDropped', () => {
  it('splits dropped .big files into the Zero Hour set and the base set by name', () => {
    const r = classifyDropped([{ name: 'INIZH.big', size: 1 }, { name: 'W3D.big', size: 2 }, { name: 'W3DZH.big', size: 3 }, { name: 'INI.big', size: 4 }]);
    expect(r.zh.sort()).toEqual(['INIZH.big', 'W3DZH.big']);
    expect(r.base.sort()).toEqual(['INI.big', 'W3D.big']);
  });
});

describe('requirements', () => {
  const zh = { schema: 'gen.game/0' as const, id: 'zh', layers: [{ install: 'zh' }] as const };
  it('the pure Zero Hour manifest reads everything from the install', () => {
    const plan = resolveRequirements(zh);
    expect(plan.rows.every((r) => r.providedBy === 'install')).toBe(true);
    expect(plan.archives).toContain('base:w3d.big');
    expect(plan.archives).toContain('textureszh.big');
    expect(plan.rows.map((r) => r.slot)).toEqual(ZH_SLOTS.map((s) => s.slot));
  });

  it('a pack that provides a slot takes it off the work list, and its archives with it', () => {
    const layered = { schema: 'gen.game/0' as const, id: 'zh-remaster', layers: [{ pack: 'remaster' }, { install: 'zh' }] as const };
    const plain = resolveRequirements(layered);
    const plan = resolveRequirements(layered, { remaster: ['skin.textures'] });
    expect(plan.rows.find((r) => r.slot === 'skin.textures')?.providedBy).toBe('remaster');
    expect(plain.archives).toContain('textureszh.big');
    expect(plan.archives).not.toContain('textureszh.big');
    expect(plan.archives).not.toContain('base:textures.big');
    expect(plan.archives).toContain('inizh.big');
  });

  it('a manifest with no install layer leaves an unprovided slot unresolved, not read from a copy', () => {
    const native = { schema: 'gen.game/0' as const, id: '2050', layers: [{ pack: 'u2050' }] as const };
    const plan = resolveRequirements(native, { u2050: ['rules'] });
    expect(plan.rows.find((r) => r.slot === 'rules')?.providedBy).toBe('u2050');
    expect(plan.rows.find((r) => r.slot === 'maps')?.providedBy).toBe('none');
    expect(plan.archives).toEqual([]);
    expect(missingSlots(plan, [], [])).toEqual([]);
  });
});
