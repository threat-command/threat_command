export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  /** RGBA8, row 0 = top */
  readonly data: Uint8Array;
}

/** Thrown by the TGA and DDS decoders for malformed or unsupported files. */
export class ImageDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageDecodeError';
  }
}
