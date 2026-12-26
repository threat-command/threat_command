// WP-4F: the 2050 skirmish setup's rules (ui/theme2050/setupModel.ts): one slot per start of the chosen map, the slot choices kept across a map change, teams, the game's slots
// with the person first, and the remembered setup.
import { beforeAll, describe, expect, it } from 'vitest';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { defaultForm } from '../../src/editor/ui/generate';
import type { MapPick } from '../../src/ui/theme2050/setupModel';
import { DEFAULT_CASH_2050, decodeSetup, describeSetup, encodeSetup, fillOpen, mapKey, newSetup, setupProblems, sidesOf, slotsForGame, withHumanStart, withMap, withSlot, withTeam } from '../../src/ui/theme2050/setupModel';
import { formFrom } from '../../src/ui/theme2050/shell';

const SIDES = ['argent', 'kiln', 'fray'];
beforeAll(() => {
  configureSides([
    ['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }],
    ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }],
    ['fray', { faction: 'u2050.FactionFray', label: 'Fray', family: 'fray' }],
  ]);
});

const gen = (seed: number, players: number): MapPick => ({ source: 'generate', form: { ...defaultForm(seed, 'u2050.temperate'), players } });

describe('a new setup', () => {
  it('is you as Argent against a Medium AI of Kiln, one row per start, every further start closed, nobody on a team', () => {
    const s = newSetup(gen(5, 4), 4);
    expect(s.model.slots.map((x) => [x.mode, x.side])).toEqual([['human', 'argent'], ['normal', 'kiln'], ['closed', 'argent'], ['closed', 'kiln']]);
    expect(s.teams).toEqual([0, 0, 0, 0]);
    expect(setupProblems(s)).toEqual([]);
  });

  it('starts everyone with $15,000 (the 2050 economy, x1.5)', () => {
    expect(DEFAULT_CASH_2050).toBe(15000);
    expect(newSetup(gen(5, 2), 2).model.cash).toBe(15000);
  });
});

describe('the Sides block and the shortcuts', () => {
  it('groups each team as one side and a player on no team as a side alone, and says whether the game can start', () => {
    let s = fillOpen(newSetup(gen(5, 4), 4), SIDES);
    s = withTeam(withTeam(withTeam(withTeam(s, 0, 1), 1, 2), 2, 1), 3, 0);
    const v = sidesOf(s);
    expect(v.groups.map((g) => [g.label, g.slots])).toEqual([['Team 1', [0, 2]], ['Team 2', [1]], ['Medium AI', [3]]]);
    expect(v.verdict).toEqual({ ok: true, text: '2 vs 1 vs 1. Ready to start.' });
    const one = withTeam(withTeam(withTeam(withTeam(s, 0, 1), 1, 1), 2, 1), 3, 1);
    expect(sidesOf(one).verdict).toEqual({ ok: false, text: 'Everyone is on one team: there is nobody to fight.' });
  });

  it('Fill open slots makes every closed slot a Medium AI, the other army and yours in turn', () => {
    const s = fillOpen(newSetup(gen(5, 4), 4), SIDES);
    expect(s.model.slots.map((x) => [x.mode, x.side])).toEqual([['human', 'argent'], ['normal', 'kiln'], ['normal', 'argent'], ['normal', 'kiln']]);
    expect(setupProblems(s)).toEqual([]);
  });

  it('a click on a start marker gives you that start; whoever had it takes yours', () => {
    const s = withSlot(withSlot(newSetup(gen(5, 3), 3), 0, { start: 1 }), 1, { start: 3 });
    const t = withHumanStart(s, 3);
    expect(t.model.slots[0]?.start).toBe(3);
    expect(t.model.slots[1]?.start).not.toBe(3);
    expect(withHumanStart(s, 9)).toBe(s);
  });

  it('a Start picked for an AI is its own; whoever had that start is left with none (blank), and the game puts each player on its start', () => {
    const s = fillOpen(newSetup(gen(5, 4), 4), SIDES);
    expect(s.model.slots.map((x) => x.start)).toEqual([1, 2, 3, 4]);
    // player 2 (an AI) takes start 3: player 3, who had it, is left with none and nobody else moves (solar.io, 2026-12-09)
    const blank = withSlot(s, 1, { start: 3 });
    expect(blank.model.slots.map((x) => x.start)).toEqual([1, 3, 'random', 4]);
    expect(setupProblems(blank)).toEqual([]);
    expect(slotsForGame(blank, () => 0).map((x) => x.start)).toEqual([1, 3, 2, 4]); // the blank one gets the start nobody has
    const t = withSlot(blank, 2, { start: 2 });
    expect(t.model.slots.map((x) => x.start)).toEqual([1, 3, 2, 4]);
    expect(slotsForGame(t, () => 0).map((x) => x.start)).toEqual([1, 3, 2, 4]); // you first, then the AIs in slot order
    // an AI taking your start: you are left with none
    expect(withSlot(t, 3, { start: 1 }).model.slots.map((x) => x.start)).toEqual(['random', 3, 2, 1]);
    // Random: the AI gives its start up and nobody moves; the game draws it one of the starts nobody has
    const r = withSlot(t, 1, { start: 'random' });
    expect(r.model.slots.map((x) => x.start)).toEqual([1, 'random', 2, 4]);
    expect(slotsForGame(r, () => 0).map((x) => x.start)).toEqual([1, 3, 2, 4]);
  });

  it('an AI may take a closed slot\'s start: filling the open slots then puts the new player on the start left free', () => {
    const s = withSlot(newSetup(gen(5, 4), 4), 1, { start: 3 }); // slot 3 is closed and sits on start 3
    expect(s.model.slots.map((x) => x.start)).toEqual([1, 3, 3, 4]);
    const f = fillOpen(s, SIDES);
    expect(f.model.slots.map((x) => x.start)).toEqual([1, 3, 2, 4]);
    expect(setupProblems(f)).toEqual([]);
  });

  it('describes the last setup for the main menu', () => {
    const s = fillOpen(newSetup(gen(2050, 4), 4), SIDES);
    const label = (k: string): string => k.charAt(0).toUpperCase() + k.slice(1);
    expect(describeSetup(s, label, () => 'Generated map, seed 2050')).toBe('Argent with 3 AI · Generated map, seed 2050 · $15,000');
  });
});

describe('another map', () => {
  it('keeps the slots it can, closes the new ones, and a start the map no longer has becomes Random', () => {
    let s = newSetup(gen(5, 4), 4);
    s = withSlot(s, 2, { mode: 'hard', side: 'fray', start: 4 });
    s = withTeam(s, 2, 2);
    const smaller = withMap(s, gen(6, 3), 3);
    expect(smaller.model.slots).toHaveLength(3);
    expect(smaller.model.slots[2]).toMatchObject({ mode: 'hard', side: 'fray', start: 'random' });
    expect(smaller.teams).toEqual([0, 0, 2]);
    const bigger = withMap(smaller, gen(7, 6), 6);
    expect(bigger.model.slots.slice(3).map((x) => x.mode)).toEqual(['closed', 'closed', 'closed']);
    expect(bigger.teams).toEqual([0, 0, 2, 0, 0, 0]);
    expect(bigger.model.mapId).toBe(mapKey(gen(7, 6)));
  });

  it('gives the person the first slot again when the slot that was theirs is gone', () => {
    let s = newSetup(gen(5, 4), 4);
    s = withSlot(s, 3, { mode: 'human' });
    const two = withMap(s, gen(8, 2), 2);
    expect(two.model.slots.filter((x) => x.mode === 'human')).toHaveLength(1);
    expect(two.model.slots[0]?.mode).toBe('human');
  });
});

describe('teams', () => {
  it('refuse a game where every open player is on one team', () => {
    let s = newSetup(gen(5, 2), 2);
    s = withTeam(withTeam(s, 0, 1), 1, 1);
    expect(setupProblems(s)).toEqual(['Everyone is on one team: there is nobody to fight.']);
    expect(setupProblems(withTeam(s, 1, 2))).toEqual([]);
  });

  it('ignore a team number the setup does not offer', () => {
    const s = newSetup(gen(5, 2), 2);
    expect(withTeam(s, 0, 9)).toBe(s);
  });
});

describe('the game\'s slots', () => {
  it('put the person first and keep each slot\'s own team, faction, colour and difficulty', () => {
    let s = newSetup(gen(5, 3), 3);
    s = withSlot(s, 0, { mode: 'easy', side: 'kiln', color: 4, start: 2 });
    s = withSlot(s, 1, { mode: 'hard', side: 'fray', color: 6, start: 3 });
    s = withSlot(s, 2, { mode: 'human', side: 'argent', color: 2, start: 1 });
    s = withTeam(withTeam(s, 0, 2), 2, 1);
    const slots = slotsForGame(s, () => 0);
    expect(slots).toEqual([
      { kind: 'human', difficulty: null, faction: 'u2050.FactionArgent', color: 2, start: 1, team: 1 },
      { kind: 'ai', difficulty: 'easy', faction: 'u2050.FactionKiln', color: 4, start: 2, team: 2 },
      { kind: 'ai', difficulty: 'hard', faction: 'u2050.FactionFray', color: 6, start: 3 },
    ]);
  });

  it('draw a Random faction and a Random start from the setup\'s random source', () => {
    let s = newSetup(gen(5, 3), 3);
    s = withSlot(s, 1, { side: 'random', start: 'random' });
    const slots = slotsForGame(s, () => 0.99);
    expect(slots[1]?.faction).toBe('u2050.FactionFray');
    expect(slots[1]?.start).toBe(3);
  });
});

describe('the remembered setup', () => {
  it('comes back as it was', () => {
    let s = newSetup(gen(77, 4), 4);
    s = withSlot(s, 2, { mode: 'normal', side: 'fray' });
    s = withTeam(s, 2, 3);
    const back = decodeSetup(encodeSetup(s), SIDES, formFrom);
    expect(back).toEqual(s);
  });

  it('is not used when it is not one: broken JSON, an unknown slot, or a setup that breaks the rules', () => {
    const s = newSetup(gen(77, 2), 2);
    expect(decodeSetup('{', SIDES, formFrom)).toBeNull();
    const raw = JSON.parse(encodeSetup(s)) as { slots: { mode: string }[] };
    raw.slots[0]!.mode = 'god';
    expect(decodeSetup(JSON.stringify(raw), SIDES, formFrom)).toBeNull();
    raw.slots[0]!.mode = 'closed';
    expect(decodeSetup(JSON.stringify(raw), SIDES, formFrom)).toBeNull(); // nobody at the keyboard
  });
});
