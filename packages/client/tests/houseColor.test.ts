// House colour: EA's remap. Every expected value below was produced by compiling a literal C transcription of EA's code
// (colorspace.h RGB_To_HSV / HSV_To_RGB, W3DAssetManager.cpp remapAlphaTexture32Bit with DO_HUE_SHIFT, remapPalette32Bit)
// with clang -O0 -ffp-contract=off and printing its results; none comes from the TypeScript under test.
import { describe, expect, it } from 'vitest';
import {
  HOUSE_COLOR_SCALE, houseColorHex, houseColorMaterialColor, hsvToRgb, isHouseColorMesh, parseHouseColor, maskWeight, recolorMaskRgb, recolorZhcaRgba, recolorZhcdPalette,
  rgbToHsv, shouldRecolor, textureRemapFor,
} from '../src/render/houseColor';

const px = (r: number, g: number, b: number, a: number): number[] => [r, g, b, a];
const zhca = (pixel: number[], color: number): number[] => [...recolorZhcaRgba(new Uint8Array(pixel), color)];

describe('rgbToHsv / hsvToRgb (colorspace.h)', () => {
  it('matches EA for grey, primaries, wraparound and float32 rounding', () => {
    expect(rgbToHsv(0.5, 0.5, 0.5)).toEqual([-1, 0, 0.5]);
    expect(rgbToHsv(1, 0, 0)).toEqual([0, 1, 1]);
    expect(rgbToHsv(0, 1, 0)).toEqual([120, 1, 1]);
    expect(rgbToHsv(0, 0, 1)).toEqual([240, 1, 1]);
    expect(rgbToHsv(1, 0, 0.5)).toEqual([330, 1, 1]); // negative hue wraps by +360
    expect(rgbToHsv(0, 0, 0)).toEqual([-1, 0, 0]);     // max 0: saturation 0, hue undefined
    const f = Math.fround;
    expect(rgbToHsv(f(0.2), f(0.4), f(0.8))).toEqual([220, 0.75, f(0.8)]);
    expect(rgbToHsv(f(0.8), f(0.4), f(0.2))).toEqual([f(19.9999981), 0.75, f(0.8)]); // 20 would be the real-number answer
    expect(rgbToHsv(f(0.9), f(0.1), f(0.9))).toEqual([300, f(0.888888836), f(0.9)]);
  });

  it('hsvToRgb covers all six sectors, the h = 360 wrap and undefined hue', () => {
    expect(hsvToRgb(360, 1, 1)).toEqual([1, 0, 0]);
    expect(hsvToRgb(0, 1, 1)).toEqual([1, 0, 0]);
    expect(hsvToRgb(60, 1, 1)).toEqual([1, 1, 0]);
    expect(hsvToRgb(120, 0.5, 0.5)).toEqual([0.25, 0.5, 0.25]);
    expect(hsvToRgb(180, 1, 1)).toEqual([0, 1, 1]);
    expect(hsvToRgb(240, 1, 0.75)).toEqual([0, 0, 0.75]);
    expect(hsvToRgb(300, 0.25, 1)).toEqual([1, 0.75, 1]);
    expect(hsvToRgb(359, 1, 1)).toEqual([1, 0, Math.fround(0.0166668892)]);
    expect(hsvToRgb(-1, 0, 0.5)).toEqual([0.5, 0.5, 0.5]);
  });
});

describe('ZHCA remap (hue shift on pixels whose alpha is below 255)', () => {
  // [pixel in (r,g,b,a)] -> [pixel out], per colour; from the C transcription.
  const cases: Array<[number, number[], number[]]> = [
    [0xff0000, px(200, 100, 50, 0), px(200, 50, 50, 255)],
    [0xff0000, px(200, 100, 50, 254), px(200, 50, 50, 255)],
    [0xff0000, px(10, 200, 30, 128), px(200, 10, 10, 255)],
    [0xff0000, px(128, 128, 128, 0), px(128, 128, 128, 255)],
    [0xff0000, px(37, 91, 203, 1), px(203, 36, 36, 255)],
    [0xff0000, px(0, 255, 0, 0), px(255, 0, 0, 255)],
    [0xff0000, px(1, 2, 3, 4), px(3, 1, 1, 255)],
    [0x3a76d8, px(200, 100, 50, 0), px(90, 131, 200, 255)],
    [0x3a76d8, px(10, 200, 30, 128), px(61, 113, 200, 255)],
    [0x3a76d8, px(37, 91, 203, 1), px(81, 127, 203, 255)],
    [0x3a76d8, px(255, 0, 0, 0), px(68, 139, 255, 255)],
    [0x3a76d8, px(90, 60, 30, 100), px(46, 62, 90, 255)],
    [0x808080, px(200, 100, 50, 0), px(200, 200, 200, 255)], // grey house colour: hue -1, saturation 0 -> masked texels go grey
    [0x808080, px(37, 91, 203, 1), px(203, 203, 203, 255)],
    [0x00ff7f, px(200, 100, 50, 0), px(50, 200, 124, 255)],
    [0x00ff7f, px(10, 200, 30, 128), px(10, 200, 104, 255)],
    [0x000001, px(200, 100, 50, 254), px(50, 50, 200, 255)],
  ];
  it.each(cases)('colour %s: %j -> %j', (color, pixel, expected) => {
    expect(zhca(pixel, color)).toEqual(expected);
  });

  it('alpha 255 pixels are unchanged and stay opaque; alpha 0 and 254 are both recoloured; output alpha is always 255', () => {
    expect(zhca(px(200, 100, 50, 255), 0xff0000)).toEqual(px(200, 100, 50, 255));
    expect(zhca(px(200, 100, 50, 255), 0x3a76d8)).toEqual(px(200, 100, 50, 255));
    expect(zhca(px(200, 100, 50, 0), 0x3a76d8)[3]).toBe(255);
    expect(zhca(px(200, 100, 50, 254), 0x3a76d8)).toEqual(zhca(px(200, 100, 50, 0), 0x3a76d8));
  });

  it('truncates: 90,60,30 under red is 29, not the rounded 30 (REAL_TO_INT)', () => {
    expect(zhca(px(90, 60, 30, 100), 0xff0000)).toEqual(px(90, 29, 29, 255));
  });

  it('is a hue shift, not an alpha blend: a half-masked pixel lands on the colour hue at its own value, not between the two', () => {
    // alpha 128 on (10,200,30) under red keeps value 200 and takes red's hue; an alpha blend would mix ~half of 255 red into green.
    const [r, g, b] = zhca(px(10, 200, 30, 128), 0xff0000);
    expect([r, g, b]).toEqual([200, 10, 10]);
  });

  it('does not modify its input and handles an empty image', () => {
    const src = new Uint8Array(px(200, 100, 50, 0));
    recolorZhcaRgba(src, 0xff0000);
    expect([...src]).toEqual(px(200, 100, 50, 0));
    expect(recolorZhcaRgba(new Uint8Array(0), 0xff0000).length).toBe(0);
  });
});

describe('ZHCD remap (16-pixel palette in the top row only)', () => {
  const palette = (color: number): number[][] => {
    const img = new Uint8Array(16 * 2 * 4).fill(7); // 16 x 2, filler 7
    const out = recolorZhcdPalette(img, 16, color);
    return Array.from({ length: 16 }, (_, i) => [...out.slice(i * 4, i * 4 + 4)]);
  };

  it('replaces the 16 palette pixels by houseColorScale/255 x colour, truncated, alpha 255', () => {
    expect(HOUSE_COLOR_SCALE).toHaveLength(16);
    expect(palette(0x3a76d8).map((p) => p.slice(0, 3).join(','))).toEqual(
      '58,118,216 54,110,202 50,103,188 47,97,178 44,90,165 39,80,147 37,77,141 34,69,127 30,62,114 27,56,104 24,49,90 20,42,77 17,36,66 14,29,53 10,21,39 7,16,29'.split(' '));
    expect(palette(0xff0000).map((p) => p[0])).toEqual([255, 239, 223, 211, 195, 174, 167, 151, 135, 123, 107, 91, 79, 63, 47, 35]);
    expect(palette(0x808080)[0]).toEqual([128, 128, 128, 255]);
    expect(palette(0x808080)[15]).toEqual([17, 17, 17, 255]);
  });

  it('touches nothing but the palette row', () => {
    const img = new Uint8Array(16 * 2 * 4).fill(7);
    const out = recolorZhcdPalette(img, 16, 0x3a76d8);
    expect([...out.slice(64)]).toEqual(new Array(64).fill(7)); // second row untouched
    expect([...img]).toEqual(new Array(128).fill(7));          // input untouched
  });
});

describe('gating and names', () => {
  it('recolours only with OkToChangeModelColor and a non-black colour', () => {
    expect(shouldRecolor(true, 0xff0000)).toBe(true);
    expect(shouldRecolor(false, 0xff0000)).toBe(false);
    expect(shouldRecolor(true, 0x000000)).toBe(false);
    expect(shouldRecolor(true, null)).toBe(false);
    expect(shouldRecolor(true, 0xffffff)).toBe(true); // the neutral player's white is a real colour
  });

  it('picks the remap by texture name: ZHC prefix, fourth letter A or D, case-insensitive, extension and folder ignored', () => {
    expect(textureRemapFor('ZHCA_Ranger.tga')).toBe('zhca');
    expect(textureRemapFor('textures/zhcarangerbody.png')).toBe('zhca');
    expect(textureRemapFor('ZHCD_Thing')).toBe('zhcd');
    expect(textureRemapFor('zhcb_other')).toBe('none');
    expect(textureRemapFor('AVRanger')).toBeNull();
    expect(textureRemapFor('ZH')).toBeNull();
  });

  it('HOUSECOLOR meshes: the name after the first dot, or the whole name, starts with HOUSECOLOR', () => {
    expect(isHouseColorMesh('AVTANK.HOUSECOLOR01')).toBe(true);
    expect(isHouseColorMesh('housecolor')).toBe(true);
    expect(isHouseColorMesh('AVTANK.HULL')).toBe(false);
    expect(isHouseColorMesh('HOUSECOLOR.BODY')).toBe(false); // the part before the dot is the model name
    expect(isHouseColorMesh('AVTANK.HOUSE')).toBe(false);
  });

  it('vertex material colour is the colour itself; hex round-trips', () => {
    expect(houseColorMaterialColor(0xff8000)).toEqual([1, 128 / 255, 0]);
    expect(parseHouseColor('#3a76d8')).toBe(0x3a76d8);
    expect(parseHouseColor('3a76d8')).toBeNull();
    expect(parseHouseColor(null)).toBeNull();
    expect(houseColorHex(0x0a0b0c)).toBe('#0a0b0c');
  });
});

describe('mask recolour (Skin 2050 team paint, decision T)', () => {
  // 16 levels per channel: 4096 colours, spread over the whole cube, plus the primaries and greys.
  const sweep: Array<[number, number, number]> = [];
  for (let r = 0; r < 16; r++) for (let g = 0; g < 16; g++) for (let b = 0; b < 16; b++) sweep.push([r * 17, g * 17, b * 17]);
  const houses = [0xff0000, 0x3a76d8, 0x808080, 0x00ff7f, 0xff8a1f];

  it('sweeps 4096 colours', () => { expect(sweep).toHaveLength(4096); });

  it('at mask 1 it equals the ZHCA remap bit for bit, over all 4096 colours and five house colours', () => {
    let compared = 0;
    for (const house of houses) {
      for (const [r, g, b] of sweep) {
        const want = [...recolorZhcaRgba(Uint8Array.of(r, g, b, 0), house)].slice(0, 3);
        expect(recolorMaskRgb(r, g, b, 1, house)).toEqual(want);
        compared++;
      }
    }
    expect(compared).toBe(5 * 4096);
  });

  it('at mask 0 it is the identity', () => {
    for (const house of houses) for (const [r, g, b] of sweep) expect(recolorMaskRgb(r, g, b, 0, house)).toEqual([r, g, b]);
  });

  it('is not the identity at mask 1 (the sweep contains pixels the remap changes)', () => {
    expect(recolorMaskRgb(200, 100, 50, 1, 0x3a76d8)).toEqual([90, 131, 200]);
    expect(recolorMaskRgb(200, 100, 50, 1, 0x3a76d8)).not.toEqual([200, 100, 50]);
  });

  it('mixes channel by channel at a mask edge, by the smoothstep weight, and is fully recoloured from 0.4 up', () => {
    // (200,100,50) under 0x3a76d8 is (90,131,200) at mask 1. mask 0.2 is half way up the edge (weight 0.5); mask 0.4 and above is weight 1.
    expect(maskWeight(0.2)).toBe(0.5);
    expect(recolorMaskRgb(200, 100, 50, 0.2, 0x3a76d8)).toEqual([145, 116, 125]);
    expect(recolorMaskRgb(200, 100, 50, 0.1, 0x3a76d8)).toEqual([183, 105, 73]);
    for (const m of [0.4, 0.5, 0.9, 1]) expect(recolorMaskRgb(200, 100, 50, m, 0x3a76d8)).toEqual([90, 131, 200]);
    expect(maskWeight(0)).toBe(0); expect(maskWeight(0.4)).toBe(1);
  });
});
