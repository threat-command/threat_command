// The skirmish setup model (Milestone 6 plan 7.4 item 4): slots with AI difficulty and colours, unique colours and positions, a request the worker can start.
import { beforeAll, describe, expect, it } from 'vitest';
import { useStockSides } from './sides';
import { CASH_CHOICES, PLAYER_COLORS, SLOT_MODES, defaultSetup, problems, requestOf, setCash, setSlot, setupFromParams } from '../../src/ui/skirmishSetup';
import { SIDE_KEYS } from '../../src/ui/skirmishChoice';

beforeAll(() => { useStockSides(); });

describe('defaultSetup', () => {
  it('you (USA, blue, position 1) against a Medium China AI (red, position 2); the rest of the map\'s slots closed', () => {
    const m = defaultSetup('zh.tournament-desert', 4);
    expect(m.slots.map((s) => s.mode)).toEqual(['human', 'normal', 'closed', 'closed']);
    expect(m.slots[0]).toMatchObject({ side: 'usa', color: 2, start: 1 });
    expect(PLAYER_COLORS[2]?.name).toBe('Blue');
    expect(m.slots[1]).toMatchObject({ side: 'china', color: 1, start: 2 });
    expect(PLAYER_COLORS[1]?.name).toBe('Red');
    expect(m.cash).toBe(10000);
    expect(problems(m)).toEqual([]);
  });

  it('has eight colours, five slot modes and the 10,000 default among the cash choices', () => {
    expect(PLAYER_COLORS).toHaveLength(8);
    expect(SLOT_MODES.map((s) => s.label)).toEqual(['Human', 'Easy AI', 'Medium AI', 'Hard AI', 'Closed']);
    expect(CASH_CHOICES).toContain(10000);
  });

  it('a map has at least two slots and at most eight', () => {
    expect(defaultSetup('m', 1).slots).toHaveLength(2);
    expect(defaultSetup('m', 12).slots).toHaveLength(8);
  });

  it('closed slots get colours no open slot has', () => {
    const m = defaultSetup('m', 6);
    const open = m.slots.filter((s) => s.mode !== 'closed').map((s) => s.color);
    for (const s of m.slots.filter((x) => x.mode === 'closed')) expect(open).not.toContain(s.color);
  });
});

describe('setSlot', () => {
  it('a colour another open slot has is swapped, so colours stay unique', () => {
    const m = setSlot(defaultSetup('m', 4), 1, { color: 2 }); // the AI wants blue, the human\'s
    expect(m.slots[1]?.color).toBe(2);
    expect(m.slots[0]?.color).toBe(1); // the human gets the AI\'s old red
    expect(problems(m)).toEqual([]);
  });

  it('taking a start another open slot has leaves that slot with none (Random), so placing one player never moves another (solar.io, 2026-12-09)', () => {
    const m = setSlot(defaultSetup('m', 4), 1, { start: 1 });
    expect([m.slots[0]?.start, m.slots[1]?.start]).toEqual(['random', 1]);
    expect(problems(m)).toEqual([]);
    // the blank one can then be placed anywhere free without moving anyone
    const placed = setSlot(m, 0, { start: 2 });
    expect([placed.slots[0]?.start, placed.slots[1]?.start]).toEqual([2, 1]);
  });

  it('making a slot Human makes the old human a Medium AI: there is exactly one', () => {
    const m = setSlot(defaultSetup('m', 4), 2, { mode: 'human' });
    expect(m.slots.map((s) => s.mode)).toEqual(['normal', 'normal', 'human', 'closed']);
  });

  it('opening a closed slot gives it a free colour', () => {
    const m = setSlot(defaultSetup('m', 4), 2, { mode: 'hard' });
    const colors = m.slots.filter((s) => s.mode !== 'closed').map((s) => s.color);
    expect(new Set(colors).size).toBe(3);
    expect(m.slots[2]?.mode).toBe('hard');
  });

  it('opening a closed slot whose start an open player took gives it the first free start, so the game can still start', () => {
    // the AI takes start 3 while slot 3 (which sits on start 3) is closed; opening slot 3 must not put two players on start 3
    const took = setSlot(defaultSetup('m', 4), 1, { start: 3 });
    expect(took.slots.map((s) => s.start)).toEqual([1, 3, 3, 4]); // a closed slot does not swap
    const m = setSlot(took, 2, { mode: 'hard' });
    expect(m.slots.map((s) => s.start)).toEqual([1, 3, 2, 4]);
    expect(problems(m)).toEqual([]);
    // a slot opened on a start of its own keeps it; one opened with a start asked for gets that one, and whoever had it is left with none
    expect(setSlot(took, 3, { mode: 'easy' }).slots[3]?.start).toBe(4);
    const asked = setSlot(took, 2, { mode: 'easy', start: 1 });
    expect(asked.slots.map((s) => s.start)).toEqual(['random', 3, 1, 4]);
    expect(problems(asked)).toEqual([]);
  });

  it('an unknown slot and the original model are left alone', () => {
    const m = defaultSetup('m', 4);
    expect(setSlot(m, 9, { mode: 'easy' })).toBe(m);
    expect(m.slots[1]?.mode).toBe('normal');
  });

  it('cash is a non-negative whole number', () => {
    expect(setCash(defaultSetup('m', 2), 12345.9).cash).toBe(12345);
    expect(setCash(defaultSetup('m', 2), -5).cash).toBe(0);
    expect(setCash(defaultSetup('m', 2), Number.NaN).cash).toBe(10000);
  });
});

describe('problems', () => {
  it('names what stops a start: no human, no opponent, a shared colour, a shared position, a position off the map', () => {
    const base = defaultSetup('m', 4);
    expect(problems(setSlot(base, 0, { mode: 'closed' }))).toContain('There must be exactly one human player.');
    expect(problems(setSlot(base, 1, { mode: 'closed' }))).toContain('Open at least one more slot for an opponent.');
    const sameColor = { ...base, slots: base.slots.map((s, i) => (i === 1 ? { ...s, color: 2 } : s)) };
    expect(problems(sameColor)).toContain('Two players share a colour.');
    const samePos = { ...base, slots: base.slots.map((s, i) => (i === 1 ? { ...s, start: 1 } : s)) };
    expect(problems(samePos)).toContain('Two players share a start position.');
    const off = { ...base, slots: base.slots.map((s, i) => (i === 1 ? { ...s, start: 9 } : s)) };
    expect(problems(off)).toContain('A start position is not on this map.');
  });

  it('two humans are a problem', () => {
    const base = defaultSetup('m', 4);
    const two = { ...base, slots: base.slots.map((s, i) => (i === 1 ? { ...s, mode: 'human' as const } : s)) };
    expect(problems(two)).toContain('There must be exactly one human player.');
  });
});

describe('requestOf', () => {
  it('the human is player 1, the AIs follow in slot order with their difficulty, colour and position', () => {
    let m = defaultSetup('m', 4);
    m = setSlot(m, 2, { mode: 'hard', side: 'usa', start: 3 });
    m = setSlot(m, 1, { mode: 'easy' });
    m = setCash(m, 20000);
    const r = requestOf(m);
    expect(r.startingCash).toBe(20000);
    expect(r.slots.map((s) => [s.kind, s.difficulty, s.start])).toEqual([['human', null, 1], ['ai', 'easy', 2], ['ai', 'hard', 3]]);
    expect(r.slots[0]).toMatchObject({ faction: 'zh.FactionAmerica', color: 2 });
    expect(r.slots[1]).toMatchObject({ faction: 'zh.FactionChina' });
  });

  it('a human in the second slot still becomes player 1', () => {
    const m = setSlot(defaultSetup('m', 2), 1, { mode: 'human' });
    const r = requestOf(m);
    expect(r.slots[0]?.kind).toBe('human');
    expect(r.slots[0]?.start).toBe(2);
    expect(r.slots[1]?.kind).toBe('ai');
  });

  it('random positions are drawn from the ones nobody took, by the given random source', () => {
    let m = defaultSetup('m', 4);
    m = setSlot(m, 1, { start: 'random' });
    expect(requestOf(m, () => 0).slots[1]?.start).toBe(2); // free: 2, 3, 4
    expect(requestOf(m, () => 0.99).slots[1]?.start).toBe(4);
    expect(requestOf(m, () => 0.5).slots[1]?.start).toBe(3);
  });

  it('refuses a model with problems', () => {
    expect(() => requestOf(setSlot(defaultSetup('m', 4), 0, { mode: 'closed' }))).toThrow(/exactly one human/);
  });
});

describe('setupFromParams (QA URLs)', () => {
  const p = (q: string) => new URLSearchParams(q);

  it('a map alone is the default game', () => {
    expect(setupFromParams(p(''), 'm', 4)).toEqual(defaultSetup('m', 4));
  });

  it('faction, ai difficulty, colours, positions and cash', () => {
    const m = setupFromParams(p('faction=china&ai=hard&color=5&aicolor=0&start=3&aistart=1&cash=20000'), 'm', 4);
    expect(m.slots[0]).toMatchObject({ mode: 'human', side: 'china', color: 5, start: 3 });
    expect(m.slots[1]).toMatchObject({ mode: 'hard', side: 'usa', color: 0, start: 1 });
    expect(m.cash).toBe(20000);
    expect(problems(m)).toEqual([]);
  });

  it('medium is the default difficulty; opponents=3 opens three AIs with distinct colours and positions', () => {
    const m = setupFromParams(p('opponents=3'), 'm', 4);
    expect(m.slots.map((s) => s.mode)).toEqual(['human', 'normal', 'normal', 'normal']);
    expect(new Set(m.slots.map((s) => s.color)).size).toBe(4);
    expect(new Set(m.slots.map((s) => s.start)).size).toBe(4);
  });

  it('ai=none leaves the human alone with an inert map (a problem the screen reports)', () => {
    const m = setupFromParams(p('ai=none'), 'm', 2);
    expect(m.slots[1]?.mode).toBe('closed');
    expect(problems(m)).toContain('Open at least one more slot for an opponent.');
  });

  it('a colour the AI would clash with is replaced by a free one', () => {
    const m = setupFromParams(p('color=1&aicolor=1'), 'm', 2);
    expect(m.slots[0]?.color).toBe(1);
    expect(m.slots[1]?.color).not.toBe(1);
  });
});

describe('eight-side setup (Milestone 6b)', () => {
  const p = (q: string) => new URLSearchParams(q);
  it('every slot can take any of the eight sides and the request carries that faction', () => {
    let m = defaultSetup('zh.m', 2);
    m = setSlot(m, 0, { side: 'usaLaser' });
    m = setSlot(m, 1, { side: 'chinaNuke' });
    const r = requestOf(m, () => 0);
    expect(r.slots.map((s) => [s.side, s.faction])).toEqual([['usaLaser', 'zh.FactionAmericaLaserGeneral'], ['chinaNuke', 'zh.FactionChinaNukeGeneral']]);
  });
  it('?faction= and the AI default follow the family: a China general plays a USA AI', () => {
    const m = setupFromParams(p('faction=chinaTank'), 'm', 2);
    expect(m.slots.map((s) => s.side)).toEqual(['chinaTank', 'usa']);
    expect(setupFromParams(p('faction=usaAirForce'), 'm', 2).slots[1]?.side).toBe('china');
  });
});

describe('twelve-side setup with Random (GLA milestone WP-D)', () => {
  const p = (q: string) => new URLSearchParams(q);
  it('every one of the twelve sides can be taken by a slot, and the request carries its faction', () => {
    const seen: string[] = [];
    for (const side of SIDE_KEYS) {
      const r = requestOf(setSlot(defaultSetup('zh.m', 2), 0, { side }), () => 0);
      expect(r.slots[0]?.side).toBe(side);
      seen.push(r.slots[0]!.faction);
    }
    expect(seen).toHaveLength(12);
    expect(new Set(seen).size).toBe(12);
    expect(seen.slice(8)).toEqual(['zh.FactionGLA', 'zh.FactionGLADemolitionGeneral', 'zh.FactionGLAStealthGeneral', 'zh.FactionGLAToxinGeneral']);
  });
  it('a Random slot draws one of the twelve when the game starts; the model keeps Random until then', () => {
    let m = setSlot(defaultSetup('zh.m', 2), 0, { side: 'random' });
    expect(m.slots[0]?.side).toBe('random');
    expect(problems(m)).toEqual([]);
    // the draw is the setup's random source: 0 is the first side, just under 1 the last
    expect(requestOf(m, () => 0).slots[0]).toMatchObject({ side: 'usa', faction: 'zh.FactionAmerica' });
    expect(requestOf(m, () => 0.99).slots[0]).toMatchObject({ side: 'glaToxin', faction: 'zh.FactionGLAToxinGeneral' });
    // every side is reachable
    const reached = new Set(Array.from({ length: 12 }, (_, i) => requestOf(m, () => (i + 0.5) / 12).slots[0]!.side));
    expect(reached.size).toBe(12);
    // a Random AI draws too (after the slots before it), and an explicit side does not use the random source
    m = setSlot(m, 1, { side: 'random' });
    const seq = [0, 0.99];
    let i = 0;
    expect(requestOf(m, () => seq[i++ % seq.length] as number).slots.map((s) => s.side)).toEqual(['usa', 'glaToxin']);
    m = setSlot(m, 0, { side: 'china' });
    i = 0;
    expect(requestOf(m, () => seq[i++ % seq.length] as number).slots.map((s) => s.side)).toEqual(['china', 'usa']);
  });
  it('?faction=random makes both slots Random; a GLA player plays a USA AI', () => {
    expect(setupFromParams(p('faction=random'), 'm', 2).slots.map((s) => s.side)).toEqual(['random', 'random']);
    expect(setupFromParams(p('faction=glaStealth'), 'm', 2).slots.map((s) => s.side)).toEqual(['glaStealth', 'usa']);
  });
});

describe('the Team column (EA Team combo: None, 1 to 4)', () => {
  it('a team on a slot reaches the request for that slot; None is left out, so a game with no teams asks as before', () => {
    const withTeam = requestOf(setSlot(defaultSetup('zh.tournament-desert', 3), 1, { team: 2 }));
    expect(withTeam.slots.map((s) => [s.kind, s.team])).toEqual([['human', undefined], ['ai', 2]]);
    expect('team' in withTeam.slots[0]!).toBe(false);
    expect('team' in requestOf(setSlot(defaultSetup('zh.tournament-desert', 3), 1, { team: 0 })).slots[1]!).toBe(false);
    expect(requestOf(defaultSetup('zh.tournament-desert', 3)).slots.some((s) => 'team' in s)).toBe(false);
  });
});
