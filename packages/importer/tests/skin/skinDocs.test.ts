// The registry of the look pass's skin documents (Look milestone phase 0, src/skin/docs.ts): every document has a builder that returns something its own validator accepts,
// the checks in `buildSkinDoc` refuse a builder bug, and generated files are served by prefix. Synthetic install: no Zero Hour data.
import { describe, expect, it, vi } from 'vitest';
import type { SkinBuildContext, SkinDocId } from '../../src';
import { SKIN_DOCS, SKIN_DOC_IDS, SKIN_DOC_TOTAL_KEYS, SKIN_FILE_RESOLVERS, buildAllSkinDocs, buildSkinDoc, readSkinFile, skinDocTotals } from '../../src';
import { ConversionSession } from '../../src/pipeline/session';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { memoryDirectory } from '../helpers/memoryDirectory';
import { installTree } from '../pipeline/syntheticInstall';

async function context(withSession = true): Promise<SkinBuildContext> {
  const zh = memoryDirectory(installTree(), 'Zero Hour');
  const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
  return { data, session: withSession ? new ConversionSession(data, { retainBytes: false }) : null, text: null };
}

describe('the skin document registry', () => {
  it('has one entry per document id, each owned by A or C with a distinct pack path and a schema literal', () => {
    expect([...SKIN_DOC_IDS]).toEqual(Object.keys(SKIN_DOCS));
    const paths = new Set<string>();
    for (const id of SKIN_DOC_IDS) {
      const spec = SKIN_DOCS[id];
      expect(spec.id).toBe(id);
      expect(['A', 'C']).toContain(spec.owner);
      expect(spec.schema).toMatch(/^gen\.[a-z-]+\/0$/);
      const p = spec.pathOf(spec.keyed ? 'k' : undefined);
      expect(p.endsWith('.json')).toBe(true);
      expect(paths.has(p)).toBe(false);
      paths.add(p);
    }
    expect(SKIN_DOCS.uiLayout.pathOf('mainmenu')).toBe('ui/layouts/mainmenu.json');
    expect(SKIN_DOCS.particles.pathOf()).toBe('fx/particles.json');
    expect(SKIN_DOCS.music.pathOf()).toBe('audio/music.json');
  });

  it('the work package owners are those of plan 11.1: A the four fx documents, C the rest', () => {
    const byOwner = (o: string): string[] => SKIN_DOC_IDS.filter((id) => SKIN_DOCS[id].owner === o);
    expect(byOwner('A')).toEqual(['particles', 'fxLists', 'damageFx', 'objectFx']);
    expect(byOwner('C')).toEqual(['environment', 'lod', 'uiLayout', 'uiSchemes', 'uiFonts', 'music', 'audioLinks']);
  });

  it('every builder returns a document its own validator accepts, and the written set is the ten non-keyed documents (no layout while the .wnd reader is a stub)', async () => {
    const ctx = await context();
    const docs = await buildAllSkinDocs(ctx);
    expect(docs.map((d) => d.id)).toEqual(SKIN_DOC_IDS.filter((id) => id !== 'uiLayout'));
    for (const d of docs) {
      const spec = SKIN_DOCS[d.id];
      expect(spec.validate(d.doc).errors, d.path).toEqual([]);
      expect((d.doc as { schema: string }).schema).toBe(spec.schema);
    }
  });

  it('the totals have every key, in a fixed order, summed over documents', async () => {
    const totals = skinDocTotals(await buildAllSkinDocs(await context()));
    expect(Object.keys(totals)).toEqual([...SKIN_DOC_TOTAL_KEYS]);
    expect(totals.lodPresets).toBe(3);
    expect(totals.fxParticleSystems).toBe(0);
    // a keyed document counts once per key
    const two = skinDocTotals([
      { id: 'uiLayout', path: 'a', doc: { windows: [1, 2, 3] } },
      { id: 'uiLayout', path: 'b', doc: { windows: [1] } },
    ]);
    expect(two.uiLayouts).toBe(2);
    expect(two.uiLayoutWindows).toBe(4);
  });

  it('a builder that breaks its own schema stops the build with the path, the schema and the problem named', async () => {
    const ctx = await context();
    const spy = vi.spyOn(SKIN_DOCS.particles, 'build').mockResolvedValue({ schema: 'gen.particles/0', systems: [{ id: 'X' }] });
    try {
      await expect(buildSkinDoc(ctx, 'particles')).rejects.toThrow(/fx\/particles\.json \(gen\.particles\/0\) is invalid/);
    } finally {
      spy.mockRestore();
    }
    expect(await buildSkinDoc(ctx, 'particles')).toEqual({ schema: 'gen.particles/0', systems: [] });
  });

  it('a keyed document asked without a key, or for a key it lacks, is null', async () => {
    const ctx = await context();
    expect(await buildSkinDoc(ctx, 'uiLayout')).toBeNull();
    expect(await buildSkinDoc(ctx, 'uiLayout', 'nope')).toBeNull();
    await expect(buildSkinDoc(ctx, 'bogus' as SkinDocId)).rejects.toThrow(/no skin document/);
  });
});

describe('generated skin files', () => {
  it('a texture is converted on request from the install, by its lowercase stem', async () => {
    const ctx = await context();
    const png = await readSkinFile(ctx, 'textures/zhtex.png');
    expect(png).not.toBeNull();
    expect([...png!.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]); // the PNG signature
  });

  it('a texture the install lacks, a name that is not a plain stem, an escape and an unknown prefix are null', async () => {
    const ctx = await context();
    expect(await readSkinFile(ctx, 'textures/nothere.png')).toBeNull();
    expect(await readSkinFile(ctx, 'textures/a/b.png')).toBeNull();
    expect(await readSkinFile(ctx, 'textures/../zhtex.png')).toBeNull();
    expect(await readSkinFile(ctx, '/textures/zhtex.png')).toBeNull();
    expect(await readSkinFile(ctx, 'sounds/click.wav')).toBeNull();
    expect(await readSkinFile(ctx, 'models/nothere.glb')).toBeNull();
    expect(await readSkinFile(ctx, 'models/a/b.glb')).toBeNull();
    expect(await readSkinFile(ctx, 'audio/music/usa_01.mp3')).toBeNull(); // WP-C's resolver is a stub
  });

  it('a model of the install is served as the glb the importer converts, once converted again from the cache', async () => {
    const ctx = await context();
    const a = await readSkinFile(ctx, 'models/uvtank.glb');
    expect(a).not.toBeNull();
    expect(new TextDecoder().decode(a!.subarray(0, 4))).toBe('glTF');
    expect(await readSkinFile(ctx, 'models/uvtank.glb')).toEqual(a);
  });

  it('serves the same texture and the same model twice as separate buffers (the worker transfers the buffer of what it answers, so a shared one would arrive detached)', async () => {
    const ctx = await context();
    for (const path of ['textures/zhtex.png', 'models/uvtank.glb']) {
      const a = await readSkinFile(ctx, path);
      const b = await readSkinFile(ctx, path);
      expect(a, path).not.toBeNull();
      expect(b, path).toEqual(a);
      expect(b!.buffer, path).not.toBe(a!.buffer);
    }
  });

  it('without a conversion session no texture is served', async () => {
    expect(await readSkinFile(await context(false), 'textures/zhtex.png')).toBeNull();
  });

  it('the resolvers are the textures and terrain (P0), the music (C) and the models (C: the sky box), by prefix', () => {
    expect(SKIN_FILE_RESOLVERS.map((r) => [r.prefix, r.owner])).toEqual([['textures/', 'P0'], ['terrain/', 'P0'], ['audio/music/', 'C'], ['models/', 'C']]);
  });
});
