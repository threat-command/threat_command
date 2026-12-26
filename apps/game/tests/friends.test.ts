// "Friend" for the local player is the local player and its allies (team members in the setup), read from the sim's own relationships: the decoy hologram (`SyncOptions.isFriend`) and
// the minimap marks use it. Free-for-all stays "only me".
import { describe, expect, it } from 'vitest';
import { skirmishMap } from '../../../packages/sim/tests/fixtures/skirmish';
import { skirmishParts, skirmishRuleset } from '../../../packages/sim/tests/fixtures/skirmishEngine';
import { minimapMarks } from '@threat-command/client/ui/minimapModel';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';
import { isFriendOf, relationOf } from '../src/sim/relations';

/** The `ready` message of a two-player skirmish whose slots carry these team numbers (undefined: no team). */
function readyWith(teams: [number | undefined, number | undefined]): Extract<FromSim, { t: 'ready' }> {
  const posted: FromSim[] = [];
  const h = new SimHost({ fixtures: { skirmish: { ruleset: skirmishRuleset, parts: skirmishParts, map: skirmishMap } }, now: () => 0 }, (m) => void posted.push(m));
  const slot = (kind: 'human' | 'ai', faction: string, color: number, start: number, team: number | undefined) => ({ kind, difficulty: kind === 'ai' ? ('normal' as const) : null, faction, color, start, ...(team === undefined ? {} : { team }) });
  const setup: SimSetup = {
    kind: 'fixture', fixture: 'skirmish', seed: 61,
    spawns: [{ template: 'fx.Hq', owner: 1, x: 250, y: 150, yawDeg: 0 }, { template: 'fx.Hq', owner: 2, x: 950, y: 1050, yawDeg: 0 }],
    skirmish: { faction: 'fx.AiUsa', start: 1, opponent: { kind: 'none' }, startingCash: 10000, slots: [slot('human', 'fx.AiUsa', 2, 1, teams[0]), slot('ai', 'fx.AiChina', 1, 2, teams[1])] },
  };
  h.handle({ t: 'init', setup });
  return posted.find((m): m is Extract<FromSim, { t: 'ready' }> => m.t === 'ready') as Extract<FromSim, { t: 'ready' }>;
}

describe('the sim sends its relationships with ready', () => {
  it('two players on one team are allies, on different teams or none enemies', () => {
    expect(readyWith([1, 1]).relations?.[1]?.[2]).toBe('allies');
    expect(readyWith([1, 1]).relations?.[2]?.[1]).toBe('allies');
    expect(readyWith([1, 2]).relations?.[1]?.[2]).toBe('enemies');
    expect(readyWith([undefined, undefined]).relations?.[1]?.[2]).toBe('enemies');
  });
});

describe('isFriendOf', () => {
  const team = readyWith([1, 1]).relations ?? null;
  const ffa = readyWith([undefined, undefined]).relations ?? null;

  it('an ally of the local player counts as a friend, an enemy does not', () => {
    expect(isFriendOf(team, 1, 1)).toBe(true);
    expect(isFriendOf(team, 1, 2)).toBe(true);
    expect(isFriendOf(readyWith([1, 2]).relations ?? null, 1, 2)).toBe(false);
  });
  it('free-for-all is only me, and so is a world with no table (and the neutral player is never a friend)', () => {
    expect(isFriendOf(ffa, 1, 1)).toBe(true);
    expect(isFriendOf(ffa, 1, 2)).toBe(false);
    expect(isFriendOf(null, 1, 2)).toBe(false);
    expect(isFriendOf(team, 1, 0)).toBe(false);
  });
  it('every pair keeps the old answer for non-allies: enemies', () => {
    expect(relationOf(null, 1, 2)).toBe('enemies');
    expect(relationOf(ffa, 2, 1)).toBe('enemies');
  });
  it('the neutral player (map docks, civilian buildings) reads neutral, not enemy, so a click captures instead of attacking', () => {
    expect(relationOf(ffa, 1, 0)).toBe('neutral');
    expect(relationOf(team, 1, 0)).toBe('neutral');
  });
});

describe('the minimap uses the same predicate', () => {
  it('an ally is drawn as an ally, an enemy as an enemy', () => {
    const team = readyWith([1, 1]).relations ?? null;
    const poses = [{ id: 1, owner: 1, x: 10, y: 10 }, { id: 2, owner: 2, x: 20, y: 20 }, { id: 3, owner: 3, x: 30, y: 30 }] as never;
    const marks = minimapMarks(poses, 1, (a, b) => relationOf(team, a, b), null);
    expect(marks.map((m) => [m.owner, m.relation])).toEqual([[1, 'own'], [2, 'ally'], [3, 'enemy']]);
  });
});
