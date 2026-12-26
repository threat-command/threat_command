// The guided first game (docs/plans/first-game.md): its fixed setup, the coach's step model, the facts it reads from the game and the one-time offer. All pure: no DOM, no sim.
import { beforeAll, describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { mapKey, setupProblems, slotsForGame } from '../../src/ui/theme2050/setupModel';
import { FIRST_GAME_MAP_SLUG, firstGameSetup } from '../../src/ui/theme2050/firstGame/setup';
import { COMMAND, FIRST_GAME_STEPS, FirstGameRun, TEMPLATE, coachMarks } from '../../src/ui/theme2050/firstGame/model';
import type { CoachFacts } from '../../src/ui/theme2050/firstGame/model';
import { FactsTracker } from '../../src/ui/theme2050/firstGame/facts';
import type { FactsInput, PoseLike } from '../../src/ui/theme2050/firstGame/facts';
import { firstGameOfferDue } from '../../src/ui/theme2050/firstGame/offer';
import { helpBook } from '../../src/help/helpBook';

beforeAll(() => {
  configureSides([
    ['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }],
    ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }],
  ]);
});

const ids = FIRST_GAME_STEPS.map((s) => s.id);
const none: CoachFacts = {
  welcomed: false, selected: new Set(), fusionPlants: 0, depots: 0, musterPoints: 0, deliveries: 0, soldiers: 0, kills: 0, outcome: null,
  enemyTarget: false,
  at: { mason: null, ferry: null, musterPoint: null, dock: null, enemy: null },
};
const facts = (p: Partial<CoachFacts>): CoachFacts => ({ ...none, ...p });

describe('the guided setup', () => {
  it('is a 1v1 as Argent (Standard) against an Easiest Argent AI on First Light, with a 10 minute no-rush, no superweapons and $15,000', () => {
    const s = firstGameSetup();
    expect(FIRST_GAME_MAP_SLUG).toBe('s1-first-light');
    expect(mapKey(s.map)).toBe('core:s1-first-light');
    expect(s.starts).toBe(2);
    expect(s.model.slots.map((x) => [x.mode, x.side, x.start])).toEqual([['human', 'argent', 1], ['easiest', 'argent', 2]]);
    expect(s.model.slots[0]?.color).not.toBe(s.model.slots[1]?.color);
    expect(s.generals).toEqual(['standard', 'standard']);
    expect(s.model.noRush).toBe(10);
    expect(s.model.cash).toBe(15000);
    expect(s.superweapons).toBe('none');
    expect(s.teams).toEqual([0, 0]);
    expect(s.stage ?? null).toBeNull();
  });

  it('has no problems and gives the same slots whatever the random source says', () => {
    expect(setupProblems(firstGameSetup())).toEqual([]);
    const generals = [{ key: 'skyward', faction: 'u2050.FactionArgent', label: 'Skyward' }, { key: 'hardlight', faction: 'u2050.FactionArgent', label: 'Hardlight' }] as never;
    const a = slotsForGame(firstGameSetup(), () => 0, [], generals);
    const b = slotsForGame(firstGameSetup(), () => 0.99, [], generals);
    expect(a).toEqual(b);
    expect(a.map((x) => [x.kind, x.difficulty, x.faction, x.start, x.general])).toEqual([['human', null, 'u2050.FactionArgent', 1, 'standard'], ['ai', 'easiest', 'u2050.FactionArgent', 2, 'standard']]);
  });
});

describe('the steps', () => {
  it('are nine, in the designed order, each with a card in the help book', async () => {
    expect(ids).toEqual(['welcome', 'select', 'power', 'depot', 'harvest', 'barracks', 'train', 'attack', 'win']);
    const book = await helpBook();
    for (const s of FIRST_GAME_STEPS) {
      const card = book.card(s.card);
      expect(card, s.card).toBeDefined();
      expect(card?.title, s.card).not.toBe('');
    }
    expect(book.problems).toEqual([]);
  }, 30000);

  const completes: Record<string, CoachFacts> = {
    welcome: facts({ welcomed: true }),
    select: facts({ selected: new Set([TEMPLATE.mason]) }),
    power: facts({ fusionPlants: 1 }),
    depot: facts({ depots: 1 }),
    harvest: facts({ deliveries: 1 }),
    barracks: facts({ musterPoints: 1 }),
    train: facts({ soldiers: 8 }),
    attack: facts({ kills: 1 }),
    win: facts({ outcome: 'victory' }),
  };

  it.each(ids)('%s completes on its own facts and not on the facts of the step before', (id) => {
    const i = ids.indexOf(id);
    const step = FIRST_GAME_STEPS[i]!;
    expect(step.done(completes[id]!), 'its own facts').toBe(true);
    if (i > 0) expect(step.done(completes[ids[i - 1]!]!), 'the previous facts').toBe(false);
    expect(step.done(none)).toBe(false);
  });

  it('train waits for eight soldiers, not seven', () => {
    expect(FIRST_GAME_STEPS[6]!.done(facts({ soldiers: 7 }))).toBe(false);
    expect(FIRST_GAME_STEPS[6]!.done(facts({ soldiers: 8 }))).toBe(true);
  });
});

describe('the run', () => {
  it('starts on welcome and moves one step at a time as each step completes', () => {
    const run = new FirstGameRun();
    expect(run.update(none)).toMatchObject({ active: { id: 'welcome' }, doneIds: [], finished: false });
    expect(run.update(facts({ welcomed: true }))).toMatchObject({ active: { id: 'select' }, doneIds: ['welcome'] });
    expect(run.update(facts({ welcomed: true, selected: new Set([TEMPLATE.mason]) }))).toMatchObject({ active: { id: 'power' }, doneIds: ['welcome', 'select'] });
  });

  it('latches: losing the Fusion Plant, or the selection, does not reopen a step', () => {
    const run = new FirstGameRun();
    run.update(facts({ welcomed: true, selected: new Set([TEMPLATE.mason]), fusionPlants: 1 }));
    const r = run.update(facts({ welcomed: true, fusionPlants: 0 }));
    expect(r.doneIds).toEqual(['welcome', 'select', 'power']);
    expect(r.active?.id).toBe('depot');
  });

  it('skips ahead when the player plays out of order (a Muster Point first)', () => {
    const run = new FirstGameRun();
    const r = run.update(facts({ welcomed: true, selected: new Set([TEMPLATE.mason]), musterPoints: 1 }));
    expect(r.doneIds).toEqual(['welcome', 'select', 'barracks']);
    expect(r.active?.id).toBe('power');
    // and the later steps still come in turn
    const r2 = run.update(facts({ welcomed: true, fusionPlants: 1, musterPoints: 1, depots: 1 }));
    expect(r2.active?.id).toBe('harvest');
  });

  it('is finished only on victory, and a defeat finishes nothing', () => {
    const run = new FirstGameRun();
    const all = facts({ welcomed: true, selected: new Set([TEMPLATE.mason]), fusionPlants: 1, depots: 1, deliveries: 2, musterPoints: 1, soldiers: 8, kills: 3 });
    expect(run.update(all)).toMatchObject({ active: { id: 'win' }, finished: false });
    expect(run.update({ ...all, outcome: 'defeat' })).toMatchObject({ active: { id: 'win' }, finished: false });
    expect(run.update({ ...all, outcome: 'victory' })).toMatchObject({ active: null, finished: true });
    expect(run.update(none).finished).toBe(true); // latched
  });

  it('asks to select the Mason first when a build step needs it and the Mason is not selected', () => {
    const run = new FirstGameRun();
    const base = facts({ welcomed: true, selected: new Set([TEMPLATE.mason]) });
    expect(run.update(base)).toMatchObject({ active: { id: 'power' }, selectFirst: null });
    const lost = run.update(facts({ welcomed: true, selected: new Set([TEMPLATE.warden]) }));
    expect(lost.active?.id).toBe('power');
    expect(lost.selectFirst).toBe('Mason');
  });
});

describe('the marks', () => {
  const at = { mason: { x: 10, y: 20 }, ferry: { x: 30, y: 40 }, musterPoint: { x: 50, y: 60 }, dock: { x: 70, y: 80 }, enemy: { x: 90, y: 100 } };
  const step = (id: string) => FIRST_GAME_STEPS[ids.indexOf(id)]!;

  it('marks the build button when the Mason is selected, and the Mason on the map when it is not', () => {
    const sel = coachMarks(step('power'), facts({ selected: new Set([TEMPLATE.mason]), at }));
    expect(sel.commands).toEqual([COMMAND.fusionPlant]);
    expect(sel.rings).toEqual([]);
    const not = coachMarks(step('power'), facts({ selected: new Set(), at }));
    expect(not.commands).toEqual([]);
    expect(not.rings.map((r) => [r.x, r.y])).toEqual([[10, 20]]);
    expect(not.selectFirst).toBe('Mason');
  });

  it('marks the Depot button plus the dock, the Ferry and the Cash readout, the enemy start, and the Muster Point to train at', () => {
    const mason = new Set([TEMPLATE.mason]);
    const depot = coachMarks(step('depot'), facts({ selected: mason, at }));
    expect(depot.commands).toEqual([COMMAND.depot]);
    expect(depot.rings.map((r) => [r.x, r.y])).toEqual([[70, 80]]);
    const harvest = coachMarks(step('harvest'), facts({ at }));
    expect(harvest.rings.map((r) => [r.x, r.y])).toEqual([[30, 40]]);
    expect(harvest.cash).toBe(true);
    expect(coachMarks(step('attack'), facts({ at })).rings.map((r) => [r.x, r.y])).toEqual([[90, 100]]);
    expect(coachMarks(step('win'), facts({ at })).rings.map((r) => [r.x, r.y])).toEqual([[90, 100]]);
    const trainSel = coachMarks(step('train'), facts({ selected: new Set([TEMPLATE.musterPoint]), at }));
    expect(trainSel.commands).toEqual([COMMAND.trainWarden, COMMAND.trainLancer]);
    const trainNot = coachMarks(step('train'), facts({ at }));
    expect(trainNot.commands).toEqual([]);
    expect(trainNot.rings.map((r) => [r.x, r.y])).toEqual([[50, 60]]);
  });

  it('draws no ring for a thing it cannot place (no Mason alive)', () => {
    expect(coachMarks(step('select'), facts({})).rings).toEqual([]);
  });
});

const ME = 1;
const ENEMY = 2;
const pose = (template: string, owner: number, extra: Partial<PoseLike> = {}): PoseLike => ({ template, owner, construction: -1, dead: false, x: 0, y: 0, ...extra });
const input = (p: Partial<FactsInput>): FactsInput => ({
  cur: new Map(), selected: new Set(), outcome: null, events: [], welcomed: true, local: ME, enemyStart: { x: 900, y: 1000 }, supplyTemplates: new Set(['u2050.SupplyDock']), ...p,
});

describe('the facts', () => {
  it('count only my own finished buildings: an enemy Depot, and my Depot still under construction, do not count', () => {
    const t = new FactsTracker();
    const cur = new Map<number, PoseLike>([
      [1, pose(TEMPLATE.depot, ENEMY)],
      [2, pose(TEMPLATE.depot, ME, { construction: 40 })],
      [3, pose(TEMPLATE.fusionPlant, ME)],
      [4, pose(TEMPLATE.musterPoint, ME, { dead: true })],
    ]);
    const f = t.facts(input({ cur }));
    expect([f.depots, f.fusionPlants, f.musterPoints]).toEqual([0, 1, 0]);
    cur.set(2, pose(TEMPLATE.depot, ME));
    expect(t.facts(input({ cur })).depots).toBe(1);
  });

  it('read the selection as my own live objects by template', () => {
    const cur = new Map<number, PoseLike>([[1, pose(TEMPLATE.mason, ME)], [2, pose(TEMPLATE.warden, ME, { dead: true })], [3, pose(TEMPLATE.lancer, ENEMY)]]);
    const f = new FactsTracker().facts(input({ cur, selected: new Set([1, 2, 3, 99]) }));
    expect([...f.selected]).toEqual([TEMPLATE.mason]);
  });

  it('count my live Wardens and Lancers, built, and no other unit', () => {
    const cur = new Map<number, PoseLike>([
      [1, pose(TEMPLATE.warden, ME)], [2, pose(TEMPLATE.warden, ME)], [3, pose(TEMPLATE.lancer, ME)], [4, pose(TEMPLATE.lancer, ME, { dead: true })],
      [5, pose(TEMPLATE.warden, ENEMY)], [6, pose(TEMPLATE.mason, ME)],
    ]);
    expect(new FactsTracker().facts(input({ cur })).soldiers).toBe(3);
  });

  it('count a delivery to my own Depot, and not one to an enemy centre; the count stays when the Depot is gone', () => {
    const t = new FactsTracker();
    const cur = new Map<number, PoseLike>([[10, pose(TEMPLATE.depot, ME)], [20, pose(TEMPLATE.depot, ENEMY)]]);
    const mine: SimEvent = { type: 'supplyDelivered', tick: 5, truck: 7, center: 10, amount: 100 };
    const theirs: SimEvent = { type: 'supplyDelivered', tick: 6, truck: 8, center: 20, amount: 100 };
    expect(t.facts(input({ cur, events: [theirs] })).deliveries).toBe(0);
    expect(t.facts(input({ cur, events: [mine] })).deliveries).toBe(1);
    expect(t.facts(input({ cur: new Map(), events: [] })).deliveries).toBe(1);
  });

  it('count an enemy object killed by my object, and not an enemy kill, my own loss, or a neutral death', () => {
    const t = new FactsTracker();
    const cur = new Map<number, PoseLike>([[1, pose(TEMPLATE.warden, ME)], [2, pose(TEMPLATE.warden, ENEMY)], [3, pose(TEMPLATE.warden, ME, { dead: true })], [4, pose('u2050.Tree', 0)]]);
    const died = (victim: number, killer: number | null): SimEvent => ({ type: 'objectDied', tick: 9, victim, killer, deathType: 'normal' });
    expect(t.facts(input({ cur, events: [died(3, 2)] })).kills).toBe(0); // the enemy killed mine
    expect(t.facts(input({ cur, events: [died(4, 1)] })).kills).toBe(0); // a neutral
    expect(t.facts(input({ cur, events: [died(2, null)] })).kills).toBe(0); // no killer
    expect(t.facts(input({ cur, events: [died(2, 1)] })).kills).toBe(1);
  });

  it('place the Mason, the Ferry, the Muster Point and the dock nearest my Hub; the enemy start comes from the map', () => {
    const cur = new Map<number, PoseLike>([
      [1, pose(TEMPLATE.hub, ME, { x: 100, y: 100 })],
      [2, pose(TEMPLATE.mason, ME, { x: 110, y: 120 })],
      [3, pose(TEMPLATE.ferry, ME, { x: 300, y: 310 })],
      [4, pose(TEMPLATE.musterPoint, ME, { x: 400, y: 410 })],
      [5, pose('u2050.SupplyDock', 0, { x: 900, y: 900 })],
      [6, pose('u2050.SupplyDock', 0, { x: 150, y: 160 })],
      [7, pose(TEMPLATE.ferry, ENEMY, { x: 1, y: 1 })],
    ]);
    const f = new FactsTracker().facts(input({ cur }));
    expect(f.at).toEqual({ mason: { x: 110, y: 120 }, ferry: { x: 300, y: 310 }, musterPoint: { x: 400, y: 410 }, dock: { x: 150, y: 160 }, enemy: { x: 900, y: 1000 } });
  });

  it('pass the welcome flag and the outcome through', () => {
    const f = new FactsTracker().facts(input({ welcomed: false, outcome: 'victory' }));
    expect([f.welcomed, f.outcome]).toEqual([false, 'victory']);
  });
});

describe('the first-run offer', () => {
  const base = { opensMenu: true, params: new URLSearchParams(''), memory: { offered: false, done: false }, hasLastSetup: false };
  it('is due on a fresh browser that opens the menu', () => expect(firstGameOfferDue(base)).toBe(true));
  it('is not due on a page with qa=', () => expect(firstGameOfferDue({ ...base, params: new URLSearchParams('qa=me') })).toBe(false));
  it('is not due on a direct start', () => expect(firstGameOfferDue({ ...base, opensMenu: false })).toBe(false));
  it('is not due once it was answered, or the guided game was finished', () => {
    expect(firstGameOfferDue({ ...base, memory: { offered: true, done: false } })).toBe(false);
    expect(firstGameOfferDue({ ...base, memory: { offered: false, done: true } })).toBe(false);
  });
  it('is not due when a setup was played before', () => expect(firstGameOfferDue({ ...base, hasLastSetup: true })).toBe(false));
});

describe('the enemy target ring', () => {
  const VICTORY = new Set(['u2050.CommandHub', 'u2050.FusionPlant']);
  const enemyBase = (): Map<number, PoseLike> => new Map<number, PoseLike>([
    [1, pose(TEMPLATE.hub, ME, { x: 0, y: 0 })],
    [10, pose('u2050.CommandHub', ENEMY, { x: 1000, y: 1000 })],
    [11, pose('u2050.FusionPlant', ENEMY, { x: 1200, y: 1000 })],
    [12, pose('u2050.FusionPlant', ENEMY, { x: 1500, y: 1000 })],
  ]);
  const win = FIRST_GAME_STEPS[8]!;

  it('rings the nearest surviving counting enemy building, and moves to the next one as each dies', () => {
    const t = new FactsTracker();
    const cur = enemyBase();
    const f1 = t.facts(input({ cur, victoryTemplates: VICTORY }));
    expect(f1.at.enemy).toEqual({ x: 1000, y: 1000 });
    expect(f1.enemyTarget).toBe(true);
    expect(coachMarks(win, f1).rings).toEqual([{ x: 1000, y: 1000, radius: 80 }]);
    cur.set(10, pose('u2050.CommandHub', ENEMY, { x: 1000, y: 1000, dead: true }));
    expect(t.facts(input({ cur, victoryTemplates: VICTORY })).at.enemy).toEqual({ x: 1200, y: 1000 });
    cur.delete(11);
    expect(t.facts(input({ cur, victoryTemplates: VICTORY })).at.enemy).toEqual({ x: 1500, y: 1000 });
  });

  it('measures from the army, so it picks the building next to where the soldiers stand', () => {
    const cur = enemyBase();
    cur.set(20, pose(TEMPLATE.warden, ME, { x: 1450, y: 1000 }));
    expect(new FactsTracker().facts(input({ cur, victoryTemplates: VICTORY })).at.enemy).toEqual({ x: 1500, y: 1000 });
  });

  it('skips enemy objects that do not count (a Mason, a Relay Pylon), my own buildings and neutral ones', () => {
    const cur = new Map<number, PoseLike>([
      [1, pose('u2050.FusionPlant', ME, { x: 10, y: 10 })],
      [2, pose('u2050.FusionPlant', 0, { x: 20, y: 20 })],
      [3, pose(TEMPLATE.mason, ENEMY, { x: 30, y: 30 })],
      [4, pose('u2050.RelayPylon', ENEMY, { x: 40, y: 40 })],
      [5, pose('u2050.FusionPlant', ENEMY, { x: 800, y: 800 })],
    ]);
    expect(new FactsTracker().facts(input({ cur, victoryTemplates: VICTORY })).at.enemy).toEqual({ x: 800, y: 800 });
  });

  it('falls back to the enemy start (the wide ring) when no counting building is known', () => {
    const f = new FactsTracker().facts(input({ cur: new Map([[3, pose(TEMPLATE.mason, ENEMY)]]), victoryTemplates: VICTORY }));
    expect(f.at.enemy).toEqual({ x: 900, y: 1000 });
    expect(f.enemyTarget).toBe(false);
    expect(coachMarks(win, f).rings[0]!.radius).toBe(160);
  });
});
