// SHA-256 hex (docs/plans/maps-2050.md section 8). SubtleCrypto exists in Node 24 and in every target browser, in a worker too.

type Subtle = { digest(algo: string, data: Uint8Array): Promise<ArrayBuffer> };

export async function sha256Hex(...parts: readonly Uint8Array[]): Promise<string> {
  const subtle = (globalThis as unknown as { crypto?: { subtle?: Subtle } }).crypto?.subtle;
  if (subtle === undefined) throw new Error('sha256Hex: SubtleCrypto is not available in this environment');
  let total = 0;
  for (const p of parts) total += p.length;
  const all = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.length;
  }
  const digest = new Uint8Array(await subtle.digest('SHA-256', all));
  let hex = '';
  for (const b of digest) hex += (b < 16 ? '0' : '') + b.toString(16);
  return hex;
}

const enc = new TextEncoder();
export const utf8 = (s: string): Uint8Array => enc.encode(s);
