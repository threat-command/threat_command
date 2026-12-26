import type { RawDict, RawDictValue } from '@threat-command/formats';
import { f32 } from './floats';

/** Case-insensitive access to a map dictionary (EA keys are name keys, compared without case). */
export class DictView {
  private readonly byKey = new Map<string, RawDictValue>();
  constructor(readonly entries: RawDict) {
    for (const [k, v] of entries) this.byKey.set(k.toLowerCase(), v);
  }
  has(key: string): boolean { return this.byKey.has(key.toLowerCase()); }
  get(key: string): RawDictValue | undefined { return this.byKey.get(key.toLowerCase()); }
  string(key: string): string | undefined {
    const v = this.get(key);
    return v && (v.type === 'ascii' || v.type === 'unicode') ? v.value : undefined;
  }
  int(key: string): number | undefined {
    const v = this.get(key);
    return v && v.type === 'int' ? v.value : undefined;
  }
  bool(key: string): boolean | undefined {
    const v = this.get(key);
    return v && v.type === 'bool' ? v.value : undefined;
  }
  /** Entries whose key is not in `consumed` (case-insensitive), sorted by key, as JSON-ready pairs. */
  rest(consumed: ReadonlySet<string>): { key: string; value: unknown }[] {
    return this.entries
      .filter(([k]) => !consumed.has(k.toLowerCase()))
      .map(([key, v]) => ({ key, value: v.type === 'real' ? f32(v.value) : v.value }))
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }
}
