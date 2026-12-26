// Base building (docs/components/ai-base-building.md): the build list adjusted to the start position, priority marks, the power rule, the rebuild delay, placement (the spiral
// search, the teleport), base defences, supply-centre placement and the roster filter. Mutations 8 (no rotation), 9 (no forced power plant), 13 (no rebuild delay) are shown in the merge note.

import { describe, expect, it } from 'vitest';
import type { AiScriptDef, SkirmishAiDef } from '../../src';
import { act, cond, def, harness, script } from './harness';
import type { HarnessOptions } from './harness';

const PI = Math.PI;
const CC = 'fx.ChinaCommandCenter';
const PLANT = 'fx.ChinaPowerPlant';
const BARRACKS = 'fx.ChinaBarracks';
const entry = (template: string, x: number, y: number, over: Partial<SkirmishAiDef['buildList'][number]> = {}) => ({
  template, pos: { x, y }, angleDeg: 90, rebuilds: 0, initiallyBuilt: false, automatic: false, ...over,
});
const plan = (over: Partial<SkirmishAiDef> = {}, list: SkirmishAiDef['buildList'] = [entry(CC, 0, 0, { rebuilds: -1, automatic: true, angleDeg: 0 }), entry(PLANT, 100, 0), entry(BARRACKS, -100, 0), entry('fx.WarFactory', 0, 110)]) =>
  def({ buildList: list, ...over });
const START = { x: 1050, y: 1050 };
const base: HarnessOptions = { objects: [[CC, 2, START.x, START.y], ['fx.Dozer', 2, 1000, 1000]] };
const mark = (template: string): AiScriptDef => script(`Mark ${template}`, { oneShot: true, when: [[cond('always')]], then: [act('buildBuilding', template)] });
const rot = (x: number, y: number, a: number) => ({ x: x * Math.cos(a) - y * Math.sin(a), y: y * Math.cos(a) + x * Math.sin(a) });

describe('the build list is adjusted to the start position (AISkirmishPlayer.cpp:965-1110)', () => {
  it('every entry is translated so the list\'s command centre sits on the real one and turned by 3 pi / 4', () => {
    const h = harness(plan(), base);
    h.tick(1);
    const want = (x: number, y: number) => {
      const r = rot(x, y, (3 * PI) / 4);
      return { x: r.x + START.x, y: r.y + START.y };
    };
    const e = h.ai.base.entries;
    expect(e[0]?.pos).toEqual(START);
    for (const [i, [x, y]] of ([[0, 0], [100, 0], [-100, 0], [0, 110]] as const).entries()) {
      expect(e[i]?.pos.x).toBeCloseTo(want(x, y).x, 6);
      expect(e[i]?.pos.y).toBeCloseTo(want(x, y).y, 6);
    }
    // 100 east of the centre turned by 135 degrees lies up-left of it, as a literal check of the rotation direction
    expect(e[1]?.pos.x).toBeCloseTo(979.2893218813, 6);
    expect(e[1]?.pos.y).toBeCloseTo(1120.7106781187, 6);
  });

  it('the angle of a structure is not turned with the base (EA keeps it)', () => {
    const h = harness(plan(), base);
    h.tick(1);
    expect(h.ai.base.entries[1]?.yaw).toBeCloseTo(PI / 2, 12);
  });

  it('the command centre entry is the real command centre; the others are not built and get one more rebuild', () => {
    const h = harness(plan(), base);
    h.tick(1);
    const e = h.ai.base.entries;
    expect(e[0]?.objectId).toBeGreaterThan(0);
    expect(e[0]?.initiallyBuilt).toBe(true);
    expect(e[0]?.rebuilds).toBe(-1); // unlimited stays unlimited
    expect(e.slice(1).map((x) => [x.objectId, x.rebuilds])).toEqual([[0, 1], [0, 1], [0, 1]]);
  });

  it('base centre and radius: the mean of the positions, and the farthest reach with 40 % of each structure\'s circle added', () => {
    const h = harness(plan({}, [entry(CC, 0, 0, { rebuilds: -1, angleDeg: 0 }), entry(PLANT, 100, 0), entry(BARRACKS, -100, 0)]), base);
    h.tick(1);
    // the entries lie at (979.29, 1120.71), (1050, 1050) and (1120.71, 979.29): their mean is the centre itself
    expect(h.ai.base.center.x).toBeCloseTo(START.x, 6);
    expect(h.ai.base.center.y).toBeCloseTo(START.y, 6);
    // the boxes are 25 x 25, circle radius sqrt(1250); 40 % of it is added to |dx| and |dy| (70.71 each for the far entries)
    const r = Math.sqrt(1250) * 0.4;
    const d = 70.7106781187 + r;
    expect(h.ai.base.radius).toBeCloseTo(Math.sqrt(2 * d * d), 6);
  });

  it('the start index is the start waypoint nearest the command centre', () => {
    const h = harness(plan(), base);
    h.tick(1);
    expect(h.ai.base.startIndex).toBe(1);
  });
});

describe('priority builds (buildSpecificAIBuilding, processBaseBuilding)', () => {
  it('marking takes the first unbuilt entry of the template and a second mark the next one', () => {
    const h = harness(plan({}, [entry(CC, 0, 0, { rebuilds: -1, angleDeg: 0 }), entry(PLANT, 100, 0), entry(PLANT, 100, 60)]), base);
    h.tick(1);
    h.ai.base.markBuild(PLANT);
    expect(h.ai.base.entries.map((e) => e.priority)).toEqual([false, true, false]);
    h.ai.base.markBuild(PLANT);
    h.ai.base.markBuild(PLANT);
    expect(h.ai.base.entries.map((e) => e.priority)).toEqual([false, true, true]);
  });

  it('2050: a mark with every listed entry of the template built adds a priority entry; asked again before it is built, it adds nothing', () => {
    const list = [entry(CC, 0, 0, { rebuilds: -1, angleDeg: 0 }), entry(PLANT, 100, 0), entry(PLANT, 100, 60)];
    const h = harness(plan({ doctrine: { features: ['abilities'] } }, list), base);
    h.tick(1);
    const plants = () => h.ai.base.entries.filter((e) => e.template === PLANT);
    const fakeBuilt = () => { for (const e of plants()) if (e.objectId === 0) { e.objectId = 9000 + plants().indexOf(e); h.ai.tv.mineById.set(e.objectId, {} as never); } };
    h.ai.base.markBuild(PLANT);
    h.ai.base.markBuild(PLANT);
    expect(plants()).toHaveLength(2); // both listed entries marked, nothing added yet
    h.ai.base.markBuild(PLANT);
    expect(plants()).toHaveLength(2); // marked and pending: no more are asked for
    fakeBuilt();
    h.ai.base.markBuild(PLANT);
    expect(plants()).toHaveLength(3); // all built: a third is asked for
    expect(plants()[0]?.priority).toBe(true);
    expect(plants()[0]?.objectId).toBe(0);
    h.ai.base.markBuild(PLANT);
    expect(plants()).toHaveLength(3);
  });

  it('Zero Hour: a mark with every listed entry built adds nothing', () => {
    const list = [entry(CC, 0, 0, { rebuilds: -1, angleDeg: 0 }), entry(PLANT, 100, 0), entry(PLANT, 100, 60)];
    const h = harness(plan({}, list), base);
    h.tick(1);
    for (const e of h.ai.base.entries) if (e.template === PLANT) { e.objectId = 9000 + h.ai.base.entries.indexOf(e); h.ai.tv.mineById.set(e.objectId, {} as never); }
    h.ai.base.markBuild(PLANT);
    expect(h.ai.base.entries.filter((e) => e.template === PLANT)).toHaveLength(2);
  });

  it('a marked entry is built: aiBuildChosen at the entry position, a dozer is sent, and money is spent', () => {
    const h = harness(plan({ scripts: [mark(PLANT)] }), base);
    h.tick(8);
    const chosen = h.eventsOf('aiBuildChosen');
    expect(chosen).toHaveLength(1);
    expect(chosen[0]?.template).toBe(PLANT);
    expect(chosen[0]?.pos.x).toBeCloseTo(979.2893218813, 6);
    expect(chosen[0]?.pos.y).toBeCloseTo(1120.7106781187, 6);
    const build = h.commandsOf('build')[0];
    expect(build?.template).toBe(PLANT);
    expect(build?.yaw).toBeCloseTo(PI / 2, 12);
    h.tick(2);
    expect(h.w.of('constructionPlaced', { template: PLANT })).toHaveLength(1);
  });

  it('the first pass comes at tick 2 (timers start at 2) and one structure is placed per pass', () => {
    const h = harness(plan({ scripts: [mark(PLANT), mark(BARRACKS)] }), base);
    h.tick(1);
    expect(h.eventsOf('aiBuildChosen')).toHaveLength(0); // before the structure timer ran out
    h.tick(1);
    expect(h.eventsOf('aiBuildChosen').map((e) => [e.template, e.tick])).toEqual([[PLANT, 2]]);
  });

  it('an entry that is built is not built again, and an unmarked, non-automatic entry is never built', () => {
    const h = harness(plan({ scripts: [mark(PLANT)] }), base);
    h.tick(900);
    expect(h.eventsOf('aiBuildChosen').filter((e) => e.template === PLANT)).toHaveLength(1);
    expect(h.eventsOf('aiBuildChosen').filter((e) => e.template === BARRACKS)).toHaveLength(0);
  });

  it('an automatic entry is built without a mark (when the dozer can build it and the money is there)', () => {
    const h = harness(plan({}, [entry(CC, 0, 0, { rebuilds: -1, angleDeg: 0 }), entry(PLANT, 100, 0, { automatic: true })]), base);
    h.tick(10);
    expect(h.eventsOf('aiBuildChosen').map((e) => e.template)).toEqual([PLANT]);
  });

  it('with no money nothing is placed, and when money arrives it is', () => {
    const h = harness(plan({ scripts: [mark(PLANT)] }), { ...base, players: [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.AiChina', color: 2, money: 0, type: 'computer', difficulty: 'normal' }] });
    h.tick(200);
    expect(h.eventsOf('aiBuildChosen')).toHaveLength(0);
    h.world.enqueue({ type: 'debug.giveMoney', player: 2, to: 2, amount: 2000 });
    h.tick(130);
    expect(h.eventsOf('aiBuildChosen')).toHaveLength(1);
  });
});

describe('the power rule (processBaseBuilding: powerPlan, AISkirmishPlayer.cpp:212-253)', () => {
  const underPowered: HarnessOptions = { ...base, objects: [...(base.objects ?? []), ['fx.Patriot', 2, 900, 900]] };

  it('an under-powered base builds the power plant before a priority barracks', () => {
    const h = harness(plan({ scripts: [mark(BARRACKS)] }), underPowered);
    h.tick(8);
    expect(h.eventsOf('aiBuildChosen').map((e) => e.template)).toEqual([PLANT]);
  });

  it('a base with enough power builds the barracks that was asked for', () => {
    const h = harness(plan({ scripts: [mark(BARRACKS)] }), { ...base, objects: [...(base.objects ?? []), [PLANT, 2, 900, 900]] });
    h.tick(8);
    expect(h.eventsOf('aiBuildChosen').map((e) => e.template)).toEqual([BARRACKS]);
  });

  it('while a power plant is going up another is not forced', () => {
    const h = harness(plan({ scripts: [mark(PLANT)] }), { ...underPowered, objects: [...(underPowered.objects ?? []), ['fx.Dozer', 2, 1010, 1000]] });
    h.tick(8);
    expect(h.eventsOf('aiBuildChosen').map((e) => e.template)).toEqual([PLANT]);
    // the plant is under construction and still counts as missing power: the next pass builds the marked barracks, not a second plant
    h.ai.base.markBuild(BARRACKS);
    h.tick(140);
    expect(h.eventsOf('aiBuildChosen').map((e) => e.template)).toEqual([PLANT, BARRACKS]);
  });
});

describe('losing a structure: the rebuild delay (RebuildDelayTimeSeconds 30)', () => {
  const withBarracks: HarnessOptions = { ...base, objects: [...(base.objects ?? []), [PLANT, 2, 900, 900], [BARRACKS, 2, 1000, 900]] };
  const rebuildPlan = () => plan({}, [entry(CC, 0, 0, { rebuilds: -1, angleDeg: 0 }), entry(BARRACKS, -100, 0, { rebuilds: -1, automatic: true })]);

  it('a pre-placed structure fills the entry of its template', () => {
    const h = harness(rebuildPlan(), withBarracks);
    h.tick(2);
    const b = h.ai.base.entries[1];
    expect(b?.objectId).toBeGreaterThan(0);
    expect(h.eventsOf('aiBuildChosen')).toHaveLength(0);
  });

  it('it is built again no earlier than 900 ticks after it was lost, at the same list position, and not before', () => {
    const h = harness(rebuildPlan(), withBarracks);
    h.tick(5);
    const barracks = [...h.world.objects()].find((o) => o.template.id === BARRACKS);
    expect(barracks).toBeDefined();
    h.world.enqueue({ type: 'debug.kill', player: 2, objects: [(barracks as { id: number }).id] });
    h.tick(1);
    const diedAt = h.world.tick;
    h.tick(1500);
    const rebuilt = h.eventsOf('aiBuildChosen').filter((e) => e.template === BARRACKS);
    expect(rebuilt).toHaveLength(1);
    const at = (rebuilt[0] as { tick: number }).tick;
    expect(at).toBeGreaterThanOrEqual(diedAt + 900);
    expect(at).toBeLessThanOrEqual(diedAt + 900 + 130); // detected within one pass (120 ticks) of the death
    const pos = h.ai.base.entries[1]?.pos;
    expect(rebuilt[0]?.pos.x).toBeCloseTo(pos?.x ?? 0, 6);
    expect(rebuilt[0]?.pos.y).toBeCloseTo(pos?.y ?? 0, 6);
  });

  it('an entry that is not automatic and not marked is not built again; a marked one is, whatever its rebuild count (EA never clears the mark)', () => {
    const list = [entry(CC, 0, 0, { rebuilds: -1, angleDeg: 0 }), entry(BARRACKS, -100, 0, { rebuilds: 0 })];
    const unmarked = harness(plan({}, list), withBarracks);
    unmarked.tick(5);
    unmarked.world.enqueue({ type: 'debug.kill', player: 2, objects: [[...unmarked.world.objects()].find((o) => o.template.id === BARRACKS)?.id ?? 0] });
    unmarked.tick(1300);
    expect(unmarked.eventsOf('aiBuildChosen')).toHaveLength(0);

    const marked = harness(plan({ scripts: [script('Mark', { delayTicks: 0, when: [[cond('hasObjectCount', BARRACKS, { cmp: 'lt' }, 1)]], then: [act('buildBuilding', BARRACKS)] })] }, list), withBarracks);
    marked.tick(5);
    marked.world.enqueue({ type: 'debug.kill', player: 2, objects: [[...marked.world.objects()].find((o) => o.template.id === BARRACKS)?.id ?? 0] });
    marked.tick(1300);
    expect(marked.eventsOf('aiBuildChosen').filter((e) => e.template === BARRACKS)).toHaveLength(1);
  });
});

describe('placement', () => {
  it('a blocked spot is replaced by the first legal one of the spiral search', () => {
    // a structure sits on the entry's position (100 east of the command centre, turned 135 degrees)
    const blocker: [string, number, number, number] = ['fx.PowerPlant', 2, 979, 1121];
    const h = harness(plan({ scripts: [mark(PLANT)] }), { ...base, objects: [...(base.objects ?? []), blocker] });
    h.tick(8);
    const chosen = h.eventsOf('aiBuildChosen')[0];
    expect(chosen).toBeDefined();
    const dx = Math.abs((chosen?.pos.x ?? 0) - 979);
    const dy = Math.abs((chosen?.pos.y ?? 0) - 1121);
    expect(Math.max(dx, dy)).toBeGreaterThanOrEqual(49); // two 25 x 25 boxes touch at 50: clear of the blocker
    expect(Math.max(dx, dy)).toBeLessThanOrEqual(1200); // within 120 cells
    expect(h.commandsOf('build')[0]?.pos).toEqual(chosen?.pos);
  });

  it('a dozer that cannot walk to the spot is teleported there first (ai.teleport, then build)', () => {
    const h = harness(plan({ scripts: [mark(PLANT)] }), base);
    const real = h.ai.w;
    void real;
    // make every spot unreachable for the dozer by replacing the query on the view the AI reads
    const view = h.ai.w as unknown as { queries: { reachable: () => boolean } };
    const queries = view.queries;
    const original = queries.reachable;
    queries.reachable = () => false;
    h.tick(8);
    queries.reachable = original;
    const types = h.issued.map((i) => i.command.type);
    const tele = types.indexOf('ai.teleport');
    expect(tele).toBeGreaterThanOrEqual(0);
    expect(types.indexOf('build')).toBe(tele + 1);
    const c = h.issued[tele]?.command;
    const b = h.issued[tele + 1]?.command;
    expect(c?.type === 'ai.teleport' && b?.type === 'build' && c.to.x === b.pos.x && c.to.y === b.pos.y).toBe(true);
  });

  it('an enemy standing on the spot stops the build (nothing is placed while an enemy unit is there)', () => {
    const h = harness(plan({ scripts: [mark(PLANT)] }), { ...base, objects: [...(base.objects ?? []), ['fx.Ranger', 1, 980, 1120]] });
    h.tick(100);
    expect(h.eventsOf('aiBuildChosen')).toHaveLength(0);
  });

  it('an enemy near the spot makes it unsafe (supply-centre safe radius 300 plus the structure circle)', () => {
    const h = harness(plan({ scripts: [mark(PLANT)] }), { ...base, objects: [...(base.objects ?? []), ['fx.Ranger', 1, 979, 1120 - 250]] });
    h.tick(100);
    expect(h.eventsOf('aiBuildChosen')).toHaveLength(0);
    const far = harness(plan({ scripts: [mark(PLANT)] }), { ...base, objects: [...(base.objects ?? []), ['fx.Ranger', 1, 979, 1120 - 400]] });
    far.tick(10);
    expect(far.eventsOf('aiBuildChosen')).toHaveLength(1);
  });
});

describe('the roster filter (decision M6-D4)', () => {
  const roster = { objects: [CC, PLANT, 'fx.Dozer', 'fx.Ranger', 'fx.RedGuard', 'fx.WarFactory'], upgrades: [] };

  it('the AI never places a structure outside the roster: a mark for it is ignored and the rest of the base goes on', () => {
    const h = harness(plan({ scripts: [mark(BARRACKS), mark(PLANT)] }), { ...base, roster });
    h.tick(300);
    expect(h.eventsOf('aiBuildChosen').map((e) => e.template)).toEqual([PLANT]);
    expect(h.commandsOf('build').map((c) => c.template)).toEqual([PLANT]);
  });
});

describe('structure timers (AISkirmishPlayer.cpp:264-271, 881)', () => {
  const pair: HarnessOptions['objects'] = [[CC, 2, START.x, START.y], ['fx.Dozer', 2, 1000, 1000], ['fx.Dozer', 2, 1010, 1000]];
  const players = (money: number) => [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' as const }] }, { index: 2, faction: 'fx.AiChina', color: 2, money, type: 'computer' as const, difficulty: 'normal' as const }];

  /** Ticks from a placement until a mark made 80 ticks later is acted on (a mark wakes the planner at once, so only the structure timer can hold it back). */
  function waitAfterPlacement(money: number): number | null {
    const h = harness(plan({ scripts: [mark(PLANT)] }), { objects: pair, players: players(money) });
    h.tick(5);
    const first = h.eventsOf('aiBuildChosen')[0];
    expect(first?.template).toBe(PLANT);
    h.tick(80 - (h.world.tick - (first?.tick ?? 0)));
    h.ai.base.markBuild(BARRACKS);
    h.tick(60);
    const second = h.eventsOf('aiBuildChosen')[1];
    return second === undefined ? null : second.tick - (first?.tick ?? 0);
  }

  it('a rich player (over 7,000) waits 150 / 2 = 75 ticks, so a mark 80 ticks later is built at once', () => {
    expect(waitAfterPlacement(20000)).toBe(81);
  });

  it('an ordinary or poor player waits the structure timer capped at three seconds: 90 ticks, so the same mark waits for its pass', () => {
    const normal = waitAfterPlacement(5000);
    const poor = waitAfterPlacement(2300); // after the plant (800) it is left with 1,500: poor, 150 / 0.6 = 250, capped at 90
    expect(normal).toBeGreaterThanOrEqual(90);
    expect(poor).toBeGreaterThanOrEqual(90);
    expect(normal).toBeLessThanOrEqual(120);
  });
});

describe('base defences (buildAIBaseDefenseStructure, AISkirmishPlayer.cpp:566-711)', () => {
  const withDefense = () => harness(plan({ sideInfo: { gatherers: { easy: 1, normal: 2, hard: 2 }, baseDefense: 'fx.Patriot', skillSets: [] } }, [entry(CC, 0, 0, { rebuilds: -1, angleDeg: 0 }), entry(PLANT, 100, 0), entry(BARRACKS, -100, 0)]), base);
  // base: centre (1050,1050), radius 120. Patriot box 25 x 25: circle 35.355; ring distance 120 + 150 = 270; arc step 4 x 35.355 / 270 = 0.52378 rad.
  const STEP = (4 * Math.sqrt(1250)) / 270;
  const at = (angle: number, toward: { x: number; y: number }) => {
    const len = Math.hypot(toward.x - 1050, toward.y - 1050);
    const o = rot(((toward.x - 1050) / len) * 270, ((toward.y - 1050) / len) * 270, angle);
    return { x: 1050 + o.x, y: 1050 + o.y };
  };

  it('front defences fan out from the Center path: the first straight at it, then one step to the right, then one to the left', () => {
    const h = withDefense();
    h.tick(1);
    expect(h.ai.base.radius).toBeCloseTo(120, 6);
    for (let i = 0; i < 3; i++) h.ai.base.buildBaseDefense(false);
    const placed = h.ai.base.entries.slice(0, 3).reverse(); // new priority entries go to the front of the list
    // Center2 ends at start 2 (1050,1050); its waypoint nearest the base centre is (980,980)
    const want = [at(0, { x: 980, y: 980 }), at(-STEP, { x: 980, y: 980 }), at(STEP, { x: 980, y: 980 })];
    for (const [i, w] of want.entries()) {
      expect(placed[i]?.pos.x).toBeCloseTo(w.x, 6);
      expect(placed[i]?.pos.y).toBeCloseTo(w.y, 6);
      expect(placed[i]).toMatchObject({ template: 'fx.Patriot', priority: true, rebuilds: 1, automatic: false });
    }
  });

  it('flank defences alternate Backdoor and Flank paths, starting with Backdoor; the third is one step to the right of the first', () => {
    const h = withDefense();
    h.tick(1);
    for (let i = 0; i < 3; i++) h.ai.base.buildBaseDefense(true);
    const placed = h.ai.base.entries.slice(0, 3).reverse();
    const backdoor = { x: 1080, y: 950 }; // nearest waypoint of Backdoor2 to the centre
    const flank = { x: 950, y: 1050 }; // nearest waypoint of Flank2
    const want = [at(0, backdoor), at(0, flank), at(-STEP, backdoor)];
    for (const [i, w] of want.entries()) {
      expect(placed[i]?.pos.x).toBeCloseTo(w.x, 6);
      expect(placed[i]?.pos.y).toBeCloseTo(w.y, 6);
    }
  });

  it('a spot that is not legal is skipped but the counter still moves on; the fan stops at a third of a half turn', () => {
    const h = withDefense();
    h.tick(1);
    for (let i = 0; i < 40; i++) h.ai.base.buildBaseDefense(false);
    const n = h.ai.base.entries.filter((e) => e.template === 'fx.Patriot').length;
    // angles 0, then +-k x 0.52378 while |angle| <= pi / 3 = 1.0472: k = 0, 1 (both sides) -> at most 3 with the right side stopping at -pi/3 never (it only checks the upper bound)
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThan(40);
  });

  it('a plan without a defence structure builds nothing', () => {
    const h = harness(plan(), base);
    h.tick(1);
    h.ai.base.buildBaseDefense(false);
    expect(h.ai.base.entries.filter((e) => e.template === 'fx.Patriot')).toHaveLength(0);
  });
});

describe('supply centres (buildBySupplies, findSupplyCenter: AIPlayer.cpp:1850-1968, 2180-2253)', () => {
  const dock = (x: number, y: number): [string, number, number, number] => ['fx.SupplyDock', 0, x, y];
  const withDocks = (...docks: [string, number, number, number][]) => harness(plan(), { ...base, objects: [...(base.objects ?? []), ...docks] });
  const supply = 'fx.zAiChinaSupplyCenter';

  it('the warehouse nearest the base with enough supplies is chosen', () => {
    const h = withDocks(dock(880, 1000), dock(400, 400), dock(1000, 200));
    h.tick(1);
    expect(h.ai.base.findSupplyCenter(10000)?.pos.x).toBe(880);
  });

  it('the minimum is halved until something qualifies, down to 100', () => {
    const h = withDocks(dock(880, 1000));
    h.tick(1);
    // 400 boxes x 75 = 30,000 available: 1,000,000 halves 6 times to 15,625
    expect(h.ai.base.findSupplyCenter(1000000)?.pos.x).toBe(880);
    // a nearly empty warehouse (1 box = 75) never qualifies: the halving stops once the figure is 100 or less (156 is the last one tried)
    for (const o of h.world.objects()) o.slots.dock?.setBoxes?.(1);
    expect(h.ai.base.findSupplyCenter(10000)).toBeNull();
    for (const o of h.world.objects()) o.slots.dock?.setBoxes?.(3); // 225
    expect(h.ai.base.findSupplyCenter(10000)?.pos.x).toBe(880);
  });

  it('a warehouse that already has a supply centre of ours beside it is skipped', () => {
    const h = withDocks(dock(880, 1000), dock(1000, 600));
    h.w.create(supply, 2, 900, 1000);
    h.tick(1);
    expect(h.ai.base.findSupplyCenter(10000)?.pos.x).toBe(1000);
  });

  it('a warehouse nearer the enemy than 60 / 40 is not worth expanding to', () => {
    const h = withDocks(dock(300, 300)); // the enemy (player 1) is at the opposite corner of the map only if it has structures
    h.w.create('fx.CommandCenter', 1, 150, 150);
    h.tick(1);
    h.ai.enemy.update();
    expect(h.ai.base.findSupplyCenter(10000)).toBeNull();
  });

  it('a supply centre is placed in front of the warehouse towards the base, as a one-off priority build', () => {
    const h = withDocks(dock(880, 1000));
    h.tick(1);
    h.ai.base.buildBySupplies(10000, supply);
    const e = h.ai.base.entries[0];
    expect(e).toMatchObject({ template: supply, priority: true, rebuilds: 1, automatic: false });
    const d = Math.hypot((e?.pos.x ?? 0) - 880, (e?.pos.y ?? 0) - 1000);
    expect(d).toBeGreaterThan(30); // not on the dock
    expect(d).toBeLessThan(100);
    expect((e?.pos.x ?? 0)).toBeGreaterThan(880); // towards the base at (1050, 1050)
  });

  it('nothing is queued when no warehouse qualifies', () => {
    const h = withDocks();
    h.tick(1);
    h.ai.base.buildBySupplies(10000, supply);
    expect(h.ai.base.entries.filter((e) => e.template === supply)).toHaveLength(0);
  });
});
