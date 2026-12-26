// Kaiya's playtest of 2.5 (2026-12-21): "a Camp inside the Null base shows ALLY". The only Camp in the mission is Haskett's, at his cell in the east (4780,1800), owned by the script ally (slot 3);
// every Null Directive owner (slots 2 and 4) is an enemy of the person, so nothing in or around the Null base can read ALLY. This pins the table the HUD's stance line reads.
import { describe, expect, it } from 'vitest';
import { startMission } from './missionHost';
import { MINUTE } from './missionDriver';

describe('2.5 Contagion: who is whose', () => {
  it('Haskett (3) is the only ally; both Null Directive owners are enemies; the only Camp is the cell\'s, far from the Null core', async () => {
    const run = await startMission('contagion', { difficulty: 'normal' });
    for (let t = 0; t < 2 * MINUTE; t++) run.host.stepOnce();
    expect([2, 3, 4].map((p) => run.world.relationship(1, p))).toEqual(['enemies', 'allies', 'enemies']);
    const camps = run.world.objects().filter((o) => o.template.id === 'u2050.Camp');
    expect(camps.map((o) => [o.owner, Math.round(o.pos.x), Math.round(o.pos.y)])).toEqual([[3, 4780, 1800]]);
    const core = run.world.objects().find((o) => o.template.id === 'u2050.Core' && o.owner === 2)!;
    expect(Math.hypot(camps[0]!.pos.x - core.pos.x, camps[0]!.pos.y - core.pos.y)).toBeGreaterThan(3000);
  }, 120_000);
});
