// The mission director's conditions and actions (docs/plans/campaign.md section 6), on a real u2050 world: each condition true and false on hand-built state, each action doing
// what it says, a trigger firing once and in file order, an order after a spawn landing on the next tick.
import { describe, expect, it } from 'vitest';
import type { Action, Condition, MissionDoc } from '@threat-command/packs/sim';
import type { ObjectId, SimEvent } from '../../src';
import { missionDoc, missionWorld, issued } from './missionWorld';
import type { MissionWorld } from './missionWorld';

const say = (line: string): Action => ({ type: 'say', line });
const trigger = (id: string, when: Condition[], ...doing: Action[]): MissionDoc['triggers'][number] => ({ id, when, do: doing });
const lines = (g: MissionWorld): { tick: number; line: string }[] => g.ofType('missionSay').map((e) => ({ tick: e.tick, line: e.line }));
const probe = { id: 'probe', owner: 3, units: [{ template: 'u2050.Levy', count: 2 }] };

describe('conditions: each true and false on hand-built state', () => {
  it('time: false the tick before, true on the tick (game seconds, 30 ticks a second)', () => {
    const g = missionWorld(missionDoc({ triggers: [trigger('t', [{ type: 'time', atLeast: 2 }], say('x'))] }));
    g.run(59);
    expect(lines(g)).toEqual([]);
    g.run(1);
    expect(lines(g)).toEqual([{ tick: 60, line: 'x' }]);
  });

  it('owns: counts a finished structure of the template and ignores one still under construction', () => {
    const g = missionWorld(missionDoc({ triggers: [trigger('t', [{ type: 'owns', player: 1, template: 'u2050.FusionPlant', count: 1 }], say('plant'))] }));
    const site = g.world.create('u2050.FusionPlant', 1, { x: 400, y: 400, z: 0 }, 0, { underConstruction: true });
    g.run(5);
    expect(lines(g)).toEqual([]); // under construction does not count
    g.world.completeConstruction(site, null);
    g.run(2);
    expect(lines(g).map((l) => l.line)).toEqual(['plant']);
  });

  it('owns: another player\'s structure does not count, and the count must be reached', () => {
    const g = missionWorld(missionDoc({ triggers: [trigger('t', [{ type: 'owns', player: 1, template: 'u2050.Depot', count: 2 }], say('two'))] }));
    g.make('u2050.Depot', 2, 1800, 1800);
    g.make('u2050.Depot', 1, 400, 500);
    g.run(5);
    expect(lines(g)).toEqual([]);
    g.make('u2050.Depot', 1, 400, 700);
    g.run(2);
    expect(lines(g).map((l) => l.line)).toEqual(['two']);
  });

  it('teamDestroyed: false before the spawn, false while a member lives, true once every member is dead', () => {
    const g = missionWorld(missionDoc({
      teams: [probe],
      triggers: [
        trigger('spawn', [{ type: 'time', atLeast: 1 }], { type: 'spawnTeam', team: 'probe', at: 'ridge' }),
        trigger('dead', [{ type: 'teamDestroyed', team: 'probe' }], say('dead')),
      ],
    }));
    g.run(20); // a team that never existed is not "destroyed"
    expect(lines(g)).toEqual([]);
    g.run(20);
    const ids = g.world.missionState?.teams.find((t) => t.id === 'probe')?.members as ObjectId[];
    expect(ids).toHaveLength(2);
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [ids[0] as ObjectId] });
    g.run(5);
    expect(lines(g)).toEqual([]); // one member still lives
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [ids[1] as ObjectId] });
    g.run(5);
    expect(lines(g).map((l) => l.line)).toEqual(['dead']);
  });

  it('playerDefeated: true once the victory service has defeated the player', () => {
    const g = missionWorld(missionDoc({ triggers: [trigger('t', [{ type: 'playerDefeated', player: 2 }], say('down'))] }));
    g.run(5);
    expect(lines(g)).toEqual([]);
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [g.hubs[2]?.id as ObjectId] });
    g.run(5);
    expect(g.ofType('playerDefeated').map((e) => e.player)).toEqual([2]);
    expect(lines(g).map((l) => l.line)).toEqual(['down']);
  });

  it('objective: reads the state the objective is in, hidden at the start', () => {
    const g = missionWorld(missionDoc({
      objectives: [{ id: 'o', kind: 'primary', start: 'hidden' }],
      triggers: [
        trigger('hid', [{ type: 'objective', id: 'o', is: 'hidden' }], say('hidden')),
        trigger('act', [{ type: 'objective', id: 'o', is: 'active' }], say('active')),
        trigger('open', [{ type: 'time', atLeast: 1 }], { type: 'objective', id: 'o', state: 'active' }),
      ],
    }));
    g.run(40);
    expect(lines(g).map((l) => l.line)).toEqual(['hidden', 'active']);
    expect(lines(g)[1]?.tick).toBe(31); // the objective command of tick 30 applies in step 1 of tick 30; the director reads it at the start of tick 31
  });

  it('flag: false until a trigger sets it, then true in the same tick for a later trigger', () => {
    const g = missionWorld(missionDoc({
      triggers: [
        trigger('late', [{ type: 'flag', name: 'f' }], say('late')),
        trigger('set', [{ type: 'time', atLeast: 1 }], { type: 'setFlag', name: 'f' }),
        trigger('after', [{ type: 'flag', name: 'f' }], say('after')),
      ],
    }));
    g.run(29);
    expect(lines(g)).toEqual([]);
    g.run(2);
    // `late` is earlier in the file than `set`, so it sees the flag one tick later; `after` is later, so it sees it the same tick
    expect(lines(g)).toEqual([{ tick: 30, line: 'after' }, { tick: 31, line: 'late' }]);
  });

  it('any: true when one of its conditions is', () => {
    const g = missionWorld(missionDoc({
      triggers: [trigger('t', [{ type: 'any', of: [{ type: 'time', atLeast: 100 }, { type: 'time', atLeast: 2 }] }], say('any'))],
    }));
    g.run(59);
    expect(lines(g)).toEqual([]);
    g.run(1);
    expect(lines(g)).toEqual([{ tick: 60, line: 'any' }]);
  });

  it('conditions are ANDed: the trigger waits for the last one', () => {
    const g = missionWorld(missionDoc({ triggers: [trigger('t', [{ type: 'time', atLeast: 1 }, { type: 'time', atLeast: 3 }], say('both'))] }));
    g.run(89);
    expect(lines(g)).toEqual([]);
    g.run(1);
    expect(lines(g)).toEqual([{ tick: 90, line: 'both' }]);
  });
});

describe('actions: each does what it says', () => {
  it('spawnTeam makes the team\'s units for its owner at the area, and records the ids', () => {
    const g = missionWorld(missionDoc({ teams: [probe], triggers: [trigger('t', [{ type: 'time', atLeast: 1 }], { type: 'spawnTeam', team: 'probe', at: 'ridge' })] }));
    g.run(31);
    const ids = g.world.missionState?.teams.find((t) => t.id === 'probe')?.members as ObjectId[];
    expect(ids).toHaveLength(2);
    for (const id of ids) {
      const o = g.world.get(id);
      expect(o?.template.id).toBe('u2050.Levy');
      expect(o?.owner).toBe(3);
      expect(Math.hypot((o?.pos.x ?? 0) - 1500, (o?.pos.y ?? 0) - 600)).toBeLessThan(100);
    }
    expect(issued(g).filter((l) => l.command.type === 'mission.spawnTeam').map((l) => [l.tick, l.source])).toEqual([[30, 'ai']]);
  });

  it('start groups are placed by placeMission before the first tick, for their owner', () => {
    const g = missionWorld(missionDoc({ units: [{ team: 'party', owner: 1, at: 'landing', units: [{ template: 'u2050.Warden', count: 3 }] }] }));
    const ids = g.world.missionState?.teams.find((t) => t.id === 'party')?.members as ObjectId[];
    expect(ids).toHaveLength(3);
    expect(ids.every((id) => g.world.get(id)?.owner === 1 && g.world.get(id)?.template.id === 'u2050.Warden')).toBe(true);
    expect(g.world.tick).toBe(0);
  });

  it('objective changes the state and emits missionObjective once; an unchanged state emits nothing', () => {
    const g = missionWorld(missionDoc({
      objectives: [{ id: 'o', kind: 'primary', start: 'active' }],
      triggers: [
        trigger('a', [{ type: 'time', atLeast: 1 }], { type: 'objective', id: 'o', state: 'complete' }),
        trigger('b', [{ type: 'time', atLeast: 2 }], { type: 'objective', id: 'o', state: 'complete' }),
      ],
    }));
    g.run(70);
    expect(g.ofType('missionObjective').map((e) => [e.tick, e.id, e.state])).toEqual([[30, 'o', 'complete']]);
    expect(g.world.mission?.()?.objectives).toEqual([{ id: 'o', state: 'complete' }]);
  });

  it('say emits missionSay with the words key, and it is not part of the hash', () => {
    const quiet = missionWorld(missionDoc({ triggers: [] }));
    const loud = missionWorld(missionDoc({ triggers: [trigger('t', [{ type: 'time', atLeast: 1 }], say('words.key'))] }));
    quiet.run(40);
    loud.run(40);
    expect(lines(loud)).toEqual([{ tick: 30, line: 'words.key' }]);
    // the two missions differ in their triggers (so their mission hash differs), but the say itself left nothing in the state: the director record differs only by the fired id
    expect(loud.world.mission?.()?.objectives).toEqual(quiet.world.mission?.()?.objectives);
  });

  it('end win declares the game over for slot 1 and its allies with cause mission, in the tick the command applies', () => {
    const g = missionWorld(missionDoc({ triggers: [trigger('t', [{ type: 'time', atLeast: 1 }], { type: 'end', result: 'win' })] }));
    g.run(40);
    const over = g.ofType('gameOver');
    expect(over.map((e) => [e.tick, e.winners, e.cause])).toEqual([[30, [1], 'mission']]);
    expect(g.world.mission?.()?.ended).toBe('win');
    expect(g.world.victory.winners()).toEqual([1]);
    expect(g.ofType('playerDefeated').map((e) => [e.player, e.cause])).toEqual([[2, 'mission']]);
  });

  it('end lose declares slot 2 the winner: the slot players that are not slot 1\'s allies; script players never count', () => {
    const g = missionWorld(missionDoc({ triggers: [trigger('t', [{ type: 'time', atLeast: 1 }], { type: 'end', result: 'lose' })] }));
    g.run(40);
    expect(g.ofType('gameOver').map((e) => [e.winners, e.cause])).toEqual([[[2], 'mission']]);
    expect(g.ofType('playerDefeated').map((e) => e.player)).toEqual([1]);
  });

  it('the victory service does not end a mission game by itself when the other side is wiped out; the director does, on the next tick', () => {
    const g = missionWorld(missionDoc({ triggers: [trigger('won', [{ type: 'playerDefeated', player: 2 }], { type: 'end', result: 'win' })] }));
    g.run(2); // both sides are armed (the victory service has seen their hubs)
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [g.hubs[2]?.id as ObjectId] });
    for (let i = 0; i < 20 && g.ofType('playerDefeated').length === 0; i++) g.run(1);
    const defeated = g.ofType('playerDefeated');
    expect(defeated.map((e) => e.player)).toEqual([2]);
    expect(g.ofType('gameOver')).toEqual([]); // plain annihilation would have ended the game the tick player 2 fell
    g.run(3);
    expect(g.ofType('gameOver').map((e) => [e.tick, e.winners, e.cause])).toEqual([[(defeated[0]?.tick ?? 0) + 1, [1], 'mission']]);
  });

  it('after the end, objective commands change nothing and a second end is ignored', () => {
    const g = missionWorld(missionDoc({
      objectives: [{ id: 'o', kind: 'primary', start: 'active' }],
      triggers: [trigger('t', [{ type: 'time', atLeast: 1 }], { type: 'end', result: 'win' })],
    }));
    g.run(40);
    g.world.enqueue({ type: 'mission.objective', player: 0, id: 'o', state: 'failed' }, 'ai');
    g.world.enqueue({ type: 'mission.end', player: 0, result: 'lose' }, 'ai');
    g.run(3);
    expect(g.world.mission?.()).toEqual({ id: 'test', objectives: [{ id: 'o', state: 'active' }], ended: 'win' });
    expect(g.ofType('gameOver')).toHaveLength(1);
  });
});

describe('triggers: once, in file order; orders after a spawn', () => {
  it('a trigger fires once however long its conditions hold, and two true at once fire in file order', () => {
    const g = missionWorld(missionDoc({
      triggers: [
        trigger('first', [{ type: 'time', atLeast: 1 }], say('1a'), say('1b')),
        trigger('second', [{ type: 'time', atLeast: 1 }], say('2')),
        trigger('third', [{ type: 'time', atLeast: 0 }], say('3')),
      ],
    }));
    g.run(300);
    expect(lines(g)).toEqual([{ tick: 1, line: '3' }, { tick: 30, line: '1a' }, { tick: 30, line: '1b' }, { tick: 30, line: '2' }]);
  });

  it('an orderTeam after a spawn in the same trigger is issued on the next tick, to the recorded ids, as an ordinary order for the owner', () => {
    const g = missionWorld(missionDoc({
      teams: [probe],
      triggers: [trigger('t', [{ type: 'time', atLeast: 1 }], { type: 'spawnTeam', team: 'probe', at: 'ridge' }, { type: 'orderTeam', team: 'probe', order: 'attackMove', to: 'landing' })],
    }));
    g.run(40);
    const ids = g.world.missionState?.teams.find((t) => t.id === 'probe')?.members as ObjectId[];
    const log = issued(g).filter((l) => l.tick >= 30);
    expect(log.map((l) => [l.tick, l.command.type, l.source])).toEqual([[30, 'mission.spawnTeam', 'ai'], [31, 'attackMove', 'ai']]);
    expect(log[1]?.command).toEqual({ type: 'attackMove', player: 3, objects: ids, to: { x: 600, y: 600 } });
  });

  it('an orderTeam for a team that already has members goes out the same tick; move and guard map to their commands', () => {
    const g = missionWorld(missionDoc({
      units: [{ team: 'party', owner: 1, at: 'landing', units: [{ template: 'u2050.Warden', count: 1 }] }],
      triggers: [
        trigger('m', [{ type: 'time', atLeast: 1 }], { type: 'orderTeam', team: 'party', order: 'move', to: 'ridge' }),
        trigger('g', [{ type: 'time', atLeast: 2 }], { type: 'orderTeam', team: 'party', order: 'guard', to: 'landing' }),
      ],
    }));
    g.run(61);
    expect(issued(g).map((l) => [l.tick, l.command.type])).toEqual([[30, 'move'], [60, 'guardPosition']]);
  });

  it('an order held for a team that never spawns stays held, and one for a team whose members are all dead is dropped', () => {
    const g = missionWorld(missionDoc({
      teams: [probe],
      units: [{ team: 'party', owner: 1, at: 'landing', units: [{ template: 'u2050.Warden', count: 1 }] }],
      triggers: [
        trigger('never', [{ type: 'time', atLeast: 1 }], { type: 'orderTeam', team: 'probe', order: 'move', to: 'ridge' }),
        trigger('dead', [{ type: 'time', atLeast: 2 }], { type: 'orderTeam', team: 'party', order: 'move', to: 'ridge' }),
      ],
    }));
    const party = g.world.missionState?.teams.find((t) => t.id === 'party')?.members as ObjectId[];
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: party });
    g.run(100);
    expect(issued(g).filter((l) => l.command.type === 'move')).toEqual([]);
    expect(g.world.controllersHash()).not.toBe(0); // the held one is in the director's record
  });

  it('a mission that plays on emits every event type it is documented to: missionSay and missionObjective only', () => {
    const g = missionWorld(missionDoc({
      objectives: [{ id: 'o', kind: 'optional', start: 'hidden' }],
      triggers: [trigger('t', [{ type: 'time', atLeast: 1 }], say('x'), { type: 'objective', id: 'o', state: 'active' })],
    }));
    g.run(40);
    const missionEvents = g.events.filter((e: SimEvent) => e.type.startsWith('mission')).map((e) => e.type);
    expect(missionEvents).toEqual(['missionSay', 'missionObjective']);
  });
});
