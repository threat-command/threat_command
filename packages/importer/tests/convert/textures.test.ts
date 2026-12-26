import { createHash } from 'node:crypto';
import { deflateSync, inflateSync } from 'node:zlib';
import { ImageDecodeError } from '@threat-command/formats';
import { buildDds, buildTga, dxtColourBlock } from '@threat-command/formats/testing';
import { describe, expect, it } from 'vitest';
import { missingTexturePng } from '../../src/convert/placeholder';
import { convertTexture, textureKey } from '../../src/convert/textures';

/** Decode an 8-bit RGB/RGBA PNG with node:zlib, independent of the encoder. */
function decodePng(png: Uint8Array): { width: number; height: number; colourType: number; rgba: number[] } {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const width = dv.getUint32(16, false);
  const height = dv.getUint32(20, false);
  const colourType = png[25]!;
  let o = 8;
  const idat: number[] = [];
  while (o < png.length) {
    const len = dv.getUint32(o, false);
    const type = String.fromCharCode(png[o + 4]!, png[o + 5]!, png[o + 6]!, png[o + 7]!);
    if (type === 'IDAT') idat.push(...png.slice(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Uint8Array.from(idat));
  const ch = colourType === 2 ? 3 : 4;
  const rgba: number[] = [];
  for (let y = 0; y < height; y++) {
    expect(raw[y * (1 + width * ch)]).toBe(0);
    for (let x = 0; x < width; x++) {
      const s = y * (1 + width * ch) + 1 + x * ch;
      rgba.push(raw[s]!, raw[s + 1]!, raw[s + 2]!, ch === 4 ? raw[s + 3]! : 255);
    }
  }
  return { width, height, colourType, rgba };
}

const RED = 0xf800;
const BLUE = 0x001f;

describe('convertTexture', () => {
  it('converts a bottom-left TGA to a top-down PNG with the right key, asset and source', () => {
    // file row 0 (bottom): blue, green; file row 1 (top): red, white (BGR order)
    const tga = buildTga({ width: 2, height: 2, type: 2, bpp: 24, pixels: [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255] });
    const t = convertTexture('Art\\Textures\\AVLeopard.tga', 'art/textures/avleopard.tga', tga);
    expect(t.key).toBe('avleopard');
    expect(t.asset).toBe('textures/avleopard.png');
    expect(t.source).toBe('art/textures/avleopard.tga');
    expect([t.width, t.height]).toEqual([2, 2]);
    const png = decodePng(t.png);
    expect(png.colourType).toBe(2);
    expect(png.rgba).toEqual([255, 0, 0, 255, 255, 255, 255, 255, 0, 0, 255, 255, 0, 255, 0, 255]);
  });

  it('converts DXT1 DDS, using RGB when opaque and RGBA when the block has transparent texels', () => {
    const opaque = buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: dxtColourBlock(RED, BLUE, new Array(16).fill(0)) });
    const a = convertTexture('x.tga', 'art/textures/x.dds', opaque);
    expect(decodePng(a.png).colourType).toBe(2);
    expect(decodePng(a.png).rgba.slice(0, 4)).toEqual([255, 0, 0, 255]);
    // c0 <= c1 and index 3: transparent black
    const cut = buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: dxtColourBlock(BLUE, RED, new Array(16).fill(3)) });
    const b = convertTexture('x.tga', 'art/textures/x.dds', cut);
    const p = decodePng(b.png);
    expect(p.colourType).toBe(6);
    expect(p.rgba.slice(0, 4)).toEqual([0, 0, 0, 0]);
    expect([b.width, b.height]).toEqual([4, 4]);
  });

  it('detects DDS by its magic even under a .tga path, and falls back to TGA for other extensions', () => {
    const dds = buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: dxtColourBlock(RED, RED, new Array(16).fill(0)) });
    expect(convertTexture('a', 'art/textures/a.tga', dds).width).toBe(4);
    const tga = buildTga({ width: 1, height: 1, type: 2, bpp: 24, pixels: [1, 2, 3] });
    expect(decodePng(convertTexture('a', 'art/textures/a.bin', tga).png).rgba).toEqual([3, 2, 1, 255]);
  });

  it('is deterministic: the same input gives the same PNG bytes', () => {
    const dds = buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: dxtColourBlock(RED, BLUE, Array.from({ length: 16 }, (_, i) => i % 4)) });
    const one = convertTexture('t', 'art/textures/t.dds', dds).png;
    const two = convertTexture('t', 'art/textures/t.dds', dds).png;
    expect(Array.from(one)).toEqual(Array.from(two));
    expect(createHash('sha256').update(one).digest('hex')).toHaveLength(64);
  });

  it('uses the injected deflate (node zlib in the CLI): different bytes, identical pixels', () => {
    const tga = buildTga({ width: 8, height: 8, type: 2, bpp: 24, descriptor: 0x20, pixels: new Array(8 * 8 * 3).fill(7) });
    const stored = convertTexture('t', 'art/textures/t.tga', tga);
    const real = convertTexture('t', 'art/textures/t.tga', tga, (z) => deflateSync(z, { level: 9 }));
    expect(real.png.length).toBeLessThan(stored.png.length);
    expect(decodePng(real.png).rgba).toEqual(decodePng(stored.png).rgba);
  });

  it('throws ImageDecodeError for an undecodable image', () => {
    expect(() => convertTexture('t', 'art/textures/t.tga', Uint8Array.of(1, 2, 3))).toThrow(ImageDecodeError);
    expect(() => convertTexture('t', 'art/textures/t.dds', Uint8Array.of(1, 2, 3))).toThrow(ImageDecodeError);
  });
});

describe('textureKey', () => {
  it.each([
    ['AVLeopard.tga', 'avleopard'],
    ['Art\\Textures\\AVLeopard.tga', 'avleopard'],
    ['art/textures/ZHCA_Ranger.DDS', 'zhca_ranger'],
    ['CBMogdis07 _RS.tga', 'cbmogdis07 _rs'],
    ['noextension', 'noextension'],
  ])('%s -> %s', (name, key) => expect(textureKey(name)).toBe(key));
});

describe('missingTexturePng', () => {
  it('is an 8x8 magenta/black checker, deterministic', () => {
    const png = missingTexturePng();
    const d = decodePng(png);
    expect([d.width, d.height, d.colourType]).toEqual([8, 8, 2]);
    const px = (x: number, y: number) => d.rgba.slice((y * 8 + x) * 4, (y * 8 + x) * 4 + 4);
    expect(px(0, 0)).toEqual([255, 0, 255, 255]);
    expect(px(1, 1)).toEqual([255, 0, 255, 255]);
    expect(px(2, 0)).toEqual([0, 0, 0, 255]);
    expect(px(0, 2)).toEqual([0, 0, 0, 255]);
    expect(px(2, 2)).toEqual([255, 0, 255, 255]);
    expect(Array.from(missingTexturePng())).toEqual(Array.from(png));
  });
});
