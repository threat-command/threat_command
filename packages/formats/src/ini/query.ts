import type { IniBlock, IniField } from './parse';

/** All fields of `block` named `key` (case-insensitive), in document order. Nested blocks are not searched. */
export function fields(block: IniBlock, key: string): IniField[] {
  const k = key.toLowerCase();
  const out: IniField[] = [];
  for (const e of block.entries) if (e.kind === 'field' && e.key.toLowerCase() === k) out.push(e);
  return out;
}

/** The last field named `key` (the engine overwrites on repeats). */
export function field(block: IniBlock, key: string): IniField | undefined {
  const k = key.toLowerCase();
  for (let i = block.entries.length - 1; i >= 0; i--) {
    const e = block.entries[i]!;
    if (e.kind === 'field' && e.key.toLowerCase() === k) return e;
  }
  return undefined;
}

/** Direct child blocks of `type` (case-insensitive), in document order. */
export function blocks(block: IniBlock, type: string): IniBlock[] {
  const t = type.toLowerCase();
  const out: IniBlock[] = [];
  for (const e of block.entries) if (e.kind === 'block' && e.type.toLowerCase() === t) out.push(e);
  return out;
}
