// Ways to win in the game app's sim plumbing (docs/plans/ways-to-win.md, Track B): the setup's win condition reaches the world (`SkirmishSetup.victoryMode`, never sent for
// Annihilation, so such a game hashes as before), the end screen is told how the match ended (`gameOver.cause`, live and after a load) and so is the replay (`ReplayFinish.cause`),
// the running domination hold rides in the `ui` answer, and the HUD's countdown and its start and break lines. The rules themselves (who surrenders, who holds) are the sim's
// (packages/sim/tests/victory/); here the victory service's answers and the step's events stand in for them. The 2050 screens are tests/theme2050/waysToWin.test.ts.
import { describe, expect, it } from 'vitest';
import type { DominationView, SimEvent, VictoryCause } from '@threat-command/sim';
import { dominationChange, dominationLeft, dominationNotice } from '@threat-command/client/ui/timersModel';
import { skirmishMap } from '../../../packages/sim/tests/fixtures/skirmish';
import { skirmishParts, skirmishRuleset } from '../../../packages/sim/tests/fixtures/skirmishEngine';
import type { FromSim, RestorePlan, SimSetup, SkirmishSetup } from '../src/sim/protocol';
import { rulesSkirmishOf } from '../src/sim/rulesSkirmish';
import { SimHost } from '../src/sim/simHost';
import type { CompiledMap } from '@threat-command/mapkit';
import { SPECS } from '../../../scripts/testSaves/specs';
import { setupOf, simSetupOf } from '../../../scripts/testSaves/lib';

const view = (side: number[], since: number, endsAt: number): DominationView => ({ holder: side[0] as number, side, since, endsAt });

describe('the domination countdown', () => {
  it('reads the time left as m:ss, rounding up, whose hold it is, and how far it has run', () => {
    const v = view([1, 3], 300, 300 + 5400);
    expect(dominationLeft(300, v, 1)).toEqual({ text: '3:00', remaining: 5400, ours: true, progress: 0 });
    expect(dominationLeft(300 + 2700, v, 1)).toEqual({ text: '1:30', remaining: 2700, ours: true, progress: 0.5 });
    expect(dominationLeft(300 + 5399, v, 1)?.text).toBe('0:01');
    expect(dominationLeft(300 + 5400, v, 1)).toEqual({ text: '0:00', remaining: 0, ours: true, progress: 1 });
    expect(dominationLeft(301, v, 1)?.text).toBe('3:00');
    expect(dominationLeft(300, v, 2)?.ours).toBe(false);
    expect(dominationLeft(300, v, 3)?.ours).toBe(true);
  });

  it('is nothing while no hold runs', () => {
    expect(dominationLeft(10, null, 1)).toBeNull();
    expect(dominationLeft(10, undefined, 1)).toBeNull();
  });
});

describe('the lines when a hold starts and when it breaks', () => {
  const ours = view([1], 100, 5500);
  const theirs = view([2], 900, 6300);

  it('words them from the local player\'s side, with the hold\'s length', () => {
    expect(dominationNotice('start', true, 5400)).toBe('Your side holds every objective. Keep them for 3:00 to win.');
    expect(dominationNotice('start', false, 5400)).toBe('The enemy holds every objective. Take one back within 3:00.');
    expect(dominationNotice('break', true)).toBe('Your hold is broken: the clock resets.');
    expect(dominationNotice('break', false)).toBe('The enemy\'s hold is broken.');
  });

  it('a hold that starts in view is said once; the same hold again says nothing', () => {
    const a = dominationChange(null, theirs, 1, false);
    expect(a).toEqual({ seen: { since: 900, ours: false }, notice: 'The enemy holds every objective. Take one back within 3:00.' });
    expect(dominationChange(a.seen, theirs, 1, false)).toEqual({ seen: a.seen, notice: null });
    expect(dominationChange(null, ours, 1, false).notice).toBe('Your side holds every objective. Keep them for 3:00 to win.');
  });

  it('a hold that passes to an ally (the same start tick) is the same hold, and stays ours when the person is out and their ally holds', () => {
    const ally = (p: number): boolean => p === 1 || p === 3;
    const seen = dominationChange(null, view([1, 3], 100, 5500), 1, false, ally).seen;
    expect(dominationChange(seen, view([3], 100, 5500), 1, false, ally)).toEqual({ seen, notice: null });
    expect(dominationLeft(200, view([3], 100, 5500), 1, ally)?.ours).toBe(true);
    expect(dominationLeft(200, view([2, 4], 100, 5500), 1, ally)?.ours).toBe(false);
    // without the table, only the holding side itself counts
    expect(dominationLeft(200, view([3], 100, 5500), 1)?.ours).toBe(false);
  });

  it('a broken hold is said once; one that ends with the game is not broken', () => {
    const seen = dominationChange(null, ours, 1, false).seen;
    expect(dominationChange(seen, null, 1, false)).toEqual({ seen: null, notice: 'Your hold is broken: the clock resets.' });
    expect(dominationChange(seen, null, 1, true)).toEqual({ seen: null, notice: null });
    expect(dominationChange(null, null, 1, false)).toEqual({ seen: null, notice: null });
  });

  it('the first look only remembers: a game loaded mid-hold does not announce it', () => {
    expect(dominationChange(undefined, theirs, 1, false)).toEqual({ seen: { since: 900, ours: false }, notice: null });
    expect(dominationChange(undefined, null, 1, false)).toEqual({ seen: null, notice: null });
  });

  it('a new hold by the other side after a break is said as a start', () => {
    const seen = dominationChange(null, ours, 1, false).seen;
    expect(dominationChange(seen, theirs, 1, false).notice).toBe('The enemy holds every objective. Take one back within 3:00.');
  });
});

describe('the setup\'s win condition in the sim setup the page sends (`rulesSkirmishOf`)', () => {
  const slots = [
    { kind: 'human' as const, difficulty: null, faction: 'u2050.FactionArgent', color: 0, start: 1 },
    { kind: 'ai' as const, difficulty: 'normal' as const, faction: 'u2050.FactionKiln', color: 1, start: 2 },
  ];
  it('sends Decapitation and Domination, and nothing for Annihilation or no choice (the hash every save and test save was made with)', () => {
    const sent = (v?: 'annihilation' | 'decapitation' | 'domination') => rulesSkirmishOf({ slots, startingCash: 15000, modes: [], ...(v === undefined ? {} : { victoryMode: v }) });
    expect('victoryMode' in sent()).toBe(false);
    expect('victoryMode' in sent('annihilation')).toBe(false);
    expect(sent('decapitation').victoryMode).toBe('decapitation');
    expect(sent('domination').victoryMode).toBe('domination');
  });
});

describe('the sim host', () => {
  const skirmish = (extra: Partial<SkirmishSetup> = {}): SkirmishSetup => ({
    faction: 'fx.AiUsa', start: 1, opponent: { kind: 'none' }, startingCash: 10000,
    slots: [{ kind: 'human', difficulty: null, faction: 'fx.AiUsa', color: 2, start: 1 }, { kind: 'ai', difficulty: 'normal', faction: 'fx.AiChina', color: 1, start: 2 }],
    ...extra,
  });
  const setupOf = (extra: Partial<SkirmishSetup> = {}): SimSetup => ({
    kind: 'fixture', fixture: 'skirmish', seed: 61,
    spawns: [{ template: 'fx.Hq', owner: 1, x: 250, y: 150, yawDeg: 0 }, { template: 'fx.Hq', owner: 2, x: 950, y: 1050, yawDeg: 0 }],
    skirmish: skirmish(extra),
  });
  function started(extra: Partial<SkirmishSetup> = {}, opts: { recording?: boolean } = {}) {
    const posted: FromSim[] = [];
    const h = new SimHost({ fixtures: { skirmish: { ruleset: skirmishRuleset, parts: skirmishParts, map: skirmishMap } }, now: () => 0 }, (m) => void posted.push(m));
    h.handle({ t: 'init', setup: setupOf(extra), ...(opts.recording === true ? { recording: { id: 'match-1', mapHash: 'map' } } : {}) });
    return { h, posted, world: h.currentWorld as NonNullable<SimHost['currentWorld']> };
  }
  /** Adds `extra(tick)` to the events of each step the world takes from now on: the sim's own `playerDefeated` and `gameOver` stand-ins. */
  function inject(world: NonNullable<SimHost['currentWorld']>, extra: (tick: number) => SimEvent[]): void {
    const step = world.step.bind(world);
    (world as unknown as { step: typeof world.step }).step = ((o?: Parameters<typeof world.step>[0]) => {
      const r = step(o);
      return { ...r, events: [...r.events, ...extra(world.tick)] };
    }) as typeof world.step;
  }
  const overs = (posted: FromSim[]) => posted.filter((m): m is Extract<FromSim, { t: 'gameOver' }> => m.t === 'gameOver');

  it('a setup without a win condition, or with Annihilation, starts an Annihilation world that hashes as before; Decapitation and Domination reach the world', () => {
    const hashAfter = (extra: Partial<SkirmishSetup>): [string, number] => {
      const { world } = started(extra);
      for (let i = 0; i < 3; i++) world.step();
      return [world.victoryMode, world.hash()];
    };
    const [none, plain] = hashAfter({});
    expect(none).toBe('annihilation');
    expect(hashAfter({ victoryMode: 'annihilation' })).toEqual(['annihilation', plain]);
    const [decap, decapHash] = hashAfter({ victoryMode: 'decapitation' });
    expect(decap).toBe('decapitation');
    expect(decapHash).not.toBe(plain);
    expect(hashAfter({ victoryMode: 'domination' })[0]).toBe('domination');
  });

  it('a running hold goes to the HUD in the `ui` answer; with none the answer has no such field', () => {
    const { h, posted, world } = started({ victoryMode: 'domination' });
    const lastUi = () => (posted.filter((m) => m.t === 'ui').pop() as Extract<FromSim, { t: 'ui' }>).ui;
    h.handle({ t: 'select', ids: [] });
    expect('domination' in lastUi()).toBe(false);
    const hold = view([1], 40, 5440);
    (world.services.victory as { domination?: () => DominationView | null }).domination = () => hold;
    h.handle({ t: 'select', ids: [] });
    expect(lastUi().domination).toEqual(hold);
    (world.services.victory as { domination?: () => DominationView | null }).domination = () => null;
    h.handle({ t: 'select', ids: [] });
    expect('domination' in lastUi()).toBe(false);
  });

  it('a game that ends says how: the cause goes with the end screen\'s message and the replay\'s finish', () => {
    const { h, posted, world } = started({}, { recording: true });
    inject(world, (t) => (t === 5 ? [{ type: 'playerDefeated', tick: t, player: 1, cause: 'surrender' }, { type: 'gameOver', tick: t, winners: [2], cause: 'surrender' }] : []));
    for (let i = 0; i < 6; i++) h.stepOnce();
    const [over] = overs(posted);
    expect(over).toMatchObject({ tick: 5, winners: [2], over: true, cause: 'surrender' });
    const finish = posted.find((m): m is Extract<FromSim, { t: 'replay.finished' }> => m.t === 'replay.finished')?.finish;
    expect(finish?.cause).toBe('surrender');
    expect(finish?.winners).toEqual([2]);
  });

  it('the person out first is told their own cause; the game\'s end that follows says the game\'s', () => {
    const { h, posted, world } = started();
    inject(world, (t) => (t === 3 ? [{ type: 'playerDefeated', tick: t, player: 1, cause: 'decapitation' }] : t === 8 ? [{ type: 'gameOver', tick: t, winners: [2], cause: 'domination' }] : []));
    for (let i = 0; i < 9; i++) h.stepOnce();
    expect(overs(posted).map((m) => [m.tick, m.over, m.cause])).toEqual([[3, false, 'decapitation'], [8, true, 'domination']]);
  });

  it('an end with no cause says none, as the message always was', () => {
    const { h, posted, world } = started({}, { recording: true });
    inject(world, (t) => (t === 2 ? [{ type: 'playerDefeated', tick: t, player: 2 }, { type: 'gameOver', tick: t, winners: [1] }] : []));
    for (let i = 0; i < 3; i++) h.stepOnce();
    const [over] = overs(posted);
    expect(over?.over).toBe(true);
    expect(over !== undefined && 'cause' in over).toBe(false);
    const finish = posted.find((m): m is Extract<FromSim, { t: 'replay.finished' }> => m.t === 'replay.finished')?.finish;
    expect(finish !== undefined && 'cause' in finish).toBe(false);
  });

  it('a load of a game decided before its save says how it ended, as the live game did', () => {
    const { h, posted } = started();
    for (let i = 0; i < 20; i++) h.stepOnce();
    h.handle({ t: 'save', id: 1 });
    const s = (posted.filter((m): m is Extract<FromSim, { t: 'save' }> => m.t === 'save').pop() as Extract<FromSim, { t: 'save' }>).state;
    const plan: RestorePlan = { tick: s.tick, log: s.log, pending: s.pending, checkpoints: s.checkpoints, hash: s.hash, controllersHash: s.controllersHash, contentHash: s.contentHash as string };
    const loadWith = (cause: VictoryCause | undefined, local: boolean): Extract<FromSim, { t: 'gameOver' }> | undefined => {
      const out: FromSim[] = [];
      const x = new SimHost({ fixtures: { skirmish: { ruleset: skirmishRuleset, parts: skirmishParts, map: skirmishMap } }, now: () => 0 }, (m) => void out.push(m));
      x.handle({ t: 'init', setup: setupOf(), restore: structuredClone(plan) });
      const c = cause === undefined ? {} : { cause };
      inject(x.currentWorld as NonNullable<SimHost['currentWorld']>, (t) => (t !== 10 ? [] : local ? [{ type: 'playerDefeated', tick: t, player: 1, ...c }] : [{ type: 'playerDefeated', tick: t, player: 2, ...c }, { type: 'gameOver', tick: t, winners: [1], ...c }]));
      for (let i = 0; i < 1000 && x.isRestoring; i++) x.pump(i);
      expect(out.find((m) => m.t === 'restored')).toMatchObject({ result: { ok: true } });
      return overs(out)[0];
    };
    expect(loadWith('domination', false)).toMatchObject({ over: true, winners: [1], cause: 'domination' });
    expect(loadWith('surrender', true)).toMatchObject({ over: false, cause: 'surrender' });
    const plain = loadWith(undefined, false);
    expect(plain?.over).toBe(true);
    expect(plain !== undefined && 'cause' in plain).toBe(false);
  });
});

describe('a test save\'s Victory choice (scripts/testSaves)', () => {
  const spec = SPECS[0] as (typeof SPECS)[number];
  /** The compiled map as `simSetupOf` reads it: its placements, and the pack the sim is given. */
  const slots = [
    { kind: 'human' as const, difficulty: null, faction: 'u2050.FactionArgent', color: 0, start: 1 },
    { kind: 'ai' as const, difficulty: 'hard' as const, faction: 'u2050.FactionNullDirective', color: 1, start: 2 },
  ];
  const compiled = (objectives: number): CompiledMap => ({ map: { objects: Array.from({ length: objectives }, () => ({ object: 'u2050.obj.WarFactory' })) }, mapInput: () => ({}) }) as unknown as CompiledMap;

  it('a spec that names none makes the setup and the sim setup it always did', () => {
    const s = setupOf(spec);
    expect('victory' in s).toBe(false);
    expect('victoryMode' in (simSetupOf(s, slots, compiled(8), null).skirmish ?? {})).toBe(false);
  });

  it('a spec that names Domination plays Domination on a map with objectives, and Annihilation (nothing sent) on one without', () => {
    const s = setupOf({ ...spec, victory: 'domination' });
    expect(s.victory).toBe('domination');
    expect(simSetupOf(s, slots, compiled(8), null).skirmish?.victoryMode).toBe('domination');
    expect('victoryMode' in (simSetupOf(s, slots, compiled(0), null).skirmish ?? {})).toBe(false);
    expect(simSetupOf(setupOf({ ...spec, victory: 'decapitation' }), slots, compiled(0), null).skirmish?.victoryMode).toBe('decapitation');
  });
});
