// Per-tick cost with three minutes of wrecks (docs/plans/2050-faction-identity.md section 12): run with `npx tsx packages/sim/tests/scrap/perTick.bench.ts`.
// A Rattler is made and killed every second for 180 seconds (180 wrecks, one per object) beside 40 live idle units; the cost per tick of the last 600 ticks (the wrecks all standing) is
// measured against the same run with the wreck taken out of the rules, which is how a destroyed object leaves the world without Scrap (the main behaviour). Variants alternate, 5 rounds each.
import { performance } from 'node:perf_hooks';
import type { RulesFiles } from '../fixtures/u2050';
import { u2050World } from '../fixtures/u2050';

const WARM = 4800;
const TOTAL = 5400;

function withoutWrecks(files: RulesFiles): void {
  for (const o of files['objects']!.entries as { components: { type: string }[] }[]) o.components = o.components.filter((c) => c.type !== 'wreckOnDeath');
}

function round(strip: boolean): { msPerTick: number; wrecks: number } {
  const g = u2050World(1, strip ? withoutWrecks : undefined, 300);
  for (let i = 0; i < 40; i++) g.make('u2050.Rattler', 3, 60 + (i % 20) * 12, 60 + Math.floor(i / 20) * 12);
  let wrecks = 0;
  let ms = 0;
  for (let t = 0; t < TOTAL; t++) {
    if (t % 30 === 0 && t < 5400) {
      const n = t / 30;
      const r = g.make('u2050.Rattler', 2, 40 + (n % 30) * 14, 120 + Math.floor(n / 30) * 14);
      r.slots.body?.kill();
    }
    const t0 = performance.now();
    g.world.step();
    if (t >= WARM) ms += performance.now() - t0;
  }
  wrecks = g.world.objects().filter((o) => o.template.id === 'u2050.Wreck').length;
  return { msPerTick: ms / (TOTAL - WARM), wrecks };
}

const med = (a: number[]): number => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
const withW: number[] = [];
const noW: number[] = [];
let wreckCount = 0;
for (let i = 0; i < 5; i++) {
  const b = round(true);
  const a = round(false);
  noW.push(b.msPerTick);
  withW.push(a.msPerTick);
  wreckCount = a.wrecks;
  console.log(`round ${i + 1}: without wrecks ${b.msPerTick.toFixed(4)} ms/tick, with ${a.wrecks} wrecks ${a.msPerTick.toFixed(4)} ms/tick`);
}
console.log(`median without ${med(noW).toFixed(4)} ms/tick, with ${wreckCount} wrecks ${med(withW).toFixed(4)} ms/tick, ratio ${(med(withW) / med(noW)).toFixed(3)}`);
