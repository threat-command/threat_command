// Landfall on Easy and Normal marks the last Kiln building on the radar after half a minute without a kill (a tester hunted it for 40 seconds on Normal and saw no mark).
// The committed trigger (content/campaign/act1/landfall.json `lastStanding`) runs in a hand-built world: `standing` (the victory service's count), `noKills` (the slot's kill count
// has not risen for the seconds), `pingStanding` (a `missionPing` at each counting object), the difficulty list (Hard never compiles it), and a checkpoint keeps the watch.
// Dark Harbour's copy (content/campaign/act1/dark-harbour.json `lastStanding`) names the relay team instead: `standing` and `pingStanding` take `team`, its live members.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MissionDoc, MissionTrigger } from '@threat-command/packs/sim';
import { hasStatus } from '../../src';
import type { DamageInfo, ObjectId, SimEvent, SimObject } from '../../src';
import { missionDoc, missionWorld } from './missionWorld';
import type { MissionWorld } from './missionWorld';

const SECOND = 30;
const landfall = JSON.parse(readFileSync(new URL('../../../../content/campaign/act1/landfall.json', import.meta.url), 'utf8')) as MissionDoc;
const LAST = landfall.triggers.find((t) => t.id === 'lastStanding') as MissionTrigger;

/** A world whose mission is the `break` objective (active) and Landfall's own trigger, at `difficulty`. Slot 2 starts with its Command Hub (missionWorld) and nothing else. */
const world = (difficulty: 'easy' | 'normal' | 'hard' = 'easy'): MissionWorld => missionWorld(missionDoc({
  difficulty: { default: difficulty },
  objectives: [{ id: 'break', kind: 'primary', start: 'active' }],
  triggers: [LAST],
}));
const pings = (g: MissionWorld): [number, number][] => g.ofType('missionPing').map((e) => [e.x, e.y]);
const says = (g: MissionWorld): string[] => g.ofType('missionSay').map((e) => e.line);
/** Slot 1's unit kills `victim` (credited, as a shot is: the killer's owner's kill count rises). */
const killedBy = (g: MissionWorld, killer: SimObject, victim: SimObject): void => {
  const damage: DamageInfo = { source: killer.id, sourcePlayer: 1, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null };
  g.world.kill(victim.id, { damage, killer: killer.id });
};
/** The first tick a `missionPing` came on, or -1. */
const pingTick = (g: MissionWorld): number => (g.ofType('missionPing')[0] as Extract<SimEvent, { type: 'missionPing' }> | undefined)?.tick ?? -1;

describe('Landfall\'s last-building hint (Easy and Normal)', () => {
  it('is the committed trigger: Easy and Normal, while `break` is active, one counting Kiln object left, half a minute without a kill by slot 1', () => {
    expect(LAST.difficulty).toEqual(['easy', 'normal']);
    expect(LAST.when).toEqual([
      { type: 'objective', id: 'break', is: 'active' },
      { type: 'standing', player: 2, atMost: 1 },
      { type: 'noKills', player: 1, forSeconds: 30 },
    ]);
    expect(LAST.do.slice(0, 2)).toEqual([{ type: 'pingStanding', player: 2 }, { type: 'say', line: 'last' }]);
    // then ten timers, each marking the building again (lastMark1 to lastMark10)
    expect(LAST.do.slice(2).map((a) => (a.type === 'startTimer' ? a.seconds : a.type))).toEqual([12, 24, 36, 48, 60, 72, 84, 96, 108, 120]);
  });

  it('with one Kiln building left and no kill, pings it once at 30 s, not before, and says the line', () => {
    const g = world();
    g.run(30 * SECOND - 2);
    expect(pings(g)).toEqual([]);
    g.run(4 * SECOND);
    expect(pings(g)).toEqual([[g.hubs[2]?.pos.x, g.hubs[2]?.pos.y]]);
    expect(pingTick(g)).toBeGreaterThanOrEqual(30 * SECOND - 1);
    expect(pingTick(g)).toBeLessThanOrEqual(30 * SECOND + 1);
    expect(says(g)).toEqual(['last']);
    g.run(120 * SECOND);
    expect(pings(g)).toHaveLength(1); // a trigger fires once
  });

  it('waits while two Kiln buildings stand, and pings the one left as soon as the other goes, if slot 1 has killed nothing for half a minute', () => {
    const g = world();
    const depot = g.make('u2050.CommandHub', 2, 2600, 2200);
    g.run(40 * SECOND);
    expect(pings(g)).toEqual([]); // two count for victory
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [depot.id as ObjectId] }); // not slot 1's kill: no killer
    g.run(2);
    expect(pings(g)).toEqual([[g.hubs[2]?.pos.x, g.hubs[2]?.pos.y]]);
  });

  it('a kill by slot 1 starts the half minute over: the building that falls at 15 s puts the ping at 45 s', () => {
    const g = world();
    const second = g.make('u2050.CommandHub', 2, 2600, 2200);
    const shooter = g.make('u2050.Warden', 1, 2500, 2200);
    g.run(15 * SECOND);
    const killsBefore = g.world.players[1]?.kills ?? 0;
    killedBy(g, shooter, second);
    expect(g.world.players[1]?.kills).toBe(killsBefore + 1);
    g.run(25 * SECOND); // 40 s: 25 s after the kill
    expect(pings(g)).toEqual([]);
    g.run(6 * SECOND);
    expect(pings(g)).toEqual([[g.hubs[2]?.pos.x, g.hubs[2]?.pos.y]]);
    expect(pingTick(g)).toBeGreaterThanOrEqual(45 * SECOND - 1);
    expect(pingTick(g)).toBeLessThanOrEqual(45 * SECOND + 2);
  });

  it('never fires on Hard: the trigger is not compiled there', () => {
    for (const level of ['hard'] as const) {
      const g = world(level);
      expect(g.world.missionSpec?.triggers.map((t) => t.id)).toEqual([]);
      g.run(90 * SECOND);
      expect([level, pings(g)]).toEqual([level, []]);
    }
  });

  it('needs `break` active: with the objective hidden, a lone building and a quiet half minute do nothing', () => {
    const g = missionWorld(missionDoc({ objectives: [{ id: 'break', kind: 'primary', start: 'hidden' }], triggers: [LAST] }));
    g.run(90 * SECOND);
    expect(pings(g)).toEqual([]);
  });

  it('a checkpoint keeps the kill watch: restored at 22 s, a second world pings on the same tick as the first', () => {
    const a = world();
    const second = a.make('u2050.CommandHub', 2, 2600, 2200);
    const shooter = a.make('u2050.Warden', 1, 2500, 2200);
    a.run(10 * SECOND);
    killedBy(a, shooter, second);
    a.run(12 * SECOND);
    const saved = JSON.parse(JSON.stringify(a.world.checkpoint())) as ReturnType<MissionWorld['world']['checkpoint']>;
    const b = world();
    b.make('u2050.CommandHub', 2, 2600, 2200);
    b.make('u2050.Warden', 1, 2500, 2200);
    b.world.restore(saved); // refuses itself on a differing hash or controllers hash
    expect(b.world.controllersHash()).toBe(a.world.controllersHash());
    a.run(25 * SECOND);
    b.run(25 * SECOND);
    expect(pingTick(b)).toBe(pingTick(a));
    expect(pingTick(a)).toBeGreaterThanOrEqual(40 * SECOND - 1);
  });
});

const darkHarbour = JSON.parse(readFileSync(new URL('../../../../content/campaign/act1/dark-harbour.json', import.meta.url), 'utf8')) as MissionDoc;
const HARBOUR_LAST = darkHarbour.triggers.filter((t) => t.id === 'lastStanding') as MissionTrigger[];

/** Dark Harbour as committed, with the hint and its `break` objective (active) on top. Its relay team is the Reactor, a Fabricator (the one structure of it that counts for
 * victory), two Sentinels and a Veto, placed by the mission; `won` ends the game when the team is gone. */
const harbour = (difficulty: 'easy' | 'normal' | 'hard' = 'easy'): MissionWorld => missionWorld({
  ...darkHarbour,
  difficulty: { default: difficulty },
  objectives: [{ id: 'break', kind: 'primary', start: 'active' }],
  triggers: HARBOUR_LAST,
});
/** The live members of the relay team, in the order the mission recorded them at placement (a destroyed or dying one stops counting). */
const relay = (g: MissionWorld): ObjectId[] => (g.world.missionState?.teams.find((t) => t.id === 'relay')?.members ?? []).filter((id) => {
  const o = g.world.get(id);
  return o !== undefined && !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying');
});
const kindOf = (g: MissionWorld, id: ObjectId): string | undefined => g.world.get(id)?.template.id;
/** Removes the given objects with the debug kill, which is not a kill by slot 1: the kill watch does not move. */
const removeUnkilled = (g: MissionWorld, ids: readonly ObjectId[]): void => {
  if (ids.length === 0) return;
  g.world.enqueue({ type: 'debug.kill', player: 1, objects: [...ids] });
  g.run(2);
};

describe('Dark Harbour\'s last relay structure hint (Easy)', () => {
  it('is the committed trigger: Easy only, while `break` is active, one live relay structure left, a minute without a kill by slot 1', () => {
    const hint = darkHarbour.triggers.find((t) => t.id === 'lastStanding');
    expect(hint?.difficulty).toEqual(['easy']);
    expect(hint?.when).toEqual([
      { type: 'objective', id: 'break', is: 'active' },
      { type: 'standing', team: 'relay', atMost: 1 },
      { type: 'noKills', player: 1, forSeconds: 60 },
    ]);
    expect(hint?.do).toEqual([{ type: 'pingStanding', team: 'relay' }, { type: 'say', line: 'last' }]);
  });

  it('with one relay structure left and no kill, marks that one at 60 s, not before, and says the line', () => {
    const g = harbour();
    expect(relay(g)).toHaveLength(5);
    removeUnkilled(g, relay(g).filter((id) => kindOf(g, id) !== 'u2050.Fabricator'));
    const left = g.world.get(relay(g)[0] as ObjectId);
    expect(relay(g)).toHaveLength(1);
    expect(left?.template.id).toBe('u2050.Fabricator');
    g.run(60 * SECOND - 4);
    expect(pings(g)).toEqual([]);
    g.run(6 * SECOND);
    expect(pings(g)).toEqual([[left?.pos.x, left?.pos.y]]);
    expect(pingTick(g)).toBeGreaterThanOrEqual(60 * SECOND - 1);
    expect(pingTick(g)).toBeLessThanOrEqual(60 * SECOND + 2);
    expect(says(g)).toEqual(['last']);
    g.run(120 * SECOND);
    expect(pings(g)).toHaveLength(1); // a trigger fires once
  });

  it('waits while two relay structures stand, then marks the one left as soon as the other goes, if nothing has been killed for a minute', () => {
    const g = harbour();
    removeUnkilled(g, relay(g).filter((id) => !['u2050.Fabricator', 'u2050.Veto'].includes(kindOf(g, id) ?? '')));
    expect(relay(g)).toHaveLength(2);
    g.run(70 * SECOND);
    expect(pings(g)).toEqual([]); // two stand
    removeUnkilled(g, relay(g).filter((id) => kindOf(g, id) === 'u2050.Veto'));
    const fab = g.world.get(relay(g)[0] as ObjectId);
    expect(relay(g)).toHaveLength(1);
    g.run(2);
    expect(pings(g)).toEqual([[fab?.pos.x, fab?.pos.y]]);
  });

  it('a kill by slot 1 restarts the minute: the second structure that falls at 30 s puts the mark at 90 s', () => {
    const g = harbour();
    removeUnkilled(g, relay(g).filter((id) => !['u2050.Fabricator', 'u2050.Veto'].includes(kindOf(g, id) ?? '')));
    g.run(30 * SECOND);
    const veto = g.world.get(relay(g).find((id) => kindOf(g, id) === 'u2050.Veto') as ObjectId);
    const shooter = g.make('u2050.Warden', 1, 900, 900); // far from the relay: it cannot shoot on its own and add kills
    const damage: DamageInfo = { source: shooter.id, sourcePlayer: 1, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null };
    g.world.kill(veto?.id as ObjectId, { damage, killer: shooter.id });
    g.run(55 * SECOND);
    expect(pings(g)).toEqual([]); // 85 s: 55 s after the kill at 30 s, not yet a minute
    g.run(6 * SECOND);
    expect(pings(g)).toHaveLength(1);
    expect(pingTick(g)).toBeGreaterThanOrEqual(90 * SECOND - 1);
    expect(pingTick(g)).toBeLessThanOrEqual(90 * SECOND + 3); // the kill lands a tick or two after 30 s
  });

  it('never fires on Normal or Hard: the trigger is not compiled there', () => {
    for (const level of ['normal', 'hard'] as const) {
      const g = harbour(level);
      expect(g.world.missionSpec?.triggers.map((t) => t.id)).toEqual([]);
      removeUnkilled(g, relay(g).filter((id) => kindOf(g, id) !== 'u2050.Fabricator'));
      g.run(90 * SECOND);
      expect([level, pings(g)]).toEqual([level, []]);
    }
  });
});
