// Kaiya's playtest of 2.1 on Normal: "3 Jacks on the plank strip just south of the harbour pool ignored every right-click". The route along the plank runs on the edge of the pool's water cells, so a
// Jack given a new order there is often a hair over the water; every search from a water cell read the goal as unreachable, and the Jack stood there for good.
import { describe, expect, it } from 'vitest';
import type { World } from '@threat-command/sim';
import { startMission } from './missionHost';
import type { Run } from './missionHost';
import { ID, JACK } from './fiveFingersDriver';

type GameObject = ReturnType<World['objects']>[number];
/** East of the plank, on the quay. */
const OFF = { x: 2690, y: 3560 };

/** The mission a second in, with the hauler pool's guards gone (they shoot a Jack that is not hidden) and three Jacks at `spots`. */
async function onThePlank(spots: readonly { x: number; y: number }[]): Promise<{ run: Run; jacks: GameObject[]; order: (to: { x: number; y: number }, ticks: number) => void }> {
  const run = await startMission(ID, { difficulty: 'normal' });
  for (let i = 0; i < 60; i++) run.host.stepOnce();
  for (const o of [...run.world.objects()]) if ((o.owner === 3 || o.owner === 2) && !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack')) run.world.destroy(o.id);
  const jacks = spots.map((p) => { const j = run.world.create(JACK, 1, { ...p, z: 0 }, 0); run.world.buildComplete(j); return j; });
  const order = (to: { x: number; y: number }, ticks: number): void => {
    run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: jacks.map((j) => j.id), to } });
    for (let i = 0; i < ticks; i++) run.host.stepOnce();
  };
  return { run, jacks, order };
}
const short = (run: Run, jacks: readonly GameObject[]): number[] => jacks.map((j) => (run.world.get(j.id) === undefined ? Infinity : Math.round(Math.hypot(j.pos.x - OFF.x, j.pos.y - OFF.y))));

describe('Five Fingers: a group of Jacks on the harbour plank takes orders', () => {
  it('three Jacks standing a hair over the pool edge walk off the plank', async () => {
    const { run, jacks, order } = await onThePlank([{ x: 2520, y: 3559.8 }, { x: 2542, y: 3559.8 }, { x: 2564, y: 3559.8 }]);
    order(OFF, 240);
    expect(Math.max(...short(run, jacks))).toBeLessThan(60);
  }, 120_000);

  it('three Jacks sent back and forth along the plank, each order cutting the last one short, still take the order off it', async () => {
    const { run, jacks, order } = await onThePlank([{ x: 2520, y: 3575 }, { x: 2545, y: 3575 }, { x: 2570, y: 3575 }]);
    for (let k = 0; k < 24; k++) order(k % 2 === 0 ? { x: 2600, y: 3520 } : { x: 2470, y: 3560 }, 40 + (k * 7) % 45);
    order(OFF, 300);
    expect(Math.max(...short(run, jacks))).toBeLessThan(60);
  }, 120_000);
});
