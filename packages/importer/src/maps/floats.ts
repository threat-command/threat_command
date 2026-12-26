// Float formatting for map files (plan decision D10). Every number the map carries was a float32 in EA's file, so it
// is written as the shortest decimal that rounds back to the same float32: 86 stays 86 and 0.1 stays 0.1, instead of
// the 0.10000000149011612 a double print of the float would give. stableJson prints the returned double with
// JSON.stringify, which is again the shortest round-trip form.

/** The double whose shortest decimal is the shortest decimal that `Math.fround` maps back to the float32 nearest `v`. */
export function f32(v: number): number {
  if (!Number.isFinite(v)) throw new RangeError(`cannot write ${v} to a map file`);
  const f = Math.fround(v);
  if (f === 0) return 0; // also turns -0 into 0
  for (let digits = 1; digits <= 9; digits++) {
    const d = Number(f.toPrecision(digits));
    if (Math.fround(d) === f) return d;
  }
  return f; // unreachable: 9 significant digits always round-trip a float32
}

export function f32s<T extends readonly number[]>(values: T): { -readonly [K in keyof T]: number } {
  return values.map(f32) as { -readonly [K in keyof T]: number };
}
