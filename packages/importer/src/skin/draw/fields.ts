// Owner: WP-B. Small readers for the INI fields of a draw module or an object: the module-level keys the visual-states v1 builders take (docs/formats/visual-states-v1.md).
import type { IniBlock, IniField } from '@threat-command/formats';

/** Lowercase key to the field's values joined by a space; the last occurrence of a key wins (as `INI::initFromINI` does for scalars). */
export type Fields = ReadonlyMap<string, string>;

export function fieldsOfBlock(block: IniBlock): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of block.entries) if (e.kind === 'field') out.set(e.key.toLowerCase(), e.values.join(' '));
  return out;
}

/** The same, from a resolved field table (`ObjectIndex.fieldsOf`). */
export function fieldsOfTable(table: ReadonlyMap<string, IniField>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, f] of table) out.set(k, f.values.join(' '));
  return out;
}

export function real(f: Fields, key: string, fallback: number): number {
  const v = f.get(key.toLowerCase());
  if (v === undefined) return fallback;
  const n = Number(v.split(/\s+/)[0]);
  return Number.isFinite(n) ? n : fallback;
}

export function boolean(f: Fields, key: string, fallback: boolean): boolean {
  const v = f.get(key.toLowerCase());
  return v === undefined ? fallback : /^(yes|true|1)$/i.test(v.trim());
}

/** A string value; `None` and empty are null. */
export function text(f: Fields, key: string): string | null {
  const v = f.get(key.toLowerCase());
  if (v === undefined) return null;
  const t = v.trim();
  return t === '' || t.toLowerCase() === 'none' ? null : t;
}

/** `R:255 G:0 B:180 A:120` as 0..1 components (alpha defaults to 1). */
export function color(f: Fields, key: string, fallback: [number, number, number, number]): [number, number, number, number] {
  const v = f.get(key.toLowerCase());
  if (v === undefined) return fallback;
  const out: [number, number, number, number] = [0, 0, 0, 1];
  let any = false;
  for (const tok of v.split(/\s+/)) {
    const m = /^([rgba]):(-?\d+(?:\.\d+)?)$/i.exec(tok);
    if (m === null) continue;
    any = true;
    const i = 'rgba'.indexOf((m[1] as string).toLowerCase());
    out[i] = Math.max(0, Math.min(1, Number(m[2]) / 255));
  }
  return any ? out : fallback;
}

/** `parseDurationUnsignedInt`: milliseconds to logic frames (30 per second), rounded up. */
export function durationFrames(f: Fields, key: string, fallbackFrames: number): number {
  const v = f.get(key.toLowerCase());
  if (v === undefined) return fallbackFrames;
  const n = Number(v.split(/\s+/)[0]);
  return Number.isFinite(n) ? Math.ceil((n * 30) / 1000) : fallbackFrames;
}

export const LOGIC_FRAMES_PER_SECOND = 30;
