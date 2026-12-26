// Deterministic JSON writer for packs (docs/formats/pack.md "stableJson").
//
// Rules:
//  - Plain objects keep their insertion order. Writers construct schema objects
//    in schema order, so the output follows the schema.
//  - Record-like maps (id -> value, where order must not depend on construction)
//    are passed through `sortedRecord()` and are written with keys sorted by
//    UTF-16 code unit order. A `Map` is treated the same way.
//  - Arrays keep their order; the caller makes them deterministic.
//  - 2-space indent, `\n` line ends, one trailing newline.
//  - Numbers use Number#toString (fully specified by ECMAScript); NaN and
//    Infinity are rejected, -0 is written as 0. `undefined` object fields are
//    omitted; `undefined` anywhere else is an error.

const SORTED = Symbol('gen.sortedRecord');

/** Marks a record whose keys must be written in sorted order. */
export interface SortedRecord<T = unknown> {
  readonly [SORTED]: true;
  readonly entries: ReadonlyMap<string, T>;
}

export function sortedRecord<T>(record: Readonly<Record<string, T>> | ReadonlyMap<string, T>): SortedRecord<T> {
  const entries = record instanceof Map ? record : new Map(Object.entries(record));
  return { [SORTED]: true, entries };
}

function isSortedRecord(v: unknown): v is SortedRecord {
  return typeof v === 'object' && v !== null && (v as Partial<SortedRecord>)[SORTED] === true;
}

function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function write(value: unknown, indent: string, path: string): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError(`stableJson: non-finite number at ${path}`);
      return Object.is(value, -0) ? '0' : String(value);
    case 'undefined':
    case 'function':
    case 'symbol':
    case 'bigint':
      throw new TypeError(`stableJson: unsupported ${typeof value} at ${path}`);
  }
  const inner = indent + '  ';
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const items = value.map((v, i) => inner + write(v, inner, `${path}[${i}]`));
    return `[\n${items.join(',\n')}\n${indent}]`;
  }
  let entries: [string, unknown][];
  if (isSortedRecord(value)) {
    entries = [...value.entries].sort((a, b) => compareKeys(a[0], b[0]));
  } else if (value instanceof Map) {
    entries = [...(value as Map<string, unknown>)].sort((a, b) => compareKeys(a[0], b[0]));
  } else if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    throw new TypeError(`stableJson: binary data at ${path}`);
  } else {
    entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
  }
  if (entries.length === 0) return '{}';
  const items = entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${write(v, inner, `${path}.${k}`)}`);
  return `{\n${items.join(',\n')}\n${indent}}`;
}

export function stableJson(value: unknown): string {
  return write(value, '', '$') + '\n';
}
