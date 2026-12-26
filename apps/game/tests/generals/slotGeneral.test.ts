// Generals slice G1 (docs/plans/2050-generals-build.md section 5): the general in the setup model, in the slots the game starts with, in the remembered setup, in who may read it, in the
// grant the sim host makes, and on a direct-start link. The real manifest's generals are used, so a change to `setup.generals` shows here.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { contentSetOf, generalUpgradeTable } from '@threat-command/client/content/contentSet';
import type { GeneralEntry, ModeEntry } from '@threat-command/client/content/contentSet';
import { defaultForm } from '../../src/editor/ui/generate';
import type { MapPick, Setup2050 } from '../../src/ui/theme2050/setupModel';
import { GENERAL_RANDOM, GENERAL_STANDARD, decodeSetup, encodeSetup, fillOpen, generalChoices, generalOf, newSetup, slotsForGame, withGeneral, withMap, withMode, withSlot } from '../../src/ui/theme2050/setupModel';
import { generalFromParam, generalUpgradesFor, publicSlots } from '../../src/ui/theme2050/modeView';
import { directSetup } from '../../src/ui/theme2050/directStart';
import { modeGrant } from '../../src/sim/simHost';
import { formFrom } from '../../src/ui/theme2050/shell';
import { GENERAL_UNKNOWN, loadGeneralLine } from '../../src/ui/theme2050/generalView';
import type { SkirmishSlotSetup } from '../../src/sim/protocol';

const manifest = contentSetOf(JSON.parse(readFileSync(new URL('../../../../content/games/2050.json', import.meta.url), 'utf8')));
const GENERALS: readonly GeneralEntry[] = manifest.generals;
const MODES: readonly ModeEntry[] = manifest.modes;
const KEYS = ['skyward', 'hardlight', 'netrunner'];
const SIDES = ['argent', 'null-directive'];
const KILN_KEYS = ['ironclad', 'host', 'firestorm'];
const NULL_KEYS = ['swarm', 'colossus', 'grid'];

beforeAll(() => {
  configureSides([
    ['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }],
    ['fray', { faction: 'u2050.FactionFray', label: 'Fray', family: 'fray' }],
    ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }],
    ['null-directive', { faction: 'u2050.FactionNullDirective', label: 'Null Directive', family: 'null-directive' }],
  ]);
});
const gen = (seed: number, players: number): MapPick => ({ source: 'generate', form: { ...defaultForm(seed, 'u2050.temperate'), players } });
/** You (Argent), an AI Null Directive, an AI Argent (the Null Directive still takes a mode; Argent, Kiln and Fray take a general). */
const threeWay = (): Setup2050 => withSlot(fillOpen(newSetup(gen(5, 3), 3), SIDES), 1, { side: 'null-directive' });
const q = (s: string) => new URLSearchParams(s);

describe('the manifest\'s generals', () => {
  it('are Argent\'s three, Kiln\'s three (K12), Fray\'s three, then the Null Directive\'s three, in order, each with its own upgrade', () => {
    expect(GENERALS.map((g) => [g.key, g.faction, g.upgrade])).toEqual([
      ['skyward', 'u2050.FactionArgent', 'u2050.Upgrade_GeneralSkyward'],
      ['hardlight', 'u2050.FactionArgent', 'u2050.Upgrade_GeneralHardlight'],
      ['netrunner', 'u2050.FactionArgent', 'u2050.Upgrade_GeneralNetrunner'],
      ['ironclad', 'u2050.FactionKiln', 'u2050.Upgrade_GeneralIronclad'],
      ['host', 'u2050.FactionKiln', 'u2050.Upgrade_GeneralHost'],
      ['firestorm', 'u2050.FactionKiln', 'u2050.Upgrade_GeneralFirestorm'],
      // F11: Fray's three, after Argent's (generals.json order)
      ['wreckers', 'u2050.FactionFray', 'u2050.Upgrade_GeneralWreckers'],
      ['ghost-cell', 'u2050.FactionFray', 'u2050.Upgrade_GeneralGhostCell'],
      ['sky-rats', 'u2050.FactionFray', 'u2050.Upgrade_GeneralSkyRats'],
      ['swarm', 'u2050.FactionNullDirective', 'u2050.Upgrade_GeneralSwarm'],
      ['colossus', 'u2050.FactionNullDirective', 'u2050.Upgrade_GeneralColossus'],
      ['grid', 'u2050.FactionNullDirective', 'u2050.Upgrade_GeneralGrid'],
    ]);
    expect(generalUpgradeTable(GENERALS)).toEqual({
      skyward: 'u2050.Upgrade_GeneralSkyward', hardlight: 'u2050.Upgrade_GeneralHardlight', netrunner: 'u2050.Upgrade_GeneralNetrunner',
      ironclad: 'u2050.Upgrade_GeneralIronclad', host: 'u2050.Upgrade_GeneralHost', firestorm: 'u2050.Upgrade_GeneralFirestorm',
      wreckers: 'u2050.Upgrade_GeneralWreckers', 'ghost-cell': 'u2050.Upgrade_GeneralGhostCell', 'sky-rats': 'u2050.Upgrade_GeneralSkyRats',
      swarm: 'u2050.Upgrade_GeneralSwarm', colossus: 'u2050.Upgrade_GeneralColossus', grid: 'u2050.Upgrade_GeneralGrid',
    });
  });
});

describe('a Null Directive slot (N8)', () => {
  const nullSlots = (): Setup2050 => withSlot(withSlot(threeWay(), 1, { side: 'null-directive' }), 0, { side: 'null-directive' });

  it('takes a general and no mode: Standard and the three generals, with Random for an AI slot, and a stored Null mode reads back as Standard', () => {
    const s = nullSlots();
    expect(generalChoices(s, 0, GENERALS).map((c) => c.key)).toEqual([GENERAL_STANDARD, ...NULL_KEYS]);
    expect(generalChoices(s, 1, GENERALS).map((c) => c.key)).toEqual([GENERAL_STANDARD, ...NULL_KEYS, GENERAL_RANDOM]);
    expect(generalOf(s, 0, GENERALS)).toBe(GENERAL_STANDARD);
    expect(generalOf(s, 1, GENERALS)).toBe(GENERAL_RANDOM);
    expect(generalOf(withGeneral(s, 0, 'grid', GENERALS), 0, GENERALS)).toBe('grid');
    expect(withGeneral(s, 0, 'skyward', GENERALS)).toBe(s); // an Argent general is not on a Null slot
    expect(generalOf(withMode(s, 0, 'aggressive', MODES), 0, GENERALS)).toBe(GENERAL_STANDARD); // a stored mode of a faction with generals is ignored
  });
});

describe('the general of a slot', () => {
  it('is Standard for the person and Random for an AI until a pick is made, on an Argent slot and on a Null Directive one (N8: no slot is left without generals)', () => {
    const s = threeWay();
    expect([0, 1, 2].map((i) => generalOf(s, i, GENERALS))).toEqual([GENERAL_STANDARD, GENERAL_RANDOM, GENERAL_RANDOM]);
    // a stored key the faction lacks, or an empty one, reads the same way
    expect(generalOf({ ...s, generals: ['sneaky', '', 'sneaky'] }, 2, GENERALS)).toBe(GENERAL_RANDOM);
    expect(generalOf({ ...s, generals: ['sneaky', '', ''] }, 0, GENERALS)).toBe(GENERAL_STANDARD);
  });

  it('keeps Standard picked outright for an AI slot', () => {
    expect(generalOf(withGeneral(threeWay(), 2, GENERAL_STANDARD, GENERALS), 2, GENERALS)).toBe(GENERAL_STANDARD);
  });

  it('a fresh AI slot turned to Argent opens on Random; the person\'s slot turned to Argent opens on Standard', () => {
    const kiln = withSlot(withSlot(threeWay(), 0, { side: 'kiln' }), 2, { side: 'kiln' });
    expect([0, 2].map((i) => generalOf(kiln, i, GENERALS))).toEqual([GENERAL_STANDARD, GENERAL_RANDOM]); // Kiln has generals now: the same defaults
    const back = withSlot(withSlot(kiln, 0, { side: 'argent' }), 2, { side: 'argent' });
    expect(generalOf(back, 0, GENERALS)).toBe(GENERAL_STANDARD);
    expect(generalOf(back, 2, GENERALS)).toBe(GENERAL_RANDOM);
  });

  it('keeps the pick made for that slot only', () => {
    const s = withGeneral(threeWay(), 2, 'netrunner', GENERALS);
    expect([0, 1, 2].map((i) => generalOf(s, i, GENERALS))).toEqual([GENERAL_STANDARD, GENERAL_RANDOM, 'netrunner']);
  });

  it('offers Standard and the three generals to the person, plus Random to an AI slot; Kiln and the Null Directive offer their own three', () => {
    const s = threeWay();
    expect(generalChoices(s, 0, GENERALS).map((c) => c.key)).toEqual([GENERAL_STANDARD, ...KEYS]);
    expect(generalChoices(s, 2, GENERALS).map((c) => c.key)).toEqual([GENERAL_STANDARD, ...KEYS, GENERAL_RANDOM]);
    expect(generalChoices(s, 1, GENERALS).map((c) => c.key)).toEqual([GENERAL_STANDARD, ...NULL_KEYS, GENERAL_RANDOM]);
    const k = withSlot(withSlot(s, 0, { side: 'kiln' }), 2, { side: 'kiln' });
    expect(generalChoices(k, 0, GENERALS).map((c) => c.key)).toEqual([GENERAL_STANDARD, ...KILN_KEYS]);
    expect(generalChoices(k, 2, GENERALS).map((c) => c.key)).toEqual([GENERAL_STANDARD, ...KILN_KEYS, GENERAL_RANDOM]);
  });

  it('cannot be set to Random on the person\'s slot, to a key the faction lacks, or on a faction without generals', () => {
    const s = threeWay();
    expect(withGeneral(s, 0, GENERAL_RANDOM, GENERALS)).toBe(s);
    expect(withGeneral(s, 0, 'sneaky', GENERALS)).toBe(s);
    expect(withGeneral(s, 1, 'skyward', GENERALS)).toBe(s);
    expect(generalOf(withGeneral(s, 2, GENERAL_RANDOM, GENERALS), 2, GENERALS)).toBe(GENERAL_RANDOM);
  });

  it('an AI slot that was Random is Standard if it becomes the person\'s slot', () => {
    const s = withGeneral(threeWay(), 2, GENERAL_RANDOM, GENERALS);
    const you = withSlot(withSlot(s, 0, { mode: 'normal' }), 2, { mode: 'human' });
    expect(generalOf(you, 2, GENERALS)).toBe(GENERAL_STANDARD);
  });

  it('stays with its slot when the map changes: kept for the slots that stay, empty for a new one', () => {
    const s = withGeneral(withGeneral(threeWay(), 0, 'skyward', GENERALS), 2, GENERAL_RANDOM, GENERALS);
    expect(withMap(s, gen(6, 2), 2).generals).toEqual(['skyward', '']);
    expect(withMap(s, gen(7, 4), 4).generals).toEqual(['skyward', '', GENERAL_RANDOM, '']);
  });
});

describe('the slots a game starts with', () => {
  it('give an Argent slot its general and no mode, a Standard slot "standard" and no mode, a Kiln slot its general and no mode (K12: in the lobby a Kiln slot shows General, not Mode), and a Null Directive slot its general and no mode (N8)', () => {
    const s = withGeneral(withMode(withGeneral(threeWay(), 0, 'skyward', GENERALS), 1, 'aggressive', MODES), 2, GENERAL_STANDARD, GENERALS);
    const slots = slotsForGame(s, () => 0, MODES, GENERALS);
    expect(slots.map((x) => [x.faction, x.general, x.mode])).toEqual([
      ['u2050.FactionArgent', 'skyward', undefined],
      ['u2050.FactionNullDirective', 'swarm', undefined], // an AI with nothing picked draws (the random function gives 0 here), and a stored mode is not carried
      ['u2050.FactionArgent', 'standard', undefined],
    ]);
    // a Kiln slot: its general, no mode (a mode stored on it is not carried); the person on Kiln starts Standard
    const kilnSlots = slotsForGame(withMode(withGeneral(withSlot(withSlot(threeWay(), 0, { side: 'kiln' }), 2, { side: 'kiln' }), 2, 'host', GENERALS), 0, 'aggressive', MODES), () => 0, MODES, GENERALS);
    expect([0, 2].map((i) => [kilnSlots[i]!.faction, kilnSlots[i]!.general])).toEqual([['u2050.FactionKiln', 'standard'], ['u2050.FactionKiln', 'host']]);
    for (const i of [0, 2]) expect(kilnSlots[i], `slot ${i} carries no mode`).not.toHaveProperty('mode');
    // a mode stored on an Argent slot is not carried (a slot has a general or a mode, never both)
    const argentMode = withMode(threeWay(), 0, 'aggressive', MODES);
    expect(slotsForGame(argentMode, () => 0, MODES, GENERALS)[0]).not.toHaveProperty('mode');
  });

  it('draw a Random AI general from the faction\'s generals once, with the random function given, never Standard, and record it hidden', () => {
    const s = withGeneral(threeWay(), 2, GENERAL_RANDOM, GENERALS);
    for (const [r, want] of [[0, 'skyward'], [0.4, 'hardlight'], [0.99, 'netrunner']] as const) {
      const ai = slotsForGame(s, () => r, MODES, GENERALS)[2]!;
      expect(ai.general).toBe(want);
      expect(ai.generalHidden).toBe(true);
    }
    for (const r of [0, 0.2, 0.34, 0.5, 0.67, 0.99999]) expect(KEYS).toContain(slotsForGame(s, () => r, MODES, GENERALS)[2]?.general);
    // a pick made outright is not hidden
    const set = withGeneral(threeWay(), 2, 'hardlight', GENERALS);
    expect(slotsForGame(set, () => 0, MODES, GENERALS)[2]).toMatchObject({ general: 'hardlight' });
    expect(slotsForGame(set, () => 0, MODES, GENERALS)[2]).not.toHaveProperty('generalHidden');
  });

  it('give an Argent AI with nothing picked a general drawn at random, hidden, and the person Standard', () => {
    const s = threeWay();
    expect(slotsForGame(s, () => 0.4, MODES, GENERALS)[2]).toMatchObject({ kind: 'ai', general: 'hardlight', generalHidden: true });
    expect(slotsForGame(s, () => 0.4, MODES, GENERALS)[0]).toMatchObject({ kind: 'human', general: GENERAL_STANDARD });
    expect(slotsForGame(s, () => 0.4, MODES, GENERALS)[0]).not.toHaveProperty('generalHidden');
  });

  describe('a slot on a Random faction', () => {
    /** Values handed out in order, so the faction draw and the general draw can be told apart. */
    const seq = (...v: number[]) => { let k = 0; return () => v[k++] ?? 0; };
    /** You (Argent), an AI Null Directive with Grid picked (so it draws nothing), an AI on a Random faction: the faction draw is the first number, the slot's general or mode the second. */
    const anyAi = (): Setup2050 => withSlot(withGeneral(threeWay(), 1, 'grid', GENERALS), 2, { side: 'random' });

    it('as an AI that lands on Argent plays a general drawn with the next number after its faction\'s, never Standard, hidden', () => {
      for (const [g, want] of [[0, 'skyward'], [0.5, 'hardlight'], [0.99, 'netrunner']] as const) {
        const ai = slotsForGame(anyAi(), seq(0, g), MODES, GENERALS)[2];
        expect(ai).toMatchObject({ kind: 'ai', faction: 'u2050.FactionArgent', general: want, generalHidden: true });
        expect(ai).not.toHaveProperty('mode');
      }
      // the same numbers give the same slots
      expect(slotsForGame(anyAi(), seq(0, 0.5), MODES, GENERALS)).toEqual(slotsForGame(anyAi(), seq(0, 0.5), MODES, GENERALS));
    });

    it('as an AI is Random even with Standard or a general stored from when it was Argent', () => {
      for (const kept of [GENERAL_STANDARD, 'skyward']) {
        const s = withSlot(withGeneral(withGeneral(threeWay(), 1, 'grid', GENERALS), 2, kept, GENERALS), 2, { side: 'random' });
        expect(s.generals?.[2]).toBe(kept);
        expect(slotsForGame(s, seq(0, 0.99), MODES, GENERALS)[2]).toMatchObject({ general: 'netrunner', generalHidden: true });
      }
    });

    it('is "General unknown" to the other players, and the AI owns its general\'s upgrade', () => {
      const slots = slotsForGame(anyAi(), seq(0, 0.5), MODES, GENERALS);
      const seen = publicSlots(slots)[2] as SkirmishSlotSetup;
      expect(seen).not.toHaveProperty('general');
      expect(loadGeneralLine(seen, GENERALS)).toBe(GENERAL_UNKNOWN);
      expect(modeGrant(slots[2] as SkirmishSlotSetup, undefined, generalUpgradeTable(GENERALS))).toEqual({ upgrades: ['u2050.Upgrade_GeneralHardlight'] });
    });

    it('as an AI that lands on the Null Directive draws one of its generals, hidden, and no mode (N8)', () => {
      for (const [g, want] of [[0, 'swarm'], [0.5, 'colossus'], [0.99, 'grid']] as const) {
        const ai = slotsForGame(anyAi(), seq(0.99, g), MODES, GENERALS)[2];
        expect(ai).toMatchObject({ faction: 'u2050.FactionNullDirective', general: want, generalHidden: true });
        expect(ai).not.toHaveProperty('mode');
      }
    });

    it('as an AI that lands on Fray draws one of Fray\'s generals, hidden, and no mode (F11)', () => {
      for (const [g, want] of [[0, 'wreckers'], [0.5, 'ghost-cell'], [0.99, 'sky-rats']] as const) {
        const ai = slotsForGame(anyAi(), seq(0.3, g), MODES, GENERALS)[2];
        expect(ai).toMatchObject({ kind: 'ai', faction: 'u2050.FactionFray', general: want, generalHidden: true });
        expect(ai).not.toHaveProperty('mode');
      }
    });

    it('as an AI that lands on Kiln draws one of Kiln\'s generals, hidden, and no mode (K12)', () => {
      for (const [g, want] of [[0, 'ironclad'], [0.5, 'host'], [0.99, 'firestorm']] as const) {
        const ai = slotsForGame(anyAi(), seq(0.5, g), MODES, GENERALS)[2];
        expect(ai).toMatchObject({ kind: 'ai', faction: 'u2050.FactionKiln', general: want, generalHidden: true });
        expect(ai).not.toHaveProperty('mode');
      }
    });

    it('as the person that lands on Argent plays Standard, not hidden', () => {
      const s = withSlot(withSlot(withSlot(threeWay(), 0, { mode: 'normal' }), 2, { mode: 'human' }), 2, { side: 'random' });
      const you = slotsForGame(s, seq(0, 0.99), MODES, GENERALS)[0];
      expect(you).toMatchObject({ kind: 'human', faction: 'u2050.FactionArgent', general: GENERAL_STANDARD });
      expect(you).not.toHaveProperty('generalHidden');
    });
  });

  it('never makes the person Random, even from a stored Random', () => {
    const s: Setup2050 = { ...threeWay(), generals: [GENERAL_RANDOM, '', ''] };
    expect(slotsForGame(s, () => 0, MODES, GENERALS)[0]).toMatchObject({ kind: 'human', general: 'standard' });
  });

  it('carry no general in a game without generals (Zero Hour: nothing is granted), and the modes are as they were', () => {
    const s = withMode(withGeneral(threeWay(), 0, 'skyward', GENERALS), 0, 'aggressive', MODES);
    const slots = slotsForGame(s, () => 0, MODES);
    for (const sl of slots) expect('general' in sl).toBe(false);
    expect(slots[0]?.mode).toBe('aggressive');
  });
});

describe('the remembered setup', () => {
  it('keeps the generals', () => {
    const s = withGeneral(withGeneral(threeWay(), 0, 'skyward', GENERALS), 2, GENERAL_RANDOM, GENERALS);
    const back = decodeSetup(encodeSetup(s), SIDES, formFrom, GENERALS);
    expect(back?.generals).toEqual(['skyward', '', GENERAL_RANDOM]);
    expect(generalOf(back as Setup2050, 2, GENERALS)).toBe(GENERAL_RANDOM);
  });

  it('opens an Argent slot and a Null Directive slot that stored a mode on Standard or Random, with no mode', () => {
    // a setup stored before generals: an Argent "Aggressive" and a Null Directive "Aggressive"
    const old = withMode(withMode(threeWay(), 0, 'aggressive', MODES), 1, 'aggressive', MODES);
    const text = JSON.stringify({ ...JSON.parse(encodeSetup(old)) as object, generals: undefined });
    const back = decodeSetup(text, SIDES, formFrom, GENERALS) as Setup2050;
    expect(back.modes).toEqual(['', '', '']); // N8: the Null Directive's stored mode is dropped like Argent's
    expect(generalOf(back, 0, GENERALS)).toBe(GENERAL_STANDARD);
    const slots = slotsForGame(back, () => 0, MODES, GENERALS);
    expect(slots[0]).toMatchObject({ general: 'standard' });
    expect(slots[0]).not.toHaveProperty('mode');
    expect(slots[1]).not.toHaveProperty('mode');
  });

  it('drops a stored general the faction does not have, and a stored Random on the person\'s slot', () => {
    const s: Setup2050 = { ...threeWay(), generals: ['sneaky', '', GENERAL_RANDOM] };
    const back = decodeSetup(encodeSetup(s), SIDES, formFrom, GENERALS) as Setup2050;
    expect(back.generals).toEqual(['', '', GENERAL_RANDOM]);
    const human: Setup2050 = { ...threeWay(), generals: [GENERAL_RANDOM, '', ''] };
    expect((decodeSetup(encodeSetup(human), SIDES, formFrom, GENERALS) as Setup2050).generals?.[0]).toBe('');
  });
});

describe('who may read a general', () => {
  const slots = (): ReturnType<typeof slotsForGame> => slotsForGame(withGeneral(withGeneral(threeWay(), 0, 'skyward', GENERALS), 2, GENERAL_RANDOM, GENERALS), () => 0, MODES, GENERALS);

  it('keeps every general except a hidden one; the hidden slot keeps the flag so the view can say "General unknown"', () => {
    const view = publicSlots(slots());
    expect(view[0]?.general).toBe('skyward');
    expect(view[2]).not.toHaveProperty('general');
    expect(view[2]?.generalHidden).toBe(true);
  });

  it('shows the AI\'s general when it was picked outright, and still hides Fray\'s mode', () => {
    const picked = slotsForGame(withMode(withGeneral(threeWay(), 2, 'netrunner', GENERALS), 1, 'aggressive', MODES), () => 0, MODES, GENERALS);
    const view = publicSlots(picked);
    expect(view[2]?.general).toBe('netrunner');
    expect(view[1]).not.toHaveProperty('mode');
  });

  it('leaves the viewer\'s own slot whole', () => {
    const own = slots();
    expect(publicSlots(own, 3)[2]).toEqual(own[2]);
  });
});

describe('the grant', () => {
  const table = generalUpgradeTable(GENERALS);
  it('is the general\'s upgrade, nothing for Standard, and the mode\'s for a slot with a mode', () => {
    expect(modeGrant({ general: 'skyward' }, undefined, table)).toEqual({ upgrades: ['u2050.Upgrade_GeneralSkyward'] });
    expect(modeGrant({ general: 'standard' }, undefined, table)).toEqual({});
    expect(modeGrant({ mode: 'aggressive' }, { aggressive: 'u2050.Upgrade_ModeAggressive' }, table)).toEqual({ upgrades: ['u2050.Upgrade_ModeAggressive'] });
    expect(modeGrant({}, undefined, table)).toEqual({});
  });

  it('refuses a general the table lacks, and a slot with a general and a mode', () => {
    expect(() => modeGrant({ general: 'sneaky' }, undefined, table)).toThrow(/sneaky/);
    expect(() => modeGrant({ general: 'skyward' }, undefined, undefined)).toThrow(/skyward/);
    expect(() => modeGrant({ general: 'skyward', mode: 'aggressive' }, { aggressive: 'u' }, table)).toThrow(/never both/);
  });

  it('is in the setup only when a slot has a general (a Fray-only or Zero Hour setup is what it was)', () => {
    const argent = slotsForGame(threeWay(), () => 0, MODES, GENERALS);
    expect(generalUpgradesFor(argent, GENERALS)).toEqual(table);
    expect(generalUpgradesFor(slotsForGame(threeWay(), () => 0, MODES), GENERALS)).toBeUndefined();
  });
});

describe('a direct-start link', () => {
  it('names the person\'s general with &general=', async () => {
    const s = await directSetup(q('mapseed=7&general=skyward'), async () => 2, GENERALS);
    expect(s.generals).toEqual(['skyward', '']);
    expect(generalOf(s, 0, GENERALS)).toBe('skyward');
    const slots = slotsForGame(s, () => 0, MODES, GENERALS);
    expect(slots[0]).toMatchObject({ kind: 'human', faction: 'u2050.FactionArgent', general: 'skyward' });
  });

  it('works on a core map too, accepts standard, and changes nothing when the link names none', async () => {
    expect((await directSetup(q('mapcore=s1-first-light&general=hardlight'), async () => 4, GENERALS)).generals).toEqual(['hardlight', '', '', '']);
    expect((await directSetup(q('mapseed=7&general=standard'), async () => 2, GENERALS)).generals).toEqual(['standard', '']);
    expect((await directSetup(q('mapseed=7'), async () => 2, GENERALS)).generals).toBeUndefined();
  });

  it('refuses a general the person\'s faction does not have, and Random', async () => {
    await expect(directSetup(q('mapseed=7&general=sneaky'), async () => 2, GENERALS)).rejects.toThrow(/not a general/);
    await expect(directSetup(q('mapseed=7&general=random'), async () => 2, GENERALS)).rejects.toThrow(/not a general/);
    await expect(directSetup(q('mapseed=7&general=skyward'), async () => 2, [])).rejects.toThrow(/no generals/);
    expect(generalFromParam(null, 'u2050.FactionNullDirective', GENERALS)).toBeNull();
    expect(() => generalFromParam('skyward', 'u2050.FactionNullDirective', GENERALS)).toThrow(/not a general/);
    expect(generalFromParam('swarm', 'u2050.FactionNullDirective', GENERALS)).toBe('swarm');
    expect(generalFromParam('wreckers', 'u2050.FactionFray', GENERALS)).toBe('wreckers');
    expect(() => generalFromParam('skyward', 'u2050.FactionFray', GENERALS)).toThrow(/not a general/);
    expect(generalFromParam('ironclad', 'u2050.FactionKiln', GENERALS)).toBe('ironclad');
    expect(() => generalFromParam('skyward', 'u2050.FactionKiln', GENERALS)).toThrow(/not a general/);
  });
});
