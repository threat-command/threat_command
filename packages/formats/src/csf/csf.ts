import { ByteReader } from '../binary/reader';
import { decodeLatin1 } from '../binary/text';

/*
 * CSF string table (GameTextManager::parseCSF in GameText.cpp). Little-endian throughout; the four-char
 * ids are stored as ints, so the bytes on disk read ' FSC', ' LBL', ' RTS', 'WRTS'.
 *   header (24 bytes): id 'CSF ', version, label count, string count, skip, language id
 *   per label: 'LBL ', string count, label length, label bytes (ASCII)
 *     per string: 'STR ' or 'STRW', length in UTF-16 units, units each bitwise-NOT; STRW adds
 *     a wave-file length and ASCII name.
 * Like the game, only the first string of a label is used, and a bad id ends the table silently.
 */
const ID_CSF = 0x43534620;
const ID_LBL = 0x4c424c20;
const ID_STR = 0x53545220;
const ID_STRW = 0x53545257;

export interface CsfTable {
  readonly language: number;
  get(label: string): string | undefined;
  readonly size: number;
}

/** Case-insensitive labels. Throws on a bad header; stops quietly at a malformed record, as the game does. */
export function parseCsf(bytes: Uint8Array): CsfTable {
  const r = new ByteReader(bytes);
  if (bytes.length < 24 || r.u32le() !== ID_CSF) throw new Error('not a CSF file: bad header');
  r.skip(16); // version, label count, string count, skip
  const language = r.u32le();

  const map = new Map<string, string>();
  try {
    while (r.remaining >= 12) {
      if (r.u32le() !== ID_LBL) break;
      const stringCount = r.u32le();
      const label = decodeLatin1(r.bytesView(r.u32le()));
      let first: string | undefined;
      for (let n = 0; n < stringCount; n++) {
        const id = r.u32le();
        if (id !== ID_STR && id !== ID_STRW) return finish();
        const units = r.u32le();
        const raw = r.bytesView(units * 2);
        if (n === 0) {
          let s = '';
          for (let i = 0; i < units; i++) s += String.fromCharCode(~(raw[i * 2]! | (raw[i * 2 + 1]! << 8)) & 0xffff);
          first = s;
        }
        if (id === ID_STRW) r.skip(r.u32le());
      }
      const key = label.toLowerCase();
      if (first !== undefined && !map.has(key)) map.set(key, first);
    }
  } catch (e) {
    if (!(e instanceof RangeError)) throw e; // truncated tail: keep what parsed
  }
  return finish();

  function finish(): CsfTable {
    return { language, size: map.size, get: (label) => map.get(label.toLowerCase()) };
  }
}
