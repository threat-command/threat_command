// T0: sim time per tick on a test save, and the peak object and projectile counts. Loads the save by replaying its log (as the page does), then steps N ticks timing World.step alone.
import { readFileSync } from 'node:fs';
import { parseSave } from '@threat-command/client/save/format';
import type { World } from '@threat-command/sim';
import { loadSave } from './testSaves/lib';

const ids = process.argv.slice(2);
const TICKS = 1800;
for (const id of ids) {
  const save = parseSave(JSON.parse(readFileSync(`content/test-saves/${id}.tcsave`, 'utf8')));
  const { result, h } = await loadSave(save, false);
  const w = h.currentWorld as World;
  if (result === undefined || !result.ok) { console.log(id, 'load failed', JSON.stringify(result)); continue; }
  const startTick = w.tick;
  // warm up
  for (let i = 0; i < 120; i++) w.step({ hash: false });
  const times: number[] = [];
  let peakObjects = 0;
  let peakProj = 0;
  for (let i = 0; i < TICKS; i++) {
    const t0 = performance.now();
    w.step({ hash: false });
    times.push(performance.now() - t0);
    if (i % 10 === 0) {
      const objs = w.objects();
      peakObjects = Math.max(peakObjects, objs.length);
      peakProj = Math.max(peakProj, objs.filter((o) => o.template.kinds.includes('projectile')).length);
    }
  }
  const total = times.reduce((a, b) => a + b, 0);
  const sorted = [...times].sort((a, b) => a - b);
  console.log(JSON.stringify({ id, startTick, ticks: TICKS, meanMsPerTick: +(total / TICKS).toFixed(3), p95: +(sorted[Math.floor(TICKS * 0.95)] as number).toFixed(3), max: +(sorted[TICKS - 1] as number).toFixed(3), peakObjects, peakProjectiles: peakProj, endTick: w.tick }));
}
