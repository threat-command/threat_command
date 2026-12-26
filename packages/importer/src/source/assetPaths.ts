import type { Vfs, VfsFile } from '@threat-command/formats';

/*
 * Asset path resolution, as the game does it (plan section 3.2). Every lookup tries the localized
 * directory first (`Data/<Language>/Art/...`) and then the plain one (`Art/...`).
 */

export interface ResolvedAsset {
  /** normalized VFS key of the file that was found */
  readonly vfsPath: string;
  /** VFS archive name that supplied it */
  readonly archive: string;
  readonly size: number;
  /** lowercase extension without the dot: 'w3d', 'dds', 'tga' */
  readonly kind: string;
}

const extOf = (path: string): string => {
  const i = path.lastIndexOf('.');
  return i === -1 ? '' : path.slice(i + 1).toLowerCase();
};

const asResolved = (f: VfsFile): ResolvedAsset => ({ vfsPath: f.key, archive: f.archive, size: f.size, kind: extOf(f.key) });

function firstOf(vfs: Vfs, candidates: readonly string[]): ResolvedAsset | undefined {
  for (const c of candidates) {
    const f = vfs.get(c);
    if (f) return asResolved(f);
  }
  return undefined;
}

const w3dDirs = (language: string): string[] => [`data/${language}/art/w3d/`, 'art/w3d/'];
const textureDirs = (language: string): string[] => [`data/${language}/art/textures/`, 'art/textures/'];

/** `GameFileClass::Set_Name`: a model named `AVLeopard` is `<dir>/avleopard.w3d`. */
export function resolveModel(vfs: Vfs, name: string, language: string): ResolvedAsset | undefined {
  const stem = name.replace(/\.w3d$/i, '');
  return firstOf(vfs, w3dDirs(language).map((d) => `${d}${stem}.w3d`));
}

/**
 * `WW3DAssetManager::Get_HAnim`: the animation `H.A` lives in the file named by the text after the
 * FIRST dot (`A.w3d`); a name without a dot is its own file stem.
 */
export function animationFileStem(animName: string): string {
  const dot = animName.indexOf('.');
  return dot === -1 ? animName : animName.slice(dot + 1);
}
export function resolveAnimationFile(vfs: Vfs, animName: string, language: string): ResolvedAsset | undefined {
  return resolveModel(vfs, animationFileStem(animName), language);
}

/**
 * `DDSFileClass` + `TextureLoadTaskClass::Begin_Load`: DDS first (the extension replaced by `.dds`),
 * then the name as given (normally `.tga`); each try looks in the localized directory, then the plain one.
 */
export function resolveTexture(vfs: Vfs, name: string, language: string): ResolvedAsset | undefined {
  const dot = name.lastIndexOf('.');
  const stem = dot === -1 ? name : name.slice(0, dot);
  const dirs = textureDirs(language);
  return firstOf(vfs, [...dirs.map((d) => `${d}${stem}.dds`), ...dirs.map((d) => `${d}${name}`)]);
}
