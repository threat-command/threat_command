// `npm run bench:make-save [-- <spec id> [<out.tcsave>]]`: makes the benchmark's six-player late save (scripts/bench/benchSpec.ts; default the 20:00 one) with the test saves' own maker, into .scratch/bench/ by default.
// Nothing here touches content/test-saves, its index or any recorded hash.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { REPO, makeSave } from '../testSaves/lib';
import { BENCH_SPECS } from './benchSpec';

async function main(): Promise<void> {
  const spec = BENCH_SPECS.find((s) => s.id === process.argv[2]) ?? (process.argv[2] === undefined ? BENCH_SPECS[0] : undefined);
  if (spec === undefined) { console.error(`no bench spec ${process.argv[2]}; ids: ${BENCH_SPECS.map((s) => s.id).join(' ')}`); process.exit(2); }
  const out = process.argv[3] ?? join(REPO, '.scratch/bench', `${spec.id}.tcsave`);
  mkdirSync(dirname(out), { recursive: true });
  console.log(`${spec.id}: ${spec.minutes}:00 ...`);
  const m = await makeSave(spec, (s) => console.log(s), 24);
  writeFileSync(out, JSON.stringify({ ...m.save, thumbnail: null }));
  console.log(`wrote ${out}: ${m.ms} ms, sim seed ${m.opening.seed}, tick ${m.tick}, ${m.wipes.length} earlier seed(s) refused`);
  for (const f of m.facts) console.log(`  player ${f.player} ${f.faction} ${f.type}: ${f.structures} structures, ${f.units} units (${f.armed} armed), money ${f.money}, rank ${f.rank}`);
}

void main();
