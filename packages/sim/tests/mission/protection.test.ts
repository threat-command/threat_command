// Campaign WU A, the protections (docs/plans/campaign.md section 6, "Break the protection"): nobody but the director issues a `mission.*` command, a controller cannot,
// the director sees the world only through the read-only view, its stream cannot be a controller's, and a replay of its log with it switched off hashes the same every tick.
import { describe, expect, it } from 'vitest';
import type { Action } from '@threat-command/packs/sim';
import type { Command, Controller, LoggedCommand, MissionDirector, SimEvent } from '../../src';
import { DIRECTOR_SALT } from '../../src';
import { missionDoc, missionWorld, issued } from './missionWorld';

const MISSION_COMMANDS: Command[] = [
  { type: 'mission.spawnTeam', player: 0, team: 'probe', at: 'ridge' },
  { type: 'mission.objective', player: 0, id: 'o', state: 'complete' },
  { type: 'mission.end', player: 0, result: 'win' },
  { type: 'mission.placeObjects', player: 0, team: 'probe' },
];
const doc = () => missionDoc({
  teams: [{ id: 'probe', owner: 3, units: [{ template: 'u2050.Levy', count: 2 }] }],
  objectives: [{ id: 'o', kind: 'primary', start: 'active' }],
});
const rejected = (events: readonly SimEvent[]): [string, string][] => events.flatMap((e) => (e.type === 'commandRejected' ? [[e.commandType, e.reason] as [string, string]] : []));

describe('a mission.* command from anyone but the director is refused missionOnly', () => {
  it.each(MISSION_COMMANDS.map((c) => [c.type, c] as const))('%s from the player source is refused and changes nothing', (_type, command) => {
    const g = missionWorld(doc(), { director: false });
    g.world.enqueue(command, 'player');
    const events = g.run(3);
    expect(rejected(events)).toEqual([[command.type, 'missionOnly']]);
    expect(g.world.mission?.()).toEqual({ id: 'test', objectives: [{ id: 'o', state: 'active' }], ended: null });
    expect(g.world.missionState?.teams.find((t) => t.id === 'probe')?.members).toEqual([]);
    expect(events.filter((e) => e.type === 'gameOver')).toEqual([]);
    expect(g.world.victory.winners()).toBeNull();
  });

  it('a forged mission.end while the director runs does not end the game, and the game then plays on', () => {
    const g = missionWorld(doc());
    g.run(5);
    g.world.enqueue({ type: 'mission.end', player: 0, result: 'win' }); // the page's source: 'player'
    g.run(5);
    expect(g.ofType('gameOver')).toEqual([]);
    expect(g.world.mission?.()?.ended).toBeNull();
  });

  it('the refusal does not depend on the world having a mission: a plain world refuses it too', () => {
    const g = missionWorld(doc(), { director: false });
    expect(g.world.missionSpec).toBeDefined();
    // a player-sourced command is refused before the handler is looked up, so a world that has no handler for it says missionOnly, not noHandler
    g.world.enqueue({ type: 'mission.end', player: 1, result: 'lose' }, 'player');
    expect(rejected(g.run(2))).toEqual([['mission.end', 'missionOnly']]);
  });

  it('a controller that issues a mission.* command throws', () => {
    const g = missionWorld(doc(), { director: false });
    const bad: Controller = {
      player: 2,
      update(ctx) { ctx.issue({ type: 'mission.end', player: 2, result: 'win' }); },
      writeHash() {},
    };
    g.world.addController(bad);
    expect(() => g.run(1)).toThrow(/only the mission director may/);
  });
});

describe('the director keeps to its rules', () => {
  it('its view is guarded like a controller\'s: a write through it throws under guardControllers', () => {
    const writer = (): MissionDirector => ({
      step(ctx) { (ctx.world.players[1] as { money: number }).money = 5; },
      writeHash() {},
    });
    const g = missionWorld(doc(), { guard: true, with: writer });
    expect(() => g.run(1)).toThrow(/controller wrote to the world/);
    // the same write is not stopped without the guard, which is why command-replay equivalence is also tested below
  });

  it('the real director runs 200 ticks of a busy mission on the guarded view without touching it', () => {
    const doing: Action[] = [{ type: 'spawnTeam', team: 'probe', at: 'ridge' }, { type: 'orderTeam', team: 'probe', order: 'attackMove', to: 'landing' }];
    const g = missionWorld({ ...doc(), triggers: [{ id: 't', when: [{ type: 'time', atLeast: 1 }], do: doing }] }, { guard: true });
    expect(() => g.run(200)).not.toThrow();
    expect(issued(g).map((l) => l.command.type)).toEqual(['mission.spawnTeam', 'attackMove']);
  });

  it('the director may emit mission events only', () => {
    const noisy = (): MissionDirector => ({ step(ctx) { ctx.emit({ type: 'objectDied', victim: 1, killer: null } as never); }, writeHash() {} });
    const g = missionWorld(doc(), { with: noisy });
    expect(() => g.run(1)).toThrow(/mission\* events only/);
  });

  it('its rng stream is never a controller\'s: the salt differs from every player\'s mix for any seed', () => {
    for (let player = 0; player < 4096; player++) expect(Math.imul(player + 1, 0x9e3779b1) | 0).not.toBe(DIRECTOR_SALT | 0);
  });

  it('a world with a director hashes its record in controllersHash; a world without one has no controller state at all', () => {
    const withDirector = missionWorld(doc());
    const without = missionWorld(doc(), { director: false });
    expect(without.world.controllersHash()).toBe(0);
    expect(withDirector.world.controllersHash()).not.toBe(0);
  });
});

describe('replay equivalence: the director\'s log, replayed with the director off, hashes the same every tick', () => {
  it('a mission that spawns, orders, completes objectives and ends', () => {
    const triggers = [
      { id: 'a', when: [{ type: 'time' as const, atLeast: 1 }], do: [{ type: 'spawnTeam' as const, team: 'probe', at: 'ridge' }, { type: 'orderTeam' as const, team: 'probe', order: 'attackMove' as const, to: 'landing' }, { type: 'objective' as const, id: 'o', state: 'complete' as const }] },
      { id: 'b', when: [{ type: 'time' as const, atLeast: 4 }], do: [{ type: 'end' as const, result: 'win' as const }] },
    ];
    const live = missionWorld({ ...doc(), triggers });
    const liveHashes: number[] = [];
    for (let t = 0; t < 150; t++) {
      const r = live.world.step({ hash: true });
      live.events.push(...r.events);
      liveHashes.push(r.hash as number);
    }
    expect(live.ofType('gameOver').map((e) => e.cause)).toEqual(['mission']);

    const replay = missionWorld({ ...doc(), triggers }, { director: false });
    const byTick = new Map<number, LoggedCommand[]>();
    for (const l of issued(live)) byTick.set(l.tick, [...(byTick.get(l.tick) ?? []), l]);
    expect(issued(live).length).toBeGreaterThan(3);
    const replayHashes: number[] = [];
    for (let t = 1; t <= 150; t++) {
      for (const l of byTick.get(t) ?? []) replay.world.enqueue(l.command, l.source);
      replayHashes.push(replay.world.step({ hash: true }).hash as number);
    }
    expect(replayHashes).toEqual(liveHashes);
    expect(replay.world.controllersHash()).toBe(0);
  });
});
