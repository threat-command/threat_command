// The worker backend on a synthetic install handed over as a File[] (the webkitdirectory path),
// including the base-folder search, progress, and "files already sent are not sent again".
import { describe, expect, it } from 'vitest';
import { installTree } from '../../../packages/importer/tests/pipeline/syntheticInstall';
import type { MemoryTree } from '../../../packages/importer/tests/helpers/memoryDirectory';
import { createImporterBackend } from '../src/worker/backend';
import type { DirectoryInput } from '../src/worker/protocol';

function files(tree: MemoryTree, prefix: string): File[] {
  const out: File[] = [];
  for (const [name, v] of Object.entries(tree)) {
    if (typeof v === 'string' || v instanceof Uint8Array) {
      const f = new File([(typeof v === 'string' ? new TextEncoder().encode(v) : v) as BlobPart], name);
      Object.defineProperty(f, 'webkitRelativePath', { value: `${prefix}/${name}` });
      out.push(f);
    } else out.push(...files(v, `${prefix}/${name}`));
  }
  return out;
}

const input = (): DirectoryInput => ({ kind: 'files', files: files(installTree(), 'Zero Hour'), root: 'Zero Hour' });

describe('importer backend (worker side)', () => {
  it('opens a picked folder, finds the base game inside it, and reports progress', async () => {
    const backend = createImporterBackend();
    const events: string[] = [];
    const plan = await backend.open(input(), null, 'stock', (phase, done, total) => events.push(`${phase} ${done}/${total}`));
    expect(plan.archives.map((a) => `${a.dir}:${a.file}`)).toEqual([
      'zh:INIZH.big', 'zh:TexturesZH.big', 'zh:W3DEnglishZH.big', 'zh:W3DZH.big', 'base:Textures.big', 'base:W3D.big',
    ]);
    expect(plan.excluded.map((e) => e.file)).toEqual(['!mod.big']);
    expect(events[0]).toBe('Opening archives 0/6');
    expect(events.at(-1)).toBe('Opening archives 6/6');
    expect(events.length).toBeGreaterThan(6);
  });

  it('lists the units with bindings, converts one, and does not resend files the page already has', async () => {
    const backend = createImporterBackend();
    await backend.open(input(), null, 'stock');
    const phases: string[] = [];
    const { units, bindings } = await backend.units((p) => phases.push(p));
    expect(units.units.map((u) => u.id)).toEqual(['zh.UvTank', 'zh.UvBare', 'zh.UvShared', 'zh.UvJeep']);
    expect(Object.keys(bindings.bindings).sort()).toEqual(['zh.UvBare', 'zh.UvJeep', 'zh.UvShared', 'zh.UvTank']);
    expect(phases).toContain('Reading object definitions');

    const progress: string[] = [];
    const first = await backend.convertUnit('zh.UvTank', (phase) => progress.push(phase));
    expect([...first.files.keys()].sort()).toEqual(['anims/uvtank.glb', 'models/uvtank.glb', 'textures/zhtex.png', 'visual-states/zh.UvTank.json']);
    expect(progress).toEqual(expect.arrayContaining(['models', 'textures']));

    // converting the same unit again: only the (tiny) visual states come back
    const again = await backend.convertUnit('zh.UvTank', () => undefined);
    expect([...again.files.keys()]).toEqual(['visual-states/zh.UvTank.json']);
    // a unit with a missing texture brings the placeholder once
    const bare = await backend.convertUnit('zh.UvBare', () => undefined);
    expect(bare.files.has('textures/__missing.png')).toBe(true);
    expect(bare.diagnostics.map((d) => d.code)).toContain('missing-texture');
  });

  it('a bad unit id is a rejected promise and the backend keeps working', async () => {
    const backend = createImporterBackend();
    await backend.open(input(), null, 'stock');
    await expect(backend.convertUnit('zh.Nope', () => undefined)).rejects.toThrow('unknown unit zh.Nope');
    expect((await backend.convertUnit('zh.UvJeep', () => undefined)).files.has('models/uvjeep.glb')).toBe(true);
  });

  it('refuses units and conversion before a folder is opened, and opening again resets what was sent', async () => {
    const backend = createImporterBackend();
    await expect(backend.units()).rejects.toThrow('open a data folder first');
    await expect(backend.convertUnit('zh.UvTank', () => undefined)).rejects.toThrow('open a data folder first');
    await backend.open(input(), null, 'stock');
    await backend.convertUnit('zh.UvTank', () => undefined);
    await backend.open(input(), null, 'stock');
    expect((await backend.convertUnit('zh.UvTank', () => undefined)).files.has('models/uvtank.glb')).toBe(true);
  });

  it('the installed profile sees the mod unit; stock does not', async () => {
    const stock = createImporterBackend();
    await stock.open(input(), null, 'stock');
    expect((await stock.units()).units.units.some((u) => u.id === 'zh.ModUnit')).toBe(false);
    const installed = createImporterBackend();
    await installed.open(input(), null, 'installed');
    expect((await installed.units()).units.units.some((u) => u.id === 'zh.ModUnit')).toBe(true);
  });

  it('Look P0: serves every skin document of the importer registry as a valid, empty-or-stub document, and a texture on request', async () => {
    const backend = createImporterBackend();
    await backend.open(input(), null, 'stock');
    for (const id of ['particles', 'fxLists', 'damageFx', 'objectFx', 'environment', 'lod', 'uiSchemes', 'uiFonts', 'music', 'audioLinks'] as const) {
      const doc = (await backend.skinDoc(id)) as { schema: string } | null;
      expect(doc?.schema, id).toMatch(/^gen\.[a-z-]+\/0$/);
    }
    expect(await backend.skinDoc('uiLayout', 'controlbar')).toBeNull(); // the .wnd reader is WP-C's
    const png = await backend.skinFile('textures/zhtex.png');
    expect([...png!.slice(1, 4)]).toEqual([80, 78, 71]);
    expect(await backend.skinFile('textures/none.png')).toBeNull();
  });
});
