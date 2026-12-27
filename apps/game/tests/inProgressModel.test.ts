// "Start in progress", the parts that need no sim: the stage choices and their bounds, the controller's difficulty, the retry rules for an opening that loses the person's side, the
// setup screen's memory of the choice, the load screen's bar for the opening, and the test-save list the load screen shows (the committed files, read the way the page reads them).
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MIN_OPENING_TICKS, SEED_TRIES, STAGES, UNARMED_TRIES, clockOf, freshPlan, needsArmy, nextOpening, openingMessage, openingNote, preludeDifficulty, preludeOf, stageOf, ticksOfMinutes } from '../src/sim/inProgress';
import type { Opening } from '../src/sim/inProgress';
import { LOAD_START, advance, onMessage } from '../src/ui/theme2050/loadModel';
import { decodeSetup, describeSetup, encodeSetup, newSetup, withMap, withQuiet, withStage } from '../src/ui/theme2050/setupModel';
import { defaultForm } from '../src/editor/ui/generate';
import { isTestSave, readTestSave, testSaveEntries } from '../src/save/testSaves';

const here = fileURLToPath(new URL('.', import.meta.url));
const first: Opening = { ticks: 12 * 1800, difficulty: 'hard', seed: 500 };

describe('the stage choices', () => {
  it('are Early 5, Mid 12 and Late 20 minutes, and a custom stage is whole minutes from 2 to 45', () => {
    expect(STAGES.map((s) => [s.id, s.minutes])).toEqual([['early', 5], ['mid', 12], ['late', 20]]);
    expect([stageOf(12), stageOf(12.4), stageOf(2), stageOf(45)]).toEqual([12, 12, 2, 45]);
    expect([stageOf(1), stageOf(46), stageOf(null), stageOf('12'), stageOf(NaN)]).toEqual([null, null, null, null, null]);
    expect(ticksOfMinutes(12)).toBe(21600);
    expect([clockOf(21600), clockOf(9000), clockOf(31365)]).toEqual(['12:00', '5:00', '17:25']);
  });

  it('give the person\'s controller the strongest AI difficulty of the match, Normal when there is no AI', () => {
    expect(preludeDifficulty([{ kind: 'human', difficulty: null }, { kind: 'ai', difficulty: 'easy' }, { kind: 'ai', difficulty: 'hard' }, { kind: 'ai', difficulty: 'normal' }])).toBe('hard');
    expect(preludeDifficulty([{ kind: 'human', difficulty: null }, { kind: 'ai', difficulty: 'easy' }])).toBe('easy');
    expect(preludeDifficulty([{ kind: 'human', difficulty: null }])).toBe('normal');
  });

  it('a quiet opening is carried into the sim\'s prelude and a plain one is not', () => {
    expect(preludeOf(first)).toEqual({ ticks: 21600, difficulty: 'hard' });
    expect(preludeOf({ ...first, quiet: true })).toEqual({ ticks: 21600, difficulty: 'hard', quiet: true });
  });

  it('a new game\'s plan has nothing to feed or verify', () => {
    expect(freshPlan(100)).toEqual({ tick: 100, log: [], pending: [], checkpoints: [], hash: '', controllersHash: '', contentHash: '', fresh: true });
  });
});

describe('an opening that loses the person\'s side', () => {
  it('is played again from the next seeds, then at 70 % of the furthest it got on that seed, then given up', () => {
    expect(nextOpening(first, [])).toEqual({ opening: first, earlier: false });
    const w = (seed: number, at: number) => ({ seed, ticks: first.ticks, at });
    expect(nextOpening(first, [w(500, 16302)])).toEqual({ opening: { ...first, seed: 501 }, earlier: false });
    expect(nextOpening(first, [w(500, 16302), w(501, 12000)])?.opening.seed).toBe(502);
    expect(SEED_TRIES).toBe(3);
    // after three: the furthest was seed 501 at 14,000 ticks; 70 % is 9,800, rounded down to 900 ticks: 9,000 (5:00), on seed 501
    const short = nextOpening(first, [w(500, 12000), w(501, 14000), w(502, 13000)]);
    expect(short).toEqual({ opening: { ...first, seed: 501, ticks: 9000 }, earlier: true });
    // a fourth loss, or an opening that would be under 3 minutes, is the end
    expect(nextOpening(first, [w(500, 12000), w(501, 14000), w(502, 13000), w(501, 8000)])).toBeNull();
    expect(nextOpening(first, [w(500, 5000), w(501, 6000), w(502, 4000)])).toBeNull();
    expect(MIN_OPENING_TICKS).toBe(5400);
  });

  it('says what happened to the person: nothing when the first try worked, the times when it did not', () => {
    expect(openingNote(first, first, [])).toBe('');
    expect(openingNote(first, { ...first, seed: 501 }, [{ seed: 500, ticks: first.ticks, at: 16302 }])).toBe('Your side was defeated at 9:03 in the simulated opening; the game was simulated again from another seed.');
    expect(openingNote(first, { ...first, ticks: 9000 }, [{ seed: 500, ticks: first.ticks, at: 12000 }, { seed: 501, ticks: first.ticks, at: 14000 }]))
      .toBe('Your side was defeated at 6:40, 7:46 in the simulated opening, so the game starts at 5:00 instead of 12:00.');
  });
});

describe('the load screen\'s bar for the opening', () => {
  it('reads the opening\'s progress as the whole bar with its own words, never backwards within the opening, and starting again from the left for a new attempt', () => {
    const at = advance(LOAD_START, 'art', 1);
    const a = onMessage(at, openingMessage(0, 21600));
    expect(a.text).toBe('Playing the opening: 0:00 of 12:00');
    expect(a.fraction).toBe(0);
    const half = onMessage(a, openingMessage(10800, 21600));
    expect(half.text).toBe('Playing the opening: 6:00 of 12:00');
    expect(half.fraction).toBeCloseTo(0.49, 2);
    expect(onMessage(half, openingMessage(3600, 21600)).fraction).toBe(half.fraction);
    // the art finishing meanwhile does not take the words back
    expect(onMessage(half, 'Preparing art 3/25').text).toBe('Playing the opening: 6:00 of 12:00');
    // a second attempt reports 0 again: the bar returns to the left
    expect(onMessage(half, openingMessage(0, 18000)).fraction).toBe(0);
    expect(advance(half, 'done').fraction).toBe(1);
  });
});

describe('the setup screen\'s choice', () => {
  const base = () => newSetup({ source: 'generate', form: defaultForm(7, 'u2050.temperate') }, 2);

  it('is a new game unless a stage is set; a stage outside the bounds is no stage', () => {
    expect(base().stage).toBeUndefined();
    expect(withStage(base(), 12).stage).toBe(12);
    expect(withStage(withStage(base(), 12), null).stage).toBeUndefined();
    expect(withStage(base(), 1).stage).toBeUndefined();
    expect(withStage(base(), 99).stage).toBeUndefined();
  });

  it('is remembered with the rest of the setup, and survives a change of map', () => {
    const s = withQuiet(withStage(base(), 20), true);
    const back = decodeSetup(encodeSetup(s), [...new Set(s.model.slots.map((x) => x.side))], (f) => f as never);
    expect(back?.stage).toBe(20);
    expect(back?.quiet).toBe(true);
    const moved = withMap(s, { source: 'core', slug: 's1-first-light' }, 2);
    expect(moved.stage).toBe(20);
    expect(moved.quiet).toBe(true);
    expect(decodeSetup(encodeSetup(base()), [...new Set(base().model.slots.map((x) => x.side))], (f) => f as never)?.stage).toBeUndefined();
    expect(withQuiet(s, false).quiet).toBeUndefined();
  });

  it('the main menu\'s last-setup line says where it starts', () => {
    const line = (s: ReturnType<typeof base>) => describeSetup(s, (k) => k, () => 'Generated map, seed 7');
    expect(line(withStage(base(), 12))).toMatch(/ · from 12:00$/);
    expect(line(base())).not.toMatch(/from/);
  });
});

describe('the test saves the load screen lists', () => {
  const dir = `${here}../../../content/test-saves/`;
  // the page fetches the bundler's URL of each file; here a URL is the file's name in the committed folder
  const fetcher = (url: string) => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(readFileSync(`${dir}${basename(url.split('?')[0] as string)}`, 'utf8')) });

  it('are the thirteen committed files, listed under test: ids with their own title, map, game time and players, and read like any save', async () => {
    const entries = await testSaveEntries(fetcher);
    expect(entries).toHaveLength(13);
    expect(entries.every((e) => isTestSave(e.id) && e.game === '2050' && e.tick >= 9000)).toBe(true);
    expect(new Set(entries.map((e) => e.id)).size).toBe(13);
    // each row asks for a picture: the load screen draws the save's map (ui/theme2050/testSaveThumb.ts)
    expect(entries.every((e) => e.thumb === true)).toBe(true);
    const argent = entries.find((e) => e.id === 'test:argent-1v1-hard-mid');
    expect(argent?.title).toMatch(/^Argent vs Null Directive, 1v1 Hard, Mid 8:00/);
    expect(argent?.tick).toBe(14400);
    const save = await readTestSave('test:argent-1v1-hard-mid', fetcher);
    expect(save.meta.title).toBe(argent?.title);
    expect(save.sim.tick).toBe(14400);
  });

  it('an id that is not a test save is none, and a missing file says so', async () => {
    expect(isTestSave('s-20261026-abcd')).toBe(false);
    await expect(readTestSave('test:nope', fetcher)).rejects.toThrow(/no test save "nope"/);
  });
});

describe('an opening that hands over no army', () => {
  const unarmed = (seed: number) => ({ seed, ticks: first.ticks, at: first.ticks, unarmed: true });
  const defeat = (seed: number) => ({ seed, ticks: first.ticks, at: 9 * 1800 });

  it('takes the next seed at the same stage, and does not count towards shortening it', () => {
    expect(nextOpening(first, [unarmed(500)])).toEqual({ opening: { ...first, seed: 501 }, earlier: false });
    // two unarmed and two defeats: still a full-stage try, on a seed not yet played
    expect(nextOpening(first, [unarmed(500), defeat(501), unarmed(502), defeat(503)])).toEqual({ opening: { ...first, seed: 504 }, earlier: false });
    expect(nextOpening(first, [unarmed(500), defeat(501), defeat(502), defeat(503)])?.earlier).toBe(true);
  });

  it('is asked for an army a bounded number of times, and never at the shortened stage', () => {
    expect(needsArmy([])).toBe(true);
    expect(needsArmy(Array.from({ length: UNARMED_TRIES - 1 }, (_, i) => unarmed(500 + i)))).toBe(true);
    expect(needsArmy(Array.from({ length: UNARMED_TRIES }, (_, i) => unarmed(500 + i)))).toBe(false);
    expect(needsArmy(Array.from({ length: SEED_TRIES }, (_, i) => defeat(500 + i)))).toBe(false);
    expect(freshPlan(900, true).needArmy).toBe(true);
    expect(freshPlan(900).needArmy).toBeUndefined();
  });

  it('is told to the person in its own words, beside any defeat', () => {
    const final = { ...first, seed: 501 };
    expect(openingNote(first, final, [unarmed(500)])).toBe('Your side had no armed units at 12:00 in the simulated opening; the game was simulated again from another seed.');
    expect(openingNote(first, final, [unarmed(500), defeat(501)])).toContain('defeated at 9:00 in the simulated opening');
  });
});
