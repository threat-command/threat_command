// Canonical JSON of `map.json` (docs/plans/maps-2050.md 3.4): keys in schema (insertion) order, two-space indent, and every element of an entity array on ONE line,
// so a moved object, path or polygon is a one-line diff. One writer, used by the CLI and the browser; `parseCanonical` is JSON.parse (the format is plain JSON).
// Numbers are written with Number#toString (fully specified by ECMAScript), so every engine writes the same bytes for the same values; -0 is written as 0.

const SCALAR = (v: unknown): boolean => v === null || typeof v !== 'object';

function scalar(v: unknown, path: string): string {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'string': return JSON.stringify(v);
    case 'boolean': return v ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(v)) throw new TypeError(`canonicalJson: non-finite number at ${path}`);
      return Object.is(v, -0) ? '0' : String(v);
    default: throw new TypeError(`canonicalJson: unsupported ${typeof v} at ${path}`);
  }
}

/** The whole value on one line: arrays as `[a, b]`, objects as `{ "k": v, ... }`. */
function inline(v: unknown, path: string): string {
  if (SCALAR(v)) return scalar(v, path);
  if (Array.isArray(v)) return `[${v.map((x, i) => inline(x, `${path}[${i}]`)).join(', ')}]`;
  const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
  if (entries.length === 0) return '{}';
  return `{ ${entries.map(([k, x]) => `${JSON.stringify(k)}: ${inline(x, `${path}.${k}`)}`).join(', ')} }`;
}

function write(v: unknown, indent: string, path: string): string {
  if (SCALAR(v)) return scalar(v, path);
  const inner = `${indent}  `;
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    // an array of scalars (a point, a list of numbers) stays on one line; an array of entities has one line per element
    if (v.every(SCALAR)) return inline(v, path);
    return `[\n${v.map((x, i) => `${inner}${inline(x, `${path}[${i}]`)}`).join(',\n')}\n${indent}]`;
  }
  const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined);
  if (entries.length === 0) return '{}';
  return `{\n${entries.map(([k, x]) => `${inner}${JSON.stringify(k)}: ${write(x, inner, `${path}.${k}`)}`).join(',\n')}\n${indent}}`;
}

/** `map.json` text: schema-order keys, one entity per line, a trailing newline. */
export function canonicalJson(value: unknown): string {
  return `${write(value, '', '$')}\n`;
}

/** The same value on one line with sorted keys: the stable text the hashes are computed over (key order cannot change an identity). */
export function sortedJson(value: unknown): string {
  const norm = (v: unknown, path: string): string => {
    if (SCALAR(v)) return scalar(v, path);
    if (Array.isArray(v)) return `[${v.map((x, i) => norm(x, `${path}[${i}]`)).join(',')}]`;
    const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${norm(x, `${path}.${k}`)}`).join(',')}}`;
  };
  return norm(value, '$');
}
