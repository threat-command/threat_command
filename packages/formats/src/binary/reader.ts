/** Sequential reader over a byte array. Every read past the end throws RangeError. Browser-safe. */
export class ByteReader {
  readonly bytes: Uint8Array;
  private readonly view: DataView;
  private cursor = 0;

  constructor(bytes: Uint8Array, offset = 0) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.seek(offset);
  }

  get pos(): number {
    return this.cursor;
  }
  get length(): number {
    return this.bytes.length;
  }
  get remaining(): number {
    return this.bytes.length - this.cursor;
  }

  seek(offset: number): void {
    if (!Number.isInteger(offset) || offset < 0 || offset > this.bytes.length) {
      throw new RangeError(`seek out of bounds: ${offset} (length ${this.bytes.length})`);
    }
    this.cursor = offset;
  }

  skip(n: number): void {
    this.seek(this.cursor + n);
  }

  private take(n: number): number {
    if (n < 0 || this.cursor + n > this.bytes.length) {
      throw new RangeError(`read of ${n} bytes at ${this.cursor} overruns length ${this.bytes.length}`);
    }
    const at = this.cursor;
    this.cursor += n;
    return at;
  }

  u8(): number {
    return this.view.getUint8(this.take(1));
  }
  u16le(): number {
    return this.view.getUint16(this.take(2), true);
  }
  u16be(): number {
    return this.view.getUint16(this.take(2), false);
  }
  u32le(): number {
    return this.view.getUint32(this.take(4), true);
  }
  u32be(): number {
    return this.view.getUint32(this.take(4), false);
  }
  i32le(): number {
    return this.view.getInt32(this.take(4), true);
  }
  f32le(): number {
    return this.view.getFloat32(this.take(4), true);
  }

  /** A view (not a copy) of the next `n` bytes. */
  bytesView(n: number): Uint8Array {
    const at = this.take(n);
    return this.bytes.subarray(at, at + n);
  }

  /** Four ASCII characters. */
  tag4(): string {
    const b = this.bytesView(4);
    return String.fromCharCode(b[0]!, b[1]!, b[2]!, b[3]!);
  }
}
