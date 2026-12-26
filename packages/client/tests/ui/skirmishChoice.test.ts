import { beforeAll, describe, expect, it } from 'vitest';
import { useStockSides } from './sides';
import type { MapIndexV0 } from '@threat-command/packs';
import { RANDOM_SIDE, sideInfo, SIDE_CHOICES, SIDE_KEYS, choiceFromParams, drawSide, opponentStart, otherSide, sideChoiceFromParam, sideFromParam, sideLabel, sideOfFaction, customSkirmishMaps, skirmishMapLists, skirmishMaps, skirmishRequest } from '../../src/ui/skirmishChoice';
import type { SetupChoice } from '../../src/ui/skirmishChoice';

const entry = (id: string, label: string | null, over: Partial<MapIndexV0['maps'][number]> = {}): MapIndexV0['maps'][number] => ({
  id, label, path: `maps/${id}/map.json`, official: true, skirmish: true, players: 2, size: [1000, 1000], ...over,
});

beforeAll(() => { useStockSides(); });

describe('skirmishMaps', () => {
  const index: MapIndexV0 = {
    schema: 'gen.maps/0',
    maps: [
      entry('zh.tournament-desert', 'Tournament Desert', { players: 2 }),
      entry('zh.alpine-assault', 'Alpine Assault', { players: 6 }),
      entry('zh.solo', 'Solo Test', { players: 1 }),
      entry('zh.user-map', 'User Map', { official: false }),
      entry('zh.campaign', 'Campaign', { skirmish: false }),
      entry('zh.nolabel', null),
    ],
  };
  it('keeps official skirmish maps with room for two or more, falling back to the id, and ends each label with the player count', () => {
    expect(skirmishMaps(index).map((m) => [m.id, m.label, m.name, m.players])).toEqual([
      ['zh.tournament-desert', 'Tournament Desert (2)', 'Tournament Desert', 2], ['zh.nolabel', 'zh.nolabel (2)', 'zh.nolabel', 2], ['zh.alpine-assault', 'Alpine Assault (6)', 'Alpine Assault', 6],
    ]);
  });
  it('lists the maps as EA does: fewest positions first, each group by name ignoring case, with the two maps EA hides left out', () => {
    const maps: MapIndexV0 = {
      schema: 'gen.maps/0',
      maps: [
        entry('zh.b8', 'Whiteout', { players: 8 }), entry('zh.a4', 'bear Town', { players: 4 }), entry('zh.z2', 'Winter Wolf', { players: 2 }),
        entry('zh.a2', 'Alpine Assault', { players: 2 }), entry('zh.b4', 'Armored X', { players: 4 }), entry('zh.armored-fury', 'Armored Fury', { players: 6 }),
        entry('zh.scorched-earth', 'Scorched Earth', { players: 2 }), entry('zh.c2', 'barren Badlands', { players: 2 }),
      ],
    };
    expect(skirmishMaps(maps).map((m) => m.label)).toEqual([
      'Alpine Assault (2)', 'barren Badlands (2)', 'Winter Wolf (2)', 'Armored X (4)', 'bear Town (4)', 'Whiteout (8)',
    ]);
  });
});

describe('skirmishRequest', () => {
  const choice = (over: Partial<SetupChoice> = {}): SetupChoice => ({ mapId: 'zh.tournament-desert', side: 'usa', start: 1, opponent: 'inert', cash: 10000, ...over });
  it('USA against the inert China base on the next free position', () => {
    expect(skirmishRequest(choice(), 2)).toEqual({ faction: 'zh.FactionAmerica', start: 1, opponent: { kind: 'inert', faction: 'zh.FactionChina', start: 2 }, startingCash: 10000 });
  });
  it('China against the inert USA base; start 2 leaves position 1 to the opponent', () => {
    expect(skirmishRequest(choice({ side: 'china', start: 2 }), 2)).toEqual({ faction: 'zh.FactionChina', start: 2, opponent: { kind: 'inert', faction: 'zh.FactionAmerica', start: 1 }, startingCash: 10000 });
  });
  it('no opponent, and a cash value that is cleaned up', () => {
    expect(skirmishRequest(choice({ opponent: 'none', cash: 2500.9 }), 4)).toMatchObject({ opponent: { kind: 'none' }, startingCash: 2500 });
    expect(skirmishRequest(choice({ cash: -5 }), 2).startingCash).toBe(0);
  });
  it('a start position the map does not have is an error', () => {
    expect(() => skirmishRequest(choice({ start: 3 }), 2)).toThrow(RangeError);
    expect(() => skirmishRequest(choice({ start: 0 }), 2)).toThrow(RangeError);
  });
  it('helpers', () => {
    expect([otherSide('usa'), otherSide('china')]).toEqual(['china', 'usa']);
    expect([opponentStart(1, 4), opponentStart(2, 4), opponentStart(4, 4)]).toEqual([2, 1, 1]);
  });
});

describe('choiceFromParams', () => {
  it('has no choice without ?map=', () => {
    expect(choiceFromParams(new URLSearchParams('dev-data=1'), 'zh')).toBeNull();
  });
  it('defaults: USA, position 1, the inert base, 10,000; a bare map name gets the zh. prefix', () => {
    expect(choiceFromParams(new URLSearchParams('map=tournament-desert'), 'zh')).toEqual({ mapId: 'zh.tournament-desert', side: 'usa', start: 1, opponent: 'inert', cash: 10000 });
  });
  it('reads faction, start, opponent and cash, and ignores nonsense', () => {
    expect(choiceFromParams(new URLSearchParams('map=zh.alpine-assault&faction=china&start=3&opponent=none&cash=2000'), 'zh')).toEqual({ mapId: 'zh.alpine-assault', side: 'china', start: 3, opponent: 'none', cash: 2000 });
    expect(choiceFromParams(new URLSearchParams('map=x&start=abc&cash=-4'), 'zh')).toMatchObject({ start: 1, cash: 10000 });
  });
});

describe('the twelve sides (Milestone 6b and the GLA milestone)', () => {
  it('lists the USA, China and GLA armies and the three generals of each, with the stock faction ids and a label each', () => {
    expect(SIDE_KEYS).toHaveLength(12);
    expect(SIDE_KEYS.map((k) => sideInfo(k).faction)).toEqual([
      'zh.FactionAmerica', 'zh.FactionAmericaAirForceGeneral', 'zh.FactionAmericaLaserGeneral', 'zh.FactionAmericaSuperWeaponGeneral',
      'zh.FactionChina', 'zh.FactionChinaTankGeneral', 'zh.FactionChinaInfantryGeneral', 'zh.FactionChinaNukeGeneral',
      'zh.FactionGLA', 'zh.FactionGLADemolitionGeneral', 'zh.FactionGLAStealthGeneral', 'zh.FactionGLAToxinGeneral',
    ]);
    expect(new Set(SIDE_KEYS.map((k) => sideInfo(k).label)).size).toBe(12);
    expect(SIDE_KEYS.map((k) => sideInfo(k).label).slice(8)).toEqual(['GLA', 'GLA Demolition General', 'GLA Stealth General', 'GLA Toxin General']);
    for (const family of ['usa', 'china', 'gla']) expect(SIDE_KEYS.filter((k) => sideInfo(k).family === family)).toHaveLength(4);
    // the Boss general is not a side
    expect(SIDE_KEYS.map((k) => sideInfo(k).faction).filter((f) => /Boss/.test(f))).toEqual([]);
  });
  it('the drop-down lists the twelve and Random last', () => {
    expect(SIDE_CHOICES).toHaveLength(13);
    expect(SIDE_CHOICES.slice(0, 12)).toEqual(SIDE_KEYS);
    expect(SIDE_CHOICES[12]).toBe(RANDOM_SIDE);
    expect(SIDE_CHOICES.map(sideLabel).slice(-5)).toEqual(['GLA', 'GLA Demolition General', 'GLA Stealth General', 'GLA Toxin General', 'Random']);
  });
  it('the enemy of any USA side is China and of any China or GLA side is USA', () => {
    expect(SIDE_KEYS.map((k) => otherSide(k))).toEqual(['china', 'china', 'china', 'china', 'usa', 'usa', 'usa', 'usa', 'usa', 'usa', 'usa', 'usa']);
  });
  it('?faction= takes a side key in any case or a faction id, and falls back to USA', () => {
    expect(sideFromParam('chinaNuke')).toBe('chinaNuke');
    expect(sideFromParam('usalaser')).toBe('usaLaser');
    expect(sideFromParam('zh.FactionChinaTankGeneral')).toBe('chinaTank');
    expect(sideFromParam('china')).toBe('china');
    expect(sideFromParam('gla')).toBe('gla');
    expect(sideFromParam('glatoxin')).toBe('glaToxin');
    expect(sideFromParam('zh.FactionGLAStealthGeneral')).toBe('glaStealth');
    expect(sideFromParam('boss')).toBe('usa');
    expect(sideFromParam(null)).toBe('usa');
    expect(sideChoiceFromParam('Random')).toBe('random');
    expect(sideChoiceFromParam('gla')).toBe('gla');
  });
  it('Random draws one of the twelve, uniformly over the unit interval, from the random source it is given', () => {
    expect(drawSide(() => 0)).toBe('usa');
    expect(drawSide(() => 0.999999)).toBe('glaToxin');
    const seen = new Set(Array.from({ length: 12 }, (_, i) => drawSide(() => (i + 0.5) / 12)));
    expect(seen.size).toBe(12);
    // an out-of-range source cannot index past the list
    expect(drawSide(() => 1)).toBe('glaToxin');
  });
  it('a faction id names its side', () => {
    expect(sideOfFaction('zh.FactionGLADemolitionGeneral')).toBe('glaDemolition');
    expect(sideOfFaction('zh.FactionNowhere')).toBeNull();
  });
  it('a general\'s side starts its own faction against the other army\'s base', () => {
    const r = skirmishRequest({ mapId: 'zh.m', side: 'usaSuperWeapon', start: 2, opponent: 'inert', cash: 5000 }, 4);
    expect(r.faction).toBe('zh.FactionAmericaSuperWeaponGeneral');
    expect(r.opponent).toEqual({ kind: 'inert', faction: 'zh.FactionChina', start: 1 });
  });
  it('a GLA side starts its own faction against the USA base', () => {
    const r = skirmishRequest({ mapId: 'zh.m', side: 'glaToxin', start: 2, opponent: 'inert', cash: 5000 }, 4);
    expect(r.faction).toBe('zh.FactionGLAToxinGeneral');
    expect(r.opponent).toEqual({ kind: 'inert', faction: 'zh.FactionAmerica', start: 1 });
  });
});

describe('before the ruleset is loaded', () => {
  it('there are no sides: the placeholder setup the screen builds at start names none, and nothing resolves a side', async () => {
    const { configureSides, defaultSide, sideInfo } = await import('../../src/ui/skirmishChoice');
    const { defaultSetup } = await import('../../src/ui/skirmishSetup');
    configureSides([]);
    try {
      expect(defaultSide()).toBe('');
      expect(defaultSetup('x.map', 2).slots.map((s) => s.side)).toEqual(['', '']);
      expect(() => sideInfo('')).toThrow(/no sides are configured/);
    } finally {
      useStockSides();
    }
  });
});

describe('the Official and Custom lists', () => {
  const index: MapIndexV0 = {
    schema: 'gen.maps/0',
    maps: [
      entry('zh.tournament-desert', 'Tournament Desert', { players: 2 }),
      entry('zh.armored-fury', 'Armored Fury', { players: 6 }),
      entry('zh.my-big', 'My Big Map', { official: false, players: 4 }),
      entry('zh.my-arena', 'my Arena', { official: false, players: 2 }),
      entry('zh.my-other', 'Another', { official: false, players: 2 }),
      entry('zh.my-solo', 'Solo', { official: false, players: 1 }),
      entry('zh.my-scenario', 'Scenario', { official: false, skirmish: false, players: 2 }),
    ],
  };
  it("Custom holds the skirmish maps that are not EA's, in the official order and label form; Official never holds them", () => {
    expect(customSkirmishMaps(index).map((m) => m.label)).toEqual(['Another (2)', 'my Arena (2)', 'My Big Map (4)']);
    expect(skirmishMaps(index).map((m) => m.id)).toEqual(['zh.tournament-desert']);
  });
  it('skirmishMapLists gives both, with no map in both', () => {
    const lists = skirmishMapLists(index);
    expect(lists.official.map((m) => m.id)).toEqual(['zh.tournament-desert']);
    expect(lists.custom.map((m) => m.id)).toEqual(['zh.my-other', 'zh.my-arena', 'zh.my-big']);
  });
  it('an index with only EA maps has an empty Custom list', () => {
    expect(customSkirmishMaps({ schema: 'gen.maps/0', maps: [entry('zh.a', 'A')] })).toEqual([]);
  });
});
