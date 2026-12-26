import { describe, expect, it } from 'vitest';
import { ByteWriter } from '../../src/binary/writer';
import { parseCsf } from '../../src/csf/csf';

const ID = { CSF: 0x43534620, LBL: 0x4c424c20, STR: 0x53545220, STRW: 0x53545257 };

function writeString(w: ByteWriter, text: string, wave?: string): void {
  w.u32le(wave === undefined ? ID.STR : ID.STRW).u32le(text.length);
  for (let i = 0; i < text.length; i++) w.u16le(~text.charCodeAt(i) & 0xffff);
  if (wave !== undefined) w.u32le(wave.length).ascii(wave);
}
function writeLabel(w: ByteWriter, label: string, strings: Array<[string, string?]>): void {
  w.u32le(ID.LBL).u32le(strings.length).u32le(label.length).ascii(label);
  for (const [t, wave] of strings) writeString(w, t, wave);
}
function csf(build: (w: ByteWriter) => void, language = 0): Uint8Array {
  const w = new ByteWriter();
  w.u32le(ID.CSF).u32le(3).u32le(0).u32le(0).u32le(0).u32le(language);
  build(w);
  return w.toUint8Array();
}

describe('parseCsf', () => {
  const bytes = csf((w) => {
    writeLabel(w, 'OBJECT:Crusader', [['Crusader Tank']]);
    writeLabel(w, 'GUI:Hello', [['Hi é中', 'hello.wav']]);
    writeLabel(w, 'OBJECT:Two', [['first'], ['second']]);
  }, 7);

  it('decodes bitwise-NOT UTF-16 text, including STRW and non-ASCII', () => {
    const t = parseCsf(bytes);
    expect(t.size).toBe(3);
    expect(t.language).toBe(7);
    expect(t.get('OBJECT:Crusader')).toBe('Crusader Tank');
    expect(t.get('GUI:Hello')).toBe('Hi é中');
  });
  it('is case-insensitive on labels and returns undefined for unknown ones', () => {
    const t = parseCsf(bytes);
    expect(t.get('object:CRUSADER')).toBe('Crusader Tank');
    expect(t.get('OBJECT:Nope')).toBeUndefined();
  });
  it('uses only the first string of a label', () => {
    expect(parseCsf(bytes).get('OBJECT:Two')).toBe('first');
  });
  it('the stored bytes really are NOT-ed (a plain-UTF-16 decode would differ)', () => {
    const a = csf((w) => writeLabel(w, 'L', [['A']]));
    // Last two bytes of the file are the string unit for "A": ~0x0041 = 0xFFBE.
    expect(Array.from(a.subarray(a.length - 2))).toEqual([0xbe, 0xff]);
    expect(parseCsf(a).get('L')).toBe('A');
  });
  it('rejects a file without the CSF header', () => {
    expect(() => parseCsf(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]))).toThrow(/not a CSF/);
    expect(() => parseCsf(new Uint8Array(3))).toThrow(/not a CSF/);
  });
  it('keeps the labels read before a truncated tail', () => {
    const full = csf((w) => {
      writeLabel(w, 'KEEP', [['kept']]);
      writeLabel(w, 'LOST', [['lost text here']]);
    });
    const t = parseCsf(full.subarray(0, full.length - 10));
    expect(t.get('KEEP')).toBe('kept');
    expect(t.get('LOST')).toBeUndefined();
    expect(t.size).toBe(1);
  });
});
