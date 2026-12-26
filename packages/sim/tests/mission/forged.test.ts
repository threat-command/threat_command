// Campaign T1, "break the protection" (docs/plans/campaign-act1.md section 6): the new director commands `mission.timer` and `mission.powerCut` are the director's alone.
// A player-sourced copy is refused `missionOnly` and changes nothing. Removing the gate (`core/world.ts`, the `mission.` prefix check) makes these fail; the commit-first
// mutation run is in the T1 report. Also: a replay of the director's log with the director off hashes the same every tick, for a mission that uses all the new features.
import { describe, expect, it } from 'vitest';
import type { Command, LoggedCommand, SimEvent } from '../../src';
import { issued, missionDoc, missionWorld } from './missionWorld';

const rejected = (events: readonly SimEvent[]): [string, string][] => events.flatMap((e) => (e.type === 'commandRejected' ? [[e.commandType, e.reason] as [string, string]] : []));

const FORGED: Command[] = [
  { type: 'mission.timer', player: 0, timer: 'relief', seconds: 5 },
  { type: 'mission.powerCut', player: 0, target: 1, seconds: 5 },
];
const timed = () => missionDoc({ timers: [{ id: 'relief', shown: true }] });

describe('a forged mission.timer or mission.powerCut is refused missionOnly', () => {
  it.each(FORGED.map((c) => [c.type, c] as const))('%s from the player source changes nothing, with the director running and with it off', (_type, command) => {
    for (const director of [true, false]) {
      const g = missionWorld(timed(), { director });
      g.world.enqueue(command, 'player');
      const events = g.run(5);
      expect(rejected(events)).toEqual([[command.type, 'missionOnly']]);
      expect(g.world.mission?.()?.timers).toEqual([]); // no timer started
      expect(g.ofType('powerChanged').filter((e) => e.player === 1 && e.brownOut)).toEqual([]); // no cut
      expect(g.world.players[1]?.brownOut).toBe(false);
    }
  });

  it('the same two commands from the director\'s source (ai) are accepted: the refusal above is the gate, not a dead handler', () => {
    const g = missionWorld(timed(), { director: false });
    for (const c of FORGED) g.world.enqueue(c, 'ai');
    const events = g.run(5);
    expect(rejected(events)).toEqual([]);
    expect(g.world.mission?.()?.timers).toHaveLength(1);
    expect(g.world.players[1]?.brownOut).toBe(true);
  });
});

describe('a forged timer clear (seconds: null) is refused missionOnly and leaves a running timer running', () => {
  it('from the player source, with the director running and with it off; the director\'s source (ai) clears it', () => {
    for (const director of [true, false]) {
      const g = missionWorld(timed(), { director });
      g.world.enqueue({ type: 'mission.timer', player: 0, timer: 'relief', seconds: 50 }, 'ai');
      g.run(2);
      expect(g.world.mission?.()?.timers).toHaveLength(1);
      g.world.enqueue({ type: 'mission.timer', player: 0, timer: 'relief', seconds: null }, 'player');
      expect(rejected(g.run(2))).toEqual([['mission.timer', 'missionOnly']]);
      expect(g.world.mission?.()?.timers).toHaveLength(1);
      g.world.enqueue({ type: 'mission.timer', player: 0, timer: 'relief', seconds: null }, 'ai');
      expect(rejected(g.run(2))).toEqual([]);
      expect(g.world.mission?.()?.timers).toEqual([]);
    }
  });
});

describe('replay equivalence with the new features', () => {
  const doc = () => missionDoc({
    timers: [{ id: 'relief', shown: true }],
    areas: [{ id: 'landing', circle: [600, 600, 100] }, { id: 'ridge', circle: [1500, 600, 100] }, { id: 'ford', circle: [1000, 700, 50] }],
    objects: [{ team: 'site', owner: 1, template: 'u2050.FusionPlant', at: [900, 900] }, { team: 'site', owner: 1, template: 'u2050.RailBattery', at: [1000, 900] }],
    teams: [{ id: 'probe', owner: 3, units: [{ template: 'u2050.Levy', count: 2 }] }],
    triggers: [
      { id: 'go', when: [{ type: 'time', atLeast: 1 }], do: [
        { type: 'startTimer', timer: 'relief', seconds: 3 }, { type: 'powerCut', player: 1, seconds: 2 }, { type: 'camera', to: 'ridge' },
        { type: 'spawnTeam', team: 'probe', at: 'ridge' }, { type: 'orderTeam', team: 'probe', order: 'attackMove', to: 'landing', via: ['ford'] },
      ] },
      { id: 'done', when: [{ type: 'timerDone', timer: 'relief' }], do: [{ type: 'say', line: 'relief' }, { type: 'end', result: 'win' }] },
    ],
  });

  it('a mission with a timer, a power cut, a route, a camera pan and placed objects replays from its log with the director off, hash for hash', () => {
    const live = missionWorld(doc());
    const liveHashes: number[] = [];
    for (let t = 0; t < 260; t++) {
      const r = live.world.step({ hash: true });
      live.events.push(...r.events);
      liveHashes.push(r.hash as number);
    }
    expect(live.ofType('gameOver').map((e) => e.cause)).toEqual(['mission']);
    expect(live.ofType('powerChanged').some((e) => e.brownOut)).toBe(true); // the cut ran
    const kinds = new Set(issued(live).map((l) => l.command.type));
    expect([...kinds].sort()).toEqual(['attackMove', 'mission.end', 'mission.powerCut', 'mission.spawnTeam', 'mission.timer']);

    const replay = missionWorld(doc(), { director: false });
    const byTick = new Map<number, LoggedCommand[]>();
    for (const l of issued(live)) byTick.set(l.tick, [...(byTick.get(l.tick) ?? []), l]);
    const replayHashes: number[] = [];
    for (let t = 1; t <= 260; t++) {
      for (const l of byTick.get(t) ?? []) replay.world.enqueue(l.command, l.source);
      replayHashes.push(replay.world.step({ hash: true }).hash as number);
    }
    expect(replayHashes).toEqual(liveHashes);
    expect(replay.world.controllersHash()).toBe(0);
    expect(replay.world.mission?.()?.timers).toEqual(live.world.mission?.()?.timers);
  });
});

describe('hash neutrality', () => {
  it('a mission that declares no timers has no `timers` in its state (so the hash writes no timer block); one that declares some starts with none running', () => {
    const g = missionWorld(missionDoc());
    expect(g.world.missionState).toBeDefined();
    expect('timers' in (g.world.missionState ?? {})).toBe(false);
    const withTimers = missionWorld(missionDoc({ timers: [{ id: 'x', shown: false }] }));
    expect(withTimers.world.missionState?.timers).toEqual([]);
  });
});
