/** A one-channel image at half its size on both sides, each texel the mean of its 2 x 2 block (width and height even). */
export function halveChannel(src: Uint8Array, width: number, height: number): Uint8Array {
  const w = width >> 1, h = height >> 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const r0 = y * 2 * width, r1 = r0 + width;
    for (let x = 0; x < w; x++) {
      const i = x * 2;
      out[y * w + x] = ((src[r0 + i] as number) + (src[r0 + i + 1] as number) + (src[r1 + i] as number) + (src[r1 + i + 1] as number) + 2) >> 2;
    }
  }
  return out;
}
