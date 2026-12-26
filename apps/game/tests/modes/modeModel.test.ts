// P5 (docs/plans/2050-originality.md section 15): the skirmish mode in the setup model, in the slots the game starts with, in the remembered setup, and in who may read it.
import { beforeAll, describe, expect, it } from 'vitest';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import type { ModeEntry } from '@threat-command/client/content/contentSet';
import { defaultForm } from '../../src/editor/ui/generate';
import type { MapPick } from '../../src/ui/theme2050/setupModel';
import { MODE_RANDOM, decodeSetup, encodeSetup, fillOpen, modeChoices, modeOf, newSetup, slotsForGame, withMap, withMode, withSlot } from '../../src/ui/theme2050/setupModel';
import { modeUpgradesFor, ownModeLabel, publicSlots } from '../../src/ui/theme2050/modeView';
import { modeGrant } from '../../src/sim/simHost';
import { formFrom } from '../../src/ui/theme2050/shell';
import type { SkirmishSlotSetup } from '../../src/sim/protocol';

const MODES: ModeEntry[] = [{ key: 'defensive', label: 'Defensive', upgrade: 'u2050.Upgrade_ModeDefensive' }, { key: 'aggressive', label: 'Aggressive', upgrade: 'u2050.Upgrade_ModeAggressive' }];
const SIDES = ['argent', 'kiln', 'fray'];
beforeAll(() => {
  configureSides([
    ['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }],
    ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }],
    ['fray', { faction: 'u2050.FactionFray', label: 'Fray', family: 'fray' }],
  ]);
});
const gen = (seed: number, players: number): MapPick => ({ source: 'generate', form: { ...defaultForm(seed, 'u2050.temperate'), players } });
const threeWay = () => fillOpen(newSetup(gen(5, 3), 3), SIDES);

describe('the mode of a slot', () => {
  it('until a pick is made: the game\'s first mode (Defensive) for the person, Random for every AI (solar.io, 2026-12-12)', () => {
    const s = threeWay();
    expect([0, 1, 2].map((i) => modeOf(s, i, MODES))).toEqual(['defensive', MODE_RANDOM, MODE_RANDOM]);
  });

  it('a new AI slot (a closed one opened) starts on Random too', () => {
    const s = withSlot(newSetup(gen(5, 3), 3), 2, { mode: 'hard' });
    expect(modeOf(s, 2, MODES)).toBe(MODE_RANDOM);
  });

  it('keeps the pick made for that slot only', () => {
    const s = withMode(threeWay(), 1, 'aggressive', MODES);
    expect([0, 1, 2].map((i) => modeOf(s, i, MODES))).toEqual(['defensive', 'aggressive', MODE_RANDOM]);
  });

  it('offers Random to an AI slot and not to the person; the person cannot be set to it', () => {
    const s = threeWay();
    expect(modeChoices(s, 0, MODES).map((c) => c.key)).toEqual(['defensive', 'aggressive']);
    expect(modeChoices(s, 1, MODES).map((c) => c.key)).toEqual(['defensive', 'aggressive', MODE_RANDOM]);
    expect(withMode(s, 0, MODE_RANDOM, MODES)).toBe(s);
    expect(modeOf(withMode(s, 2, MODE_RANDOM, MODES), 2, MODES)).toBe(MODE_RANDOM);
  });

  it('refuses a key the game does not have, and a game without modes has none', () => {
    const s = threeWay();
    expect(withMode(s, 1, 'sneaky', MODES)).toBe(s);
    expect(modeOf(s, 1, [])).toBe('');
  });

  it('an AI slot that was Random falls back to the first mode if it becomes the person\'s slot', () => {
    const s = withMode(threeWay(), 1, MODE_RANDOM, MODES);
    const you = withSlot(withSlot(s, 0, { mode: 'normal' }), 1, { mode: 'human' });
    expect(modeOf(you, 1, MODES)).toBe('defensive');
  });

  it('stays with its slot when the map changes: kept for the slots that stay, Random for a new AI one', () => {
    const s = withMode(withMode(threeWay(), 1, 'aggressive', MODES), 2, MODE_RANDOM, MODES);
    const smaller = withMap(s, gen(6, 2), 2);
    expect(smaller.modes).toEqual(['', 'aggressive']);
    const bigger = withMap(s, gen(7, 4), 4);
    expect(bigger.modes).toEqual(['', 'aggressive', MODE_RANDOM, '']);
    expect(modeOf(withSlot(bigger, 3, { mode: 'normal' }), 3, MODES)).toBe(MODE_RANDOM);
  });
});

describe('the slots a game starts with', () => {
  it('draw both modes for a default AI across draws, and always Defensive for the person who picked nothing', () => {
    const s = threeWay();
    const drawn = new Set<string>();
    for (const r of [0, 0.25, 0.5, 0.75, 0.99]) {
      const slots = slotsForGame(s, () => r, MODES);
      expect(slots[0]?.mode).toBe('defensive');
      for (const sl of slots.slice(1)) drawn.add(sl.mode as string);
    }
    expect([...drawn].sort()).toEqual(['aggressive', 'defensive']);
  });

  it('carry each player\'s mode, the person first', () => {
    const s = withMode(withMode(withMode(threeWay(), 0, 'aggressive', MODES), 1, 'defensive', MODES), 2, 'aggressive', MODES);
    expect(slotsForGame(s, () => 0, MODES).map((x) => [x.kind, x.mode])).toEqual([['human', 'aggressive'], ['ai', 'defensive'], ['ai', 'aggressive']]);
  });

  it('draw a Random AI mode once, with the random function given, and record the result (never "random")', () => {
    const s = withMode(threeWay(), 1, MODE_RANDOM, MODES);
    expect(slotsForGame(s, () => 0, MODES)[1]?.mode).toBe('defensive');
    expect(slotsForGame(s, () => 0.99, MODES)[1]?.mode).toBe('aggressive');
    for (const r of [0, 0.3, 0.5, 0.99999]) for (const sl of slotsForGame(s, () => r, MODES)) expect(MODES.map((m) => m.key)).toContain(sl.mode);
  });

  it('carry no mode in a game without modes (Zero Hour: nothing is granted)', () => {
    const s = withMode(threeWay(), 1, 'aggressive', MODES);
    for (const sl of slotsForGame(s, () => 0, [])) expect('mode' in sl).toBe(false);
  });
});

describe('the remembered setup', () => {
  it('keeps the modes', () => {
    const s = withMode(withMode(threeWay(), 0, 'aggressive', MODES), 2, MODE_RANDOM, MODES);
    const back = decodeSetup(encodeSetup(s), SIDES, formFrom);
    expect(back?.modes).toEqual(['aggressive', '', MODE_RANDOM]);
    expect(modeOf(back as NonNullable<typeof back>, 2, MODES)).toBe(MODE_RANDOM);
  });

  it('opens a setup from before modes on the defaults: Defensive for the person, Random for an AI', () => {
    const old = JSON.parse(encodeSetup(threeWay())) as Record<string, unknown>;
    delete old['modes'];
    const back = decodeSetup(JSON.stringify(old), SIDES, formFrom);
    expect(back).not.toBeNull();
    expect(modeOf(back as NonNullable<typeof back>, 0, MODES)).toBe('defensive');
    expect(modeOf(back as NonNullable<typeof back>, 1, MODES)).toBe(MODE_RANDOM);
  });

  it('drops a modes list of the wrong length instead of misplacing it', () => {
    const bad = { ...(JSON.parse(encodeSetup(threeWay())) as Record<string, unknown>), modes: ['aggressive'] };
    expect(decodeSetup(JSON.stringify(bad), SIDES, formFrom)?.modes).toBeUndefined();
  });
});

describe('the sim is given the upgrade of each slot\'s mode', () => {
  const table = { defensive: 'u2050.Upgrade_ModeDefensive', aggressive: 'u2050.Upgrade_ModeAggressive' };
  it('grants the mode\'s upgrade', () => {
    expect(modeGrant({ mode: 'aggressive' }, table)).toEqual({ upgrades: ['u2050.Upgrade_ModeAggressive'] });
    expect(modeGrant({ mode: 'defensive' }, table)).toEqual({ upgrades: ['u2050.Upgrade_ModeDefensive'] });
  });
  it('grants nothing to a slot with no mode, whatever the table', () => {
    expect(modeGrant({}, table)).toEqual({});
    expect(modeGrant({}, undefined)).toEqual({});
  });
  it('the match is given the table of modes only when a slot carries one', () => {
    const slot = (mode?: string): SkirmishSlotSetup => ({ kind: 'human', difficulty: null, faction: 'u2050.FactionArgent', color: 0, start: 1, ...(mode === undefined ? {} : { mode }) });
    expect(modeUpgradesFor([slot('aggressive'), slot()], MODES)).toEqual(table);
    expect(modeUpgradesFor([slot(), slot()], MODES)).toBeUndefined();
    expect(modeUpgradesFor([slot('aggressive')], [])).toEqual({});
  });
  it('refuses a mode the game does not have, rather than start as another game', () => {
    expect(() => modeGrant({ mode: 'sneaky' }, table)).toThrow(/sneaky/);
    expect(() => modeGrant({ mode: 'aggressive' }, undefined)).toThrow(/aggressive/);
  });
});

describe('who may read a mode', () => {
  const slots: SkirmishSlotSetup[] = [
    { kind: 'human', difficulty: null, faction: 'u2050.FactionArgent', color: 0, start: 1, mode: 'aggressive' },
    { kind: 'ai', difficulty: 'hard', faction: 'u2050.FactionKiln', color: 1, start: 2, team: 2, mode: 'defensive' },
    { kind: 'ai', difficulty: 'easy', faction: 'u2050.FactionFray', color: 2, start: 3 },
  ];

  it('the person sees their own mode, named', () => {
    expect(ownModeLabel(slots, MODES)).toBe('Aggressive');
  });

  it('the person sees no mode for a slot that has none, or in a game without modes', () => {
    expect(ownModeLabel([{ ...slots[0] as SkirmishSlotSetup, mode: undefined } as SkirmishSlotSetup], MODES)).toBeNull();
    expect(ownModeLabel(slots, [])).toBeNull();
  });

  it('a view built for the person is handed the slots with every other player\'s mode taken off', () => {
    const seen = publicSlots(slots);
    expect(seen.map((s) => s.mode)).toEqual(['aggressive', undefined, undefined]);
    expect(seen.map((s) => 'mode' in s)).toEqual([true, false, false]);
    // everything else of the slot stays: faction, colour, team and start are on the loading screen and the score screen
    expect(seen[1]).toEqual({ kind: 'ai', difficulty: 'hard', faction: 'u2050.FactionKiln', color: 1, start: 2, team: 2 });
    expect(JSON.stringify(seen)).not.toMatch(/defensive/i);
  });

  it('does not change the slots it was given (a save keeps every player\'s mode)', () => {
    publicSlots(slots);
    expect(slots[1]?.mode).toBe('defensive');
  });
});
