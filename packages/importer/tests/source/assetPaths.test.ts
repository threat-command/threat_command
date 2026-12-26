import { buildVfs } from '@threat-command/formats';
import { bigSource } from '@threat-command/formats/testing';
import { describe, expect, it } from 'vitest';
import { animationFileStem, resolveAnimationFile, resolveModel, resolveTexture } from '../../src/source/assetPaths';

async function vfsOf(files: string[]) {
  return buildVfs([{ name: 'a.big', source: bigSource(Object.fromEntries(files.map((f) => [f, 'x']))) }]);
}

describe('resolveModel', () => {
  it('finds art/w3d/<name>.w3d case-insensitively', async () => {
    const vfs = await vfsOf(['Art\\W3D\\AVLeopard.W3D']);
    const r = resolveModel(vfs, 'avLEOPARD', 'English');
    expect(r?.vfsPath).toBe('art/w3d/avleopard.w3d');
    expect(r?.kind).toBe('w3d');
    expect(r?.archive).toBe('a.big');
    expect(resolveModel(vfs, 'AVLeopard.w3d', 'English')?.vfsPath).toBe('art/w3d/avleopard.w3d');
  });
  it('prefers the localized copy', async () => {
    const vfs = await vfsOf(['Art\\W3D\\Loc.W3D', 'Data\\English\\Art\\W3D\\Loc.W3D']);
    expect(resolveModel(vfs, 'loc', 'English')?.vfsPath).toBe('data/english/art/w3d/loc.w3d');
    expect(resolveModel(vfs, 'loc', 'German')?.vfsPath).toBe('art/w3d/loc.w3d');
  });
  it('returns undefined for a missing model', async () => {
    expect(resolveModel(await vfsOf(['Art\\W3D\\a.w3d']), 'b', 'English')).toBeUndefined();
  });
});

describe('animations', () => {
  it('the file is named by the text after the FIRST dot', () => {
    expect(animationFileStem('AIRngr_SKL.AIRngr_STA')).toBe('AIRngr_STA');
    expect(animationFileStem('a.b.c')).toBe('b.c');
    expect(animationFileStem('nodot')).toBe('nodot');
  });
  it('resolves H.A to art/w3d/A.w3d', async () => {
    const vfs = await vfsOf(['Art\\W3D\\AIRngr_STA.W3D', 'Art\\W3D\\AIRngr_SKL.W3D']);
    expect(resolveAnimationFile(vfs, 'airngr_skl.airngr_sta', 'English')?.vfsPath).toBe('art/w3d/airngr_sta.w3d');
    expect(resolveAnimationFile(vfs, 'airngr_skl.missing', 'English')).toBeUndefined();
  });
});

describe('resolveTexture', () => {
  it('tries DDS first, even when the name asks for TGA', async () => {
    const vfs = await vfsOf(['Art\\Textures\\tex.dds', 'Art\\Textures\\tex.tga']);
    const r = resolveTexture(vfs, 'Tex.TGA', 'English');
    expect(r?.vfsPath).toBe('art/textures/tex.dds');
    expect(r?.kind).toBe('dds');
  });
  it('falls back to the name as given when there is no DDS', async () => {
    const r = resolveTexture(await vfsOf(['Art\\Textures\\only.tga']), 'only.tga', 'English');
    expect(r?.vfsPath).toBe('art/textures/only.tga');
    expect(r?.kind).toBe('tga');
  });
  it('the order is dds-localized, dds-plain, given-localized, given-plain', async () => {
    const all = ['Data\\English\\Art\\Textures\\t.dds', 'Art\\Textures\\t.dds', 'Data\\English\\Art\\Textures\\t.tga', 'Art\\Textures\\t.tga'];
    expect(resolveTexture(await vfsOf(all), 't.tga', 'English')?.vfsPath).toBe('data/english/art/textures/t.dds');
    expect(resolveTexture(await vfsOf(all.slice(1)), 't.tga', 'English')?.vfsPath).toBe('art/textures/t.dds');
    expect(resolveTexture(await vfsOf(all.slice(2)), 't.tga', 'English')?.vfsPath).toBe('data/english/art/textures/t.tga');
    expect(resolveTexture(await vfsOf(all.slice(3)), 't.tga', 'English')?.vfsPath).toBe('art/textures/t.tga');
  });
  it('a localized TGA does not beat a plain DDS (the DDS try covers both directories first)', async () => {
    const vfs = await vfsOf(['Art\\Textures\\t.dds', 'Data\\English\\Art\\Textures\\t.tga']);
    expect(resolveTexture(vfs, 't.tga', 'English')?.vfsPath).toBe('art/textures/t.dds');
  });
  it('returns undefined for a texture that is not there', async () => {
    expect(resolveTexture(await vfsOf(['Art\\Textures\\a.dds']), 'zzz.tga', 'English')).toBeUndefined();
  });
});
