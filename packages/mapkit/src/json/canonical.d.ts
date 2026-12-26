/** `map.json` text: schema-order keys, one entity per line, a trailing newline. */
export declare function canonicalJson(value: unknown): string;
/** The same value on one line with sorted keys: the stable text the hashes are computed over (key order cannot change an identity). */
export declare function sortedJson(value: unknown): string;
