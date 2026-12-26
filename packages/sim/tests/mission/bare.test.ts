// Campaign T1, row 2 of docs/plans/campaign-act1.md: `SkirmishPlayerSpec.bare` starts a player with no base. Nothing is placed for it, its entry is
// `{ building: null, units: [] }` (the same as a faction with no start building), the other players' starts are as they were, and without the flag nothing changes.
import { describe, expect, it } from 'vitest';
import { compileContent, createSim, flat, realParts, skirmishPlayerSetups, startSkirmish } from '../../src';
import type { MapSource, MapWaypoint, World } from '../../src';
import { baseDRuleset } from '../fixtures/baseD';

const content = compileContent(baseDRuleset());
const wp = (name: string, x: number, y: number): MapWaypoint => ({ name, pos: { x, y, z: 5 } });
const map: MapSource = { ...flat(120, 80, 5), waypoints: [wp('player1Start', 300, 300), wp('player2Start', 900, 500)], placements: [] };

function world(): World {
  const parts = realParts(map, content);
  const w = createSim({
    seed: 1, content: parts.content ?? content, map, players: skirmishPlayerSetups(content, [{ index: 1, faction: 'fx.FactionD', color: 1 }, { index: 2, faction: 'fx.FactionUsa', color: 2 }]),
    factories: parts.factories, services: parts.services, debugCommands: true,
  });
  parts.bind?.(w);
  return w;
}

describe('startSkirmish with a bare player', () => {
  it('places nothing for it, keeps the indexes, and the other player starts exactly as without it', () => {
    const w = world();
    const started = startSkirmish(w, [{ player: 1, faction: 'fx.FactionD', start: 1, bare: true }, { player: 2, faction: 'fx.FactionUsa', start: 2 }]);
    expect(started[0]).toEqual({ player: 1, building: null, units: [] });
    expect(started[1]?.player).toBe(2);
    expect(started[1]?.building).not.toBeNull();
    expect(w.objects().filter((o) => o.owner === 1)).toEqual([]);

    const reference = world();
    const both = startSkirmish(reference, [{ player: 1, faction: 'fx.FactionD', start: 1 }, { player: 2, faction: 'fx.FactionUsa', start: 2 }]);
    expect(both[0]?.building).not.toBeNull(); // without the flag the same player has a base
    expect(started[1]?.units.length).toBe(both[1]?.units.length);
    const pos = (x: World, id: number | null) => [x.get(id as number)?.pos.x, x.get(id as number)?.pos.y];
    expect(pos(w, started[1]?.building ?? null)).toEqual(pos(reference, both[1]?.building ?? null));
  });

  it('a bare player alone gives one entry, as a one-slot game needs', () => {
    expect(startSkirmish(world(), [{ player: 1, faction: 'fx.FactionD', start: 1, bare: true }])).toEqual([{ player: 1, building: null, units: [] }]);
  });
});
