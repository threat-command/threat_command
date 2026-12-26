// "No rush" in the game app (the 2050 skirmish setup's choice of 1, 3, 5 or 10 minutes in which the AI players start no attack): the setup model and what it remembers, the request and the
// sim host (`SkirmishSetup.noRushTicks` becomes the world's window and the HUD's countdown), and the countdown's clock. The gate in the sim is packages/sim/tests/aiplayer/noRush.test.ts;
// a whole window played is tools/content/tests/noRush.scenario.test.ts; save and load across the window is tests/save/restore2050.test.ts.
import { beforeAll, describe, expect, it } from 'vitest';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { NO_RUSH_CHOICES, defaultSetup, noRushChoiceIndex, noRushOf, noRushTicksOf, requestOf, setNoRush, setupFromParams } from '@threat-command/client/ui/skirmishSetup';
import { NO_RUSH_OVER_TEXT, noRushLeft } from '@threat-command/client/ui/timersModel';
import { skirmishMap } from '../../../packages/sim/tests/fixtures/skirmish';
import { skirmishParts, skirmishRuleset } from '../../../packages/sim/tests/fixtures/skirmishEngine';
import { defaultForm } from '../src/editor/ui/generate';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';
import type { MapPick } from '../src/ui/theme2050/setupModel';
import { decodeSetup, encodeSetup, newSetup, slotsForGame, withCash, withMap, withNoRush, withSlot } from '../src/ui/theme2050/setupModel';
import { formFrom } from '../src/ui/theme2050/shell';
import { noRushHint } from '../src/ui/theme2050/screens/setup';

const SIDES = ['argent', 'kiln', 'fray'];
beforeAll(() => {
  configureSides([
    ['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }],
    ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }],
    ['fray', { faction: 'u2050.FactionFray', label: 'Fray', family: 'fray' }],
  ]);
});
const gen = (seed: number, players: number): MapPick => ({ source: 'generate', form: { ...defaultForm(seed, 'u2050.temperate'), players } });

describe('the No rush choice of the setup', () => {
  it('is Off, Off / 1 / 3 / 5 / 10 min, and a new setup is Off', () => {
    expect(NO_RUSH_CHOICES.map((c) => [c.minutes, c.label])).toEqual([[null, 'Off'], [1, '1 min'], [3, '3 min'], [5, '5 min'], [10, '10 min']]);
    const s = newSetup(gen(5, 2), 2);
    expect(s.model.noRush).toBeUndefined();
    expect(noRushChoiceIndex(s.model)).toBe(0);
    expect('noRush' in requestOf(s.model)).toBe(false);
  });

  it('a chosen time reaches the request and the sim\'s ticks (30 a second); Off takes it away again', () => {
    const s = withNoRush(newSetup(gen(5, 2), 2), 3);
    expect(s.model.noRush).toBe(3);
    expect(noRushChoiceIndex(s.model)).toBe(2);
    expect(requestOf(s.model).noRush).toBe(3);
    expect(noRushTicksOf(3)).toBe(5400);
    expect([1, 3, 5, 10].map(noRushTicksOf)).toEqual([1800, 5400, 9000, 18000]);
    const off = withNoRush(s, null);
    expect('noRush' in off.model).toBe(false);
    expect('noRush' in requestOf(off.model)).toBe(false);
  });

  it('only the offered times are choices; anything else is Off', () => {
    expect([0, 2, 4, 6, 15, -1, 3.5, Number.NaN, 'soon', null, undefined].map((v) => noRushOf(v))).toEqual(new Array(11).fill(null));
    expect([1, 3, 5, 10, '5', ' 10 '].map((v) => noRushOf(v))).toEqual([1, 3, 5, 10, 5, 10]);
    expect(setNoRush(defaultSetup('m', 2), 7).noRush).toBeUndefined();
  });

  it('survives the other edits: cash, a slot, another map', () => {
    const s = withNoRush(newSetup(gen(5, 4), 4), 5);
    expect(withCash(s, 30000).model.noRush).toBe(5);
    expect(withSlot(s, 1, { color: 4 }).model.noRush).toBe(5);
    expect(withMap(s, gen(6, 3), 3).model.noRush).toBe(5);
  });

  it('is remembered with the setup, and an older memory without it, or with a bad value, is Off', () => {
    const s = withNoRush(newSetup(gen(5, 2), 2), 10);
    const back = decodeSetup(encodeSetup(s), SIDES, formFrom);
    expect(back?.model.noRush).toBe(10);
    expect(decodeSetup(encodeSetup(withNoRush(s, null)), SIDES, formFrom)?.model.noRush).toBeUndefined();
    const stored = JSON.parse(encodeSetup(s)) as Record<string, unknown>;
    delete stored['noRush'];
    expect(decodeSetup(JSON.stringify(stored), SIDES, formFrom)?.model.noRush).toBeUndefined();
    for (const bad of [2, 99, 'three', -3, true]) expect(decodeSetup(JSON.stringify({ ...stored, noRush: bad }), SIDES, formFrom)?.model.noRush).toBeUndefined();
  });

  it('goes with the setup through a save (JSON) and back, with the slots the game starts with unchanged by it', () => {
    const s = withNoRush(newSetup(gen(5, 2), 2), 3);
    const loaded = JSON.parse(JSON.stringify(s)) as typeof s;
    expect(loaded.model.noRush).toBe(3);
    expect(requestOf(loaded.model).noRush).toBe(3);
    expect(slotsForGame(loaded, () => 0.5)).toEqual(slotsForGame(withNoRush(s, null), () => 0.5));
  });

  it('?norush= sets it for QA; a bad value leaves Off', () => {
    expect(setupFromParams(new URLSearchParams('norush=5'), 'm', 2).noRush).toBe(5);
    expect(setupFromParams(new URLSearchParams('norush=4'), 'm', 2).noRush).toBeUndefined();
    expect(setupFromParams(new URLSearchParams(''), 'm', 2).noRush).toBeUndefined();
  });

  it('says in the hint that only the AI players are held back', () => {
    expect(noRushHint(null)).toBe('AI players may attack at any time.');
    expect(noRushHint(1)).toBe('AI players will not attack for the first minute. You can.');
    expect(noRushHint(3)).toBe('AI players will not attack for the first 3 minutes. You can.');
  });
});

describe('the sim host', () => {
  function started(noRushTicks?: number) {
    const posted: FromSim[] = [];
    const h = new SimHost({ fixtures: { skirmish: { ruleset: skirmishRuleset, parts: skirmishParts, map: skirmishMap } }, now: () => 0 }, (m) => void posted.push(m));
    const setup: SimSetup = {
      kind: 'fixture', fixture: 'skirmish', seed: 61,
      spawns: [{ template: 'fx.Hq', owner: 1, x: 250, y: 150, yawDeg: 0 }, { template: 'fx.Hq', owner: 2, x: 950, y: 1050, yawDeg: 0 }],
      skirmish: {
        faction: 'fx.AiUsa', start: 1, opponent: { kind: 'none' }, startingCash: 10000,
        slots: [{ kind: 'human', difficulty: null, faction: 'fx.AiUsa', color: 2, start: 1 }, { kind: 'ai', difficulty: 'normal', faction: 'fx.AiChina', color: 1, start: 2 }],
        ...(noRushTicks === undefined ? {} : { noRushTicks }),
      },
    };
    h.handle({ t: 'init', setup });
    return { h, posted };
  }

  it('a setup that names no window starts a world with none, and says none to the HUD', () => {
    const { h, posted } = started();
    expect(h.currentWorld?.noRushTicks).toBeNull();
    const ready = posted.find((m) => m.t === 'ready') as Extract<FromSim, { t: 'ready' }>;
    expect(ready.skirmish && 'noRushTicks' in ready.skirmish).toBe(false);
  });

  it('a setup that names one starts the world with it and tells the HUD', () => {
    const { h, posted } = started(5400);
    expect(h.currentWorld?.noRushTicks).toBe(5400);
    const ready = posted.find((m) => m.t === 'ready') as Extract<FromSim, { t: 'ready' }>;
    expect(ready.skirmish?.noRushTicks).toBe(5400);
  });

  it('only the game that sets it hashes differently', () => {
    const hashAfter = (ticks?: number): number => {
      const { h } = started(ticks);
      const w = h.currentWorld as NonNullable<typeof h.currentWorld>;
      for (let i = 0; i < 3; i++) w.step();
      return w.hash();
    };
    expect(hashAfter()).toBe(hashAfter());
    expect(hashAfter(5400)).not.toBe(hashAfter());
    expect(hashAfter(5400)).toBe(hashAfter(5400));
  });
});

describe('the countdown', () => {
  it('reads the time left as m:ss while the window lasts, rounding up, and nothing at or after its end', () => {
    expect(noRushLeft(0, 5400)).toEqual({ text: '3:00', remaining: 5400 });
    expect(noRushLeft(30, 5400)?.text).toBe('2:59');
    expect(noRushLeft(18000 - 252 * 30, 18000)?.text).toBe('4:12'); // a 10-minute window with 4:12 left
    expect(noRushLeft(5370, 5400)?.text).toBe('0:01');
    expect(noRushLeft(5399, 5400)?.text).toBe('0:01');
    expect(noRushLeft(5400, 5400)).toBeNull();
    expect(noRushLeft(9000, 5400)).toBeNull();
    expect(noRushLeft(10, null)).toBeNull();
    expect(noRushLeft(10, undefined)).toBeNull();
  });

  it('says it is over in these words', () => {
    expect(NO_RUSH_OVER_TEXT).toBe('No-rush time is over');
  });
});
