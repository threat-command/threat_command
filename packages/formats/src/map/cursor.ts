// Bounds-checked reader over one chunk payload. Every overrun is a MapFormatError carrying the file offset.
import { decodeLatin1 } from '../binary/text';
import { MapFormatError, type RawDict, type RawDictValue } from './types';

export class ChunkCursor {
  private readonly view: DataView;
  pos: number;

  constructor(
    readonly bytes: Uint8Array,
    start: number,
    readonly end: number,
    /** Chunk and dict-key names from the file's `CkMp` table. */
    readonly toc: ReadonlyMap<number, string>,
    /** Used in error messages. */
    readonly what: string,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = start;
  }

  get remaining(): number {
    return this.end - this.pos;
  }

  fail(message: string): never {
    throw new MapFormatError(`${this.what}: ${message}`, this.pos);
  }

  private take(n: number): number {
    if (n < 0 || this.pos + n > this.end) this.fail(`read of ${n} bytes at ${this.pos} overruns the chunk (ends at ${this.end})`);
    const at = this.pos;
    this.pos += n;
    return at;
  }

  u8(): number {
    return this.view.getUint8(this.take(1));
  }
  u16(): number {
    return this.view.getUint16(this.take(2), true);
  }
  i16(): number {
    return this.view.getInt16(this.take(2), true);
  }
  i32(): number {
    return this.view.getInt32(this.take(4), true);
  }
  u32(): number {
    return this.view.getUint32(this.take(4), true);
  }
  f32(): number {
    return this.view.getFloat32(this.take(4), true);
  }
  /** A view (not a copy) of the next `n` bytes. */
  raw(n: number): Uint8Array {
    const at = this.take(n);
    return this.bytes.subarray(at, at + n);
  }
  i16Array(n: number): Int16Array {
    if (n < 0) this.fail(`negative array length ${n}`);
    const at = this.take(n * 2);
    const out = new Int16Array(n);
    for (let i = 0; i < n; i++) out[i] = this.view.getInt16(at + i * 2, true);
    return out;
  }
  /** `u16 len` + `len` ASCII bytes. */
  ascii(): string {
    const len = this.u16();
    return len === 0 ? '' : decodeLatin1(this.raw(len));
  }
  /** `u16 len` + `len` UTF-16LE code units. */
  unicode(): string {
    const len = this.u16();
    const at = this.take(len * 2);
    let s = '';
    for (let i = 0; i < len; i++) s += String.fromCharCode(this.view.getUint16(at + i * 2, true));
    return s;
  }
  /** `u16 count`, then `count` x `{ i32 (nameId << 8 | type), value }`. File order kept. */
  dict(): RawDict {
    const count = this.u16();
    const out: RawDict = [];
    for (let i = 0; i < count; i++) {
      const keyAndType = this.i32();
      const type = keyAndType & 0xff;
      const id = keyAndType >> 8;
      const key = this.toc.get(id) ?? `#${id}`;
      let value: RawDictValue;
      switch (type) {
        case 0: value = { type: 'bool', value: this.u8() !== 0 }; break;
        case 1: value = { type: 'int', value: this.i32() }; break;
        case 2: value = { type: 'real', value: this.f32() }; break;
        case 3: value = { type: 'ascii', value: this.ascii() }; break;
        case 4: value = { type: 'unicode', value: this.unicode() }; break;
        default: this.fail(`dict entry '${key}' has unknown type ${type}`);
      }
      out.push([key, value]);
    }
    return out;
  }
  /** The parser must end exactly at the chunk end (EA asserts this in debug builds). */
  assertConsumed(): void {
    if (this.pos !== this.end) throw new MapFormatError(`${this.what}: chunk not consumed exactly, ${this.end - this.pos} bytes left unread at ${this.pos}`, this.pos);
  }
}
