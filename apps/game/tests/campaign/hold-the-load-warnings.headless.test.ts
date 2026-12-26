// Mission 4.5 "Hold the Load", what the player is told: no warning, mark or strike for a node already dark, the joint strike saying Tarn Green is dark, and each fallen node named. The nodes are
// killed by `debug.kill`; every attacker is killed the tick it is seen, so the nodes under test are the only ones that fall. On tests/slow-tests.txt by its glob.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import type { Run } from './missionHost';
import { MINUTE, finalOver, owned, timerEnd } from './missionDriver';
import { startMissionDebug } from './missionDebug';
import { ID, NODE_AT, nodesHeld } from './holdTheLoadDriver';

const O = { difficulty: 'normal' as const, general: 'swarm' };
const says = (events: SimEvent[]): string[] => events.flatMap((e) => (e.type === 'missionSay' ? [e.line] : []));
const pingsAt = (events: SimEvent[], node: string): number => events.filter((e) => e.type === 'missionPing' && Math.hypot(e.x - NODE_AT[node]!.x, e.y - NODE_AT[node]!.y) < 1).length;

function killNode(run: Run, node: string): void {
  const reactor = owned(run, 1).find((o) => o.template.id === 'u2050.Reactor' && Math.hypot(o.pos.x - NODE_AT[node]!.x, o.pos.y - NODE_AT[node]!.y) < 60)!;
  run.world.enqueue({ type: 'debug.kill', player: 1, objects: [reactor.id] });
}

describe('Hold the Load: what the player is told', () => {
  it('a dark node gets no warning, mark or strike; the joint strike on a dark Tarn Green says so and still comes', async () => {
    const events: SimEvent[] = [];
    const run = await startMissionDebug(ID, O, events);
    /** The tick each script player's unit was first seen, by owner. */
    const spawned: Record<number, number[]> = { 3: [], 4: [], 5: [] };
    let atDark = 0;
    for (let t = 0; t < 14 * MINUTE; t++) {
      if (t === 300) { killNode(run, 'hob'); killNode(run, 'tarn'); }
      if (t === 330) atDark = events.length;
      run.host.stepOnce();
      if (t % 15 !== 0) continue;
      for (const player of [2, 3, 4, 5]) {
        const attackers = owned(run, player).filter((o) => !o.template.kinds.includes('structure')).map((o) => o.id);
        if (attackers.length === 0) continue;
        if (player > 2) spawned[player]!.push(run.world.tick);
        run.world.enqueue({ type: 'debug.kill', player, objects: attackers });
      }
    }
    expect(finalOver(run)).toBeUndefined();
    expect(run.world.tick).toBeGreaterThan(timerEnd(run, 'goJoint')!);
    const later = events.slice(atDark);
    const lines = says(later);
    // the three strikes on standing nodes are named as before; Hob Green's is not, and nothing marks it
    expect(lines).toEqual(expect.arrayContaining(['warn1', 'warn2', 'warn3', 'warnJointDark', 'goJointDark']));
    for (const line of ['warn4', 'warnJoint', 'goJoint']) expect(lines).not.toContain(line);
    expect(pingsAt(later, 'hob')).toBe(0);
    expect(pingsAt(later, 'sedge')).toBe(1);
    expect(pingsAt(later, 'cairn')).toBe(1);
    expect(pingsAt(later, 'pike')).toBe(1);
    expect(events.filter((e) => e.type === 'missionCamera')).toEqual([]);
    // no Fray column at go4; Kiln, Fray and Argent all spawn for the joint strike
    const near = (ticks: number[], timer: string): boolean => ticks.some((k) => Math.abs(k - timerEnd(run, timer)!) < 90);
    expect(near(spawned[4]!, 'go2')).toBe(true);
    expect(near(spawned[4]!, 'go4')).toBe(false);
    for (const player of [3, 4, 5]) expect(near(spawned[player]!, 'goJoint'), `owner ${player}`).toBe(true);
  }, 1_800_000);

  it('each fallen node is named: in its own line, then the fourth in the line that ends the mission', async () => {
    const events: SimEvent[] = [];
    const run = await startMissionDebug(ID, O, events);
    const fall = ['wren', 'sedge', 'hob', 'cairn'];
    for (let t = 0; t < 2 * MINUTE && finalOver(run) === undefined; t++) {
      const i = (t - 300) / 450;
      if (Number.isInteger(i) && i >= 0 && i < fall.length) killNode(run, fall[i]!);
      run.host.stepOnce();
    }
    expect(finalOver(run)).toMatchObject({ over: true, cause: 'mission' });
    expect(nodesHeld(run)).toHaveLength(2);
    const lines = says(events).filter((l) => /^(down_|fatal_|lastThree|lostNodes)/.test(l));
    expect(lines).toEqual(['down_wren', 'down_sedge', 'down_hob', 'lastThree', 'lostNodes', 'fatal_cairn']);
  }, 900_000);
});
