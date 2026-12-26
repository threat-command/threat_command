// `MappedImage` INI blocks (Data/INI/MappedImages/**, EA `Image::m_imageFieldParseTable`, Image.cpp:41-127):
//
//   MappedImage SAPowerPlant
//     Texture = SAUserInterface512_001.tga
//     TextureWidth = 512
//     TextureHeight = 512
//     Coords = Left:367 Top:393 Right:487 Bottom:489
//     Status = NONE | ROTATED_90_CLOCKWISE
//   End
//
// The stored rectangle is [Left, Right) x [Top, Bottom): EA sizes the image as `Right - Left` by `Bottom - Top`
// (`parseImageCoords`) and, for a rotated image, swaps width and height (`parseImageStatus`).
import type { UiImageV0 } from '@threat-command/packs';

export interface MappedImageDef {
  name: string;
  /** Texture file name as written (`SAUserInterface512_001.tga`). */
  texture: string;
  textureWidth: number;
  textureHeight: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  rotated: boolean;
}

/** Parses every complete `MappedImage` block of one INI file. Blocks without a texture or coordinates are skipped. */
export function parseMappedImages(text: string): MappedImageDef[] {
  const out: MappedImageDef[] = [];
  let cur: Partial<MappedImageDef> & { name: string } | null = null;
  const finish = (): void => {
    if (cur === null) return;
    const c = cur;
    cur = null;
    if (c.texture === undefined || c.left === undefined || c.top === undefined || c.right === undefined || c.bottom === undefined) return;
    out.push({
      name: c.name, texture: c.texture, textureWidth: c.textureWidth ?? 0, textureHeight: c.textureHeight ?? 0,
      left: c.left, top: c.top, right: c.right, bottom: c.bottom, rotated: c.rotated ?? false,
    });
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    if (line === '') continue;
    const head = /^MappedImage\s+(\S+)/i.exec(line);
    if (head) { finish(); cur = { name: head[1] as string }; continue; }
    if (cur === null) continue;
    if (/^End$/i.test(line)) { finish(); continue; }
    const kv = /^(\w+)\s*=\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = (kv[1] as string).toLowerCase();
    const value = (kv[2] as string).trim();
    if (key === 'texture') cur.texture = value;
    else if (key === 'texturewidth') cur.textureWidth = Number.parseInt(value, 10);
    else if (key === 'textureheight') cur.textureHeight = Number.parseInt(value, 10);
    else if (key === 'coords') {
      const n = (label: string): number | undefined => {
        const m = new RegExp(`${label}:\\s*(-?\\d+)`, 'i').exec(value);
        return m ? Number.parseInt(m[1] as string, 10) : undefined;
      };
      const l = n('Left'), t = n('Top'), r = n('Right'), b = n('Bottom');
      if (l !== undefined && t !== undefined && r !== undefined && b !== undefined) { cur.left = l; cur.top = t; cur.right = r; cur.bottom = b; }
    } else if (key === 'status') cur.rotated = /ROTATED_90_CLOCKWISE/i.test(value);
  }
  finish();
  return out;
}

/** Lowercase stem of a texture file name: `SAUserInterface512_001.tga` -> `sauserinterface512_001`. */
export const atlasIdOf = (texture: string): string => texture.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').toLowerCase();

/** The pack entry for an image: the atlas id plus the rectangle in pixels. */
export function imageEntry(def: MappedImageDef): UiImageV0 {
  return { name: def.name, atlas: atlasIdOf(def.texture), rect: [def.left, def.top, def.right - def.left, def.bottom - def.top], rotated: def.rotated };
}
