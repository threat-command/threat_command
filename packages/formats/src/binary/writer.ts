/** Growable little/big-endian byte writer. Browser-safe. */
export class ByteWriter {
  private buf: Uint8Array;
  private view: DataView;
  private len = 0;

  constructor(initialCapacity = 256) {
    this.buf = new Uint8Array(Math.max(16, initialCapacity));
    this.view = new DataView(this.buf.buffer);
  }

  get length(): number {
    return this.len;
  }

  private reserve(n: number): number {
    const need = this.len + n;
    if (need > this.buf.length) {
      let cap = this.buf.length * 2;
      while (cap < need) cap *= 2;
      const next = new Uint8Array(cap);
      next.set(this.buf.subarray(0, this.len));
      this.buf = next;
      this.view = new DataView(next.buffer);
    }
    const at = this.len;
    this.len = need;
    return at;
  }

  u8(v: number): this {
    const at = this.reserve(1);
    this.view.setUint8(at, v);
    return this;
  }
  u16le(v: number): this {
    const at = this.reserve(2);
    this.view.setUint16(at, v, true);
    return this;
  }
  u16be(v: number): this {
    const at = this.reserve(2);
    this.view.setUint16(at, v, false);
    return this;
  }
  u32le(v: number): this {
    const at = this.reserve(4);
    this.view.setUint32(at, v, true);
    return this;
  }
  u32be(v: number): this {
    const at = this.reserve(4);
    this.view.setUint32(at, v, false);
    return this;
  }
  f32le(v: number): this {
    const at = this.reserve(4);
    this.view.setFloat32(at, v, true);
    return this;
  }
  bytes(b: Uint8Array): this {
    const at = this.reserve(b.length); // may replace this.buf, so read it afterwards
    this.buf.set(b, at);
    return this;
  }
  /** One byte per char (char codes above 0xff are masked to a byte). */
  ascii(s: string): this {
    const at = this.reserve(s.length);
    for (let i = 0; i < s.length; i++) this.buf[at + i] = s.charCodeAt(i) & 0xff;
    return this;
  }

  /** Overwrite a u32 already written (size back-patching). */
  patchU32le(at: number, v: number): void {
    this.view.setUint32(at, v, true);
  }
  patchU32be(at: number, v: number): void {
    this.view.setUint32(at, v, false);
  }

  /** A copy of everything written so far. */
  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}
