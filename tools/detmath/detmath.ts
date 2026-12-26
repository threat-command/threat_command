// `npx tsx tools/detmath/detmath.ts [--n 100000] [--out .scratch/detmath]` writes this engine's results (Node) for the cross-engine proof, and prints a per-function fingerprint.
// The browser half is `apps/game/qa/detmath.html?ref=<url of the .bin>`: it recomputes in Chrome and counts the results that differ bit for bit (docs/decisions.md "Deterministic maths across engines").
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compute, fingerprint, toBytes } from './proof';

const argv = process.argv.slice(2);
const opt = (k: string, d: string): string => { const i = argv.indexOf(k); return i >= 0 ? (argv[i + 1] as string) : d; };
const n = Number(opt('--n', '100000'));
const out = opt('--out', '.scratch/detmath');
const c = compute(n);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, `ref-${n}.bin`), toBytes(c));
console.log(`node ${process.version}, n=${n}, seed=${c.seed}`);
for (let k = 0; k < c.names.length; k++) console.log(`${(c.names[k] as string).padEnd(6)} native ${fingerprint(c.native[k] as Float64Array)}  dmath ${(c.det[k] as Float64Array).length > 0 ? fingerprint(c.det[k] as Float64Array) : '-'}`);
console.log(`wrote ${join(out, `ref-${n}.bin`)}`);
