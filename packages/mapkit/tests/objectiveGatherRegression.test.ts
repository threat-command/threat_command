import { expect, it, vi } from 'vitest';
import { aiControllerOf, createReadonlyView } from '@threat-command/sim';
import { ObjectivePass } from '../../sim/src/aiplayer/doctrine/objectives';
import type { PassContext } from '../../sim/src/aiplayer/doctrine/passes';
import { isAlive, isStructure, isUnderConstruction } from '../../sim/src/aiplayer/objects';
import { objectiveConfigOf } from '../../sim/src/objectives/hostility';
import { playMatch } from '../cli/balance/match';

// This checks crew liveness, not a first-crew win. Seeds 1 to 4 are all played: no seed may strand a crew or release one without a reason, and on at least one a crew
// gathers, presses and Kiln holds an objective at the end. Which seed that is moves with almost every balance change, so none is picked.
interface TowerMission {
  building: number;
  phase: 'gather' | 'press';
  crew: readonly { unit: number }[];
}

interface ObjectiveObserver {
  readonly open: readonly TowerMission[];
  end(ctx: PassContext, mission: TowerMission, shun: number, reason?: string): void;
}

/** One 20-minute match on `simSeed`: asserts no stranded crew and no unexplained release, and says whether a crew gathered, pressed and Kiln held an objective at the end. */
async function playSeed(simSeed: number): Promise<{ whole: boolean; witness: string }> {
  const tower = 16;
  const kiln = 2;
  const transitions: { tick: number; phase: string; crew: number[] }[] = [];
  const releases: { tick: number; owner: number | undefined; reason?: string }[] = [];
  const endings = new WeakMap<TowerMission, (typeof releases)[number]>();
  const idleSince = new Map<number, number>();
  let longestIdle = 0;
  let previous = '';
  let previousMission: TowerMission | undefined;
  let held: number[] = [];
  let view: ReturnType<typeof createReadonlyView> | undefined;

  // Read the reason ObjectivePass already supplies, without changing the mission or adding a sim event.
  const prototype = ObjectivePass.prototype as unknown as ObjectiveObserver;
  const end = prototype.end;
  const observer = vi.spyOn(prototype, 'end').mockImplementation(function (this: ObjectiveObserver, ctx, mission, shun, reason) {
    if (ctx.ai.player === kiln && mission.building === tower) {
      const release = { tick: ctx.tick, owner: ctx.ai.w.get(tower)?.owner, ...(reason === undefined ? {} : { reason }) };
      endings.set(mission, release);
      releases.push(release);
    }
    return end.call(this, ctx, mission, shun, reason);
  });
  const match = await playMatch({
    factions: ['Argent', 'Kiln'], difficulties: ['normal', 'normal'],
    map: { kind: 'gen', size: 'S', seed: 1 }, simSeed, minutes: 20, noRushMinutes: 0,
    modes: ['', 'Aggressive'], generals: ['hardlight', ''],
  }, {
    onTick(world, tick) {
      view ??= createReadonlyView(world);
      const passes = aiControllerOf(view, kiln)?.doctrine.abilities.passes;
      const objectives = passes?.find((pass) => pass.name === 'objectives') as unknown as ObjectiveObserver | undefined;
      const mission = objectives?.open.find((m) => m.building === tower);
      // A removed or replaced mission is still a release if it bypassed end().
      if (previousMission !== undefined && previousMission !== mission && !endings.has(previousMission)) {
        releases.push({ tick, owner: world.get(tower)?.owner });
      }
      if (previousMission !== mission) idleSince.clear();
      previousMission = mission;
      const phase = mission?.phase ?? 'none';
      const crew = mission?.crew.map((c) => c.unit) ?? [];
      const key = `${phase}:${crew.join(',')}`;
      if (key !== previous) { transitions.push({ tick, phase, crew }); previous = key; }
      for (const id of idleSince.keys()) if (!crew.includes(id)) idleSince.delete(id);
      for (const id of crew) {
        if (world.get(id)?.slots.ai?.isIdle() !== true) { idleSince.delete(id); continue; }
        const since = idleSince.get(id) ?? tick;
        idleSince.set(id, since);
        longestIdle = Math.max(longestIdle, tick - since + 1);
      }
    },
    onEnd(world) {
      held = world.objects().filter((o) => o.owner === kiln && isAlive(o) && isStructure(o) && !isUnderConstruction(o) && objectiveConfigOf(o.template) !== null).map((o) => o.id);
    },
  }).finally(() => observer.mockRestore());
  const witness = JSON.stringify({ transitions, releases, longestIdle, held, hash: match.stateHash });
  expect(match.id).toBe(`Argent-Kiln|normal:normal|gen-S-1|seed${simSeed}|20m|modes Kiln=Aggressive|generals Argent=hardlight`);
  expect(longestIdle, `seed ${simSeed}: tower #16 crew idle for ${longestIdle} consecutive ticks: ${witness}`).toBeLessThan(1800);
  expect(releases.filter((r) => r.owner !== kiln && !r.reason?.trim()), `seed ${simSeed}: ${witness}`).toEqual([]);
  const whole = transitions.some((t) => t.phase === 'gather' && t.crew.length > 1) && transitions.some((t) => t.phase === 'press') && held.length >= 1;
  return { whole, witness };
}

it('Hardlight vs Aggressive Kiln does not strand the tower #16 crew, and a crew gathers, presses and holds on some seed', async () => {
  const runs: { whole: boolean; witness: string }[] = [];
  for (const simSeed of [1, 2, 3, 4]) runs.push(await playSeed(simSeed));
  expect(runs.some((r) => r.whole), runs.map((r, i) => `seed ${i + 1}: ${r.witness}`).join('\n')).toBe(true);
}, 1_800_000);
