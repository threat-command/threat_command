// Kaiya's playtest of 2.1 on Normal: "5 Jacks sat at the north end of the south bridge ... and ignored move orders". Checked on the real map and mission: five Jacks ordered over every Marrowdyke span,
// both ways, in the first minutes (before the Kiln raiders come), arrive. So the bridges path; what Kaiya saw is not a pathing fault. Pins that.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { startMission } from './missionHost';
import { ID, JACK } from './fiveFingersDriver';

type Span = { uid: string; from: [number, number]; to: [number, number] };

describe('Five Fingers: Jacks cross every bridge of the map', () => {
  it('five Jacks ordered over each span, in each direction, end within 120 of the far side in 32 s', async () => {
    const map = JSON.parse(readFileSync(new URL('../../../../content/maps/core/marrowdyke/map.json', import.meta.url), 'utf8')) as { bridges: Span[] };
    expect(map.bridges).toHaveLength(8);
    const run = await startMission(ID, { difficulty: 'normal' });
    const left: string[] = [];
    for (const b of map.bridges) {
      for (const [a, z] of [[b.from, b.to], [b.to, b.from]] as const) {
        const dx = z[0] - a[0], dy = z[1] - a[1], len = Math.hypot(dx, dy);
        const ux = dx / len, uy = dy / len;
        const goal = { x: z[0] + ux * 120, y: z[1] + uy * 120 };
        const jacks = Array.from({ length: 5 }, (_, k) => {
          const j = run.world.create(JACK, 1, { x: a[0] - ux * (120 + k * 25) + uy * (k % 2) * 30, y: a[1] - uy * (120 + k * 25) - ux * (k % 2) * 30, z: 0 }, 0);
          run.world.buildComplete(j);
          return j;
        });
        run.host.handle({ t: 'command', command: { type: 'move', player: 1, objects: jacks.map((j) => j.id), to: goal } });
        for (let i = 0; i < 30 * 32; i++) run.host.stepOnce();
        const worst = Math.max(...jacks.map((j) => Math.hypot(j.pos.x - goal.x, j.pos.y - goal.y)));
        if (worst > 120) left.push(`${b.uid} ${a}->${z}: ${worst.toFixed(0)} short`);
      }
    }
    expect(left).toEqual([]);
  }, 600_000);
});
