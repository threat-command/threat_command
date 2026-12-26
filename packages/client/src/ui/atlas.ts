// Cameo atlases (docs/formats/ui.md `ui/images.json`): cropping a mapped image out of its atlas page. Pure: RGBA bytes in, RGBA
// bytes out; the DOM side decodes the PNG and puts the result on a canvas.

/** RGBA8, row 0 = top (the shape of `RgbaImage` in @threat-command/formats, structurally). */
export interface PixelImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}

/** Where an image sits on its atlas page, as `ui/images.json` stores it. */
export interface ImageRef {
  readonly atlas: string;
  /** x, y, width, height of the stored rectangle, in page pixels. */
  readonly rect: readonly [number, number, number, number];
  readonly rotated: boolean;
}

/** Size of the picture: a rotated image was turned a quarter turn to fit the page, so it is as wide as the stored rectangle is high. */
export function imageSize(ref: ImageRef): { width: number; height: number } {
  return ref.rotated ? { width: ref.rect[3], height: ref.rect[2] } : { width: ref.rect[2], height: ref.rect[3] };
}

/**
 * Crops `ref` out of the atlas page and returns the picture the way it is meant to be seen.
 *
 * `ROTATED_90_CLOCKWISE` means ImagePacker rotated the artwork a quarter turn clockwise before packing it (EA `Image::parseImageStatus`
 * swaps the image's width and height for it). The picture is recovered by a quarter turn counter-clockwise: for a stored rectangle
 * `w` wide and `h` high the picture is `h` wide and `w` high, and `out(x, y) = page(rect.x + (w - 1 - y), rect.y + x)`.
 */
export function cropAtlas(atlas: PixelImage, ref: ImageRef): PixelImage {
  const [rx, ry, w, h] = ref.rect;
  if (rx < 0 || ry < 0 || w < 1 || h < 1 || rx + w > atlas.width || ry + h > atlas.height) {
    throw new RangeError(`image rectangle ${rx},${ry} ${w}x${h} is outside the ${atlas.width}x${atlas.height} atlas "${ref.atlas}"`);
  }
  const { width, height } = imageSize(ref);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = ref.rotated ? rx + (w - 1 - y) : rx + x;
      const py = ref.rotated ? ry + x : ry + y;
      const from = (py * atlas.width + px) * 4;
      const to = (y * width + x) * 4;
      data[to] = atlas.data[from] as number;
      data[to + 1] = atlas.data[from + 1] as number;
      data[to + 2] = atlas.data[from + 2] as number;
      data[to + 3] = atlas.data[from + 3] as number;
    }
  }
  return { width, height, data };
}
