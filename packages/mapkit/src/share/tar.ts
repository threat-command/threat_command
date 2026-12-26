// A POSIX ustar tar, the container of a `.tcmap` (docs/plans/maps-2050.md 7). The writer makes plain files only, with a fixed time and mode, so the same files always give the same bytes.
// The reader is for UNTRUSTED input: it accepts regular files with plain names and nothing else, and bounds every size before it reads.

export interface TarLimits {
  /** Whole archive, bytes. */
  maxBytes: number;
  maxEntries: number;
  /** One member, bytes. */
  maxMember: number;
}

export const TCMAP_LIMITS: TarLimits = { maxBytes: 32 * 1024 * 1024, maxEntries: 16, maxMember: 32 * 1024 * 1024 };
/** A member name: no path, no `..`, nothing but these characters. */
export const MEMBER_NAME = /^[a-z0-9._-]+$/;

const enc = new TextEncoder();
const dec = new TextDecoder();

export class TarError extends Error {
  constructor(message: string) { super(message); this.name = 'TarError'; }
}

const octal = (n: number, width: number): string => `${n.toString(8).padStart(width - 1, '0')}\0`;

export function writeTar(files: Readonly<Record<string, Uint8Array>>): Uint8Array {
  const names = Object.keys(files).sort();
  let total = 1024;
  for (const n of names) total += 512 + Math.ceil((files[n] as Uint8Array).length / 512) * 512;
  const out = new Uint8Array(total);
  let at = 0;
  for (const name of names) {
    if (!MEMBER_NAME.test(name) || name.length > 100) throw new TarError(`"${name}" is not a plain member name`);
    const data = files[name] as Uint8Array;
    const h = out.subarray(at, at + 512);
    const put = (off: number, s: string): void => { h.set(enc.encode(s), off); };
    put(0, name);
    put(100, '0000644\0');
    put(108, '0000000\0');
    put(116, '0000000\0');
    put(124, octal(data.length, 12));
    put(136, octal(0, 12));
    put(148, '        ');
    put(156, '0');
    put(257, 'ustar\0');
    put(263, '00');
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += h[i] as number;
    put(148, `${sum.toString(8).padStart(6, '0')}\0 `);
    out.set(data, at + 512);
    at += 512 + Math.ceil(data.length / 512) * 512;
  }
  return out;
}

function field(b: Uint8Array, off: number, len: number): string {
  let end = off;
  while (end < off + len && b[end] !== 0) end++;
  return dec.decode(b.subarray(off, end));
}

function parseOctal(s: string, what: string): number {
  const t = s.trim();
  if (!/^[0-7]+$/.test(t)) throw new TarError(`the archive has a bad ${what}`);
  return parseInt(t, 8);
}

/** Reads a tar. Refuses links, devices, directories, extended headers, names with a path, an unknown checksum, and any size past the limits, naming what it saw. */
export function readTar(bytes: Uint8Array, limits: TarLimits = TCMAP_LIMITS): Record<string, Uint8Array> {
  if (bytes.length > limits.maxBytes) throw new TarError(`the file is ${(bytes.length / 1048576).toFixed(1)} MB; a map file is at most ${limits.maxBytes / 1048576} MB`);
  if (bytes.length < 512) throw new TarError('the file is not a map file (too short)');
  const out: Record<string, Uint8Array> = {};
  let at = 0;
  let entries = 0;
  while (at + 512 <= bytes.length) {
    const h = bytes.subarray(at, at + 512);
    if (h.every((v) => v === 0)) break;
    if (field(h, 257, 5) !== 'ustar') throw new TarError('the file is not a map file (not a ustar archive)');
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (h[i] as number);
    if (parseOctal(field(h, 148, 8), 'checksum') !== sum) throw new TarError('the file is damaged (a header checksum is wrong)');
    const type = h[156] === 0 ? '0' : String.fromCharCode(h[156] as number);
    if (type !== '0') throw new TarError(`the file holds an entry of type "${type}" (a link, a folder or an extended header); only plain files are accepted`);
    if (field(h, 345, 155) !== '') throw new TarError('the file holds a member with a path prefix');
    const name = field(h, 0, 100);
    if (!MEMBER_NAME.test(name)) throw new TarError(`the file holds a member named "${name}"; names are lower-case letters, digits, dot, dash and underscore only, with no path`);
    if (name in out) throw new TarError(`the file holds "${name}" twice`);
    if (++entries > limits.maxEntries) throw new TarError(`the file holds more than ${limits.maxEntries} members`);
    const size = parseOctal(field(h, 124, 12), 'size');
    if (size > limits.maxMember) throw new TarError(`"${name}" is ${(size / 1048576).toFixed(1)} MB, over the limit`);
    const start = at + 512;
    if (start + size > bytes.length) throw new TarError(`"${name}" runs past the end of the file`);
    out[name] = bytes.slice(start, start + size);
    at = start + Math.ceil(size / 512) * 512;
  }
  return out;
}
