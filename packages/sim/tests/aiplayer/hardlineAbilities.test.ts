// The Hardline base defence (aiplayer/doctrine/hardline.ts, FI-7 A2). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the controller drives it;
// the units and powers are the 2050 rules. Every press the AI makes must be one the sim accepts (no `commandRejected`). The line runs across the approach, 400 long and normally 250
// ahead of the defended structure.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const HARDLINE = 'u2050.Power_Hardline';
const WALL = 'u2050.HardlineWall';
/** The base sits here; the enemy stands 600 east of it, on the same row, so the approach runs due east. */
const HQ = { x: 300, y: 300 };

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: 'u2050.Sabre', min: 1, max: 1 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  /** Orders a foe to walk to a point (its velocity then points there). */
  const walk = (id: ObjectId, to: { x: number; y: number }): void => {
    w.world.enqueue({ type: 'move', player: FOE, objects: [id], to }, 'player');
  };
  return { ...w, ai, view, issued, events, tick, until, walk };
}
type G = ReturnType<typeof game>;

const press = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === HARDLINE;
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const walls = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'objectCreated' && e.template === WALL);

/** A Command Hub at `y` with the Hardline science bought (skill points first, the rank the science needs, then the purchase). */
function base(g: G, y = HQ.y): { id: ObjectId } {
  const hq = g.make('u2050.CommandHub', ME, HQ.x, y);
  g.world.enqueue({ type: 'debug.addSkillPoints', player: ME, to: ME, amount: 4000 }, 'player');
  g.tick(2);
  g.world.enqueue({ type: 'purchaseScience', player: ME, science: 'u2050.Science_Card_Standard_R3_Hardline' }, 'player');
  g.tick(2);
  return hq;
}

describe('the Hardline base defence', () => {
  it('a force of 1500 of enemy ground value moving at a defended structure: the line goes 250 ahead of it, across the approach, and the walls stand', () => {
    const g = game();
    const hq = base(g);
    const foes = [0, 1, 2, 3].map(() => g.make('u2050.Ram', FOE, 900, HQ.y));
    expect(foes.reduce((s, f) => s + g.view.queries.calcCostToBuild(FOE, f.template), 0), 'the layout is worth the threshold').toBeGreaterThanOrEqual(1500);
    for (const f of foes) g.walk(f.id, HQ);
    expect(g.until(() => g.issued.some(press), 200), 'the rule presses Hardline').toBe(true);
    const order = g.issued.find(press)!;
    expect(order.objects).toEqual([hq.id]);
    const mid = { x: (order.pos!.x + order.to!.x) / 2, y: (order.pos!.y + order.to!.y) / 2 };
    expect(Math.hypot(mid.x - HQ.x, mid.y - HQ.y), 'the middle of the line sits 250 ahead of the base').toBeCloseTo(250, 6);
    expect(mid.x, 'toward the enemy, which stands east').toBeGreaterThan(HQ.x);
    expect(Math.hypot(order.to!.x - order.pos!.x, order.to!.y - order.pos!.y), 'the full 400').toBeCloseTo(400, 6);
    expect((order.to!.x - order.pos!.x) * (mid.x - HQ.x) + (order.to!.y - order.pos!.y) * (mid.y - HQ.y), 'across the approach, not along it').toBeCloseTo(0, 6);
    g.tick(30);
    expect(rejected(g), 'every press the AI makes is one the sim accepts').toEqual([]);
    expect(walls(g), 'the seven walls of the 400 line appear').toHaveLength(7);
  });

  it.each([
    { general: 'Hardlight', structure: 'Interceptor', shortfall: true, ahead: 210 },
    { general: 'Hardlight', structure: 'Interceptor', shortfall: false, ahead: 250 },
    { general: 'Hardlight', structure: 'RailBattery', shortfall: true, ahead: 250 },
    { general: 'Skyward', structure: 'Interceptor', shortfall: true, ahead: 250 },
  ])('$general defends $structure with power shortfall=$shortfall: the line goes $ahead ahead', ({ general, structure, shortfall, ahead }) => {
    const g = game();
    const hub = g.make('u2050.CommandHub', ME, HQ.x, 1500); // outside the approach scan
    g.world.services.economy.addPlayerUpgrade(ME, `u2050.Upgrade_General${general}`);
    // Give each general the same eligible power to isolate placement from card-ladder differences.
    g.world.services.economy.addScience(ME, 'u2050.Science_Hardline');
    const defended = g.make(`u2050.${structure}`, ME, HQ.x, HQ.y);
    if (!shortfall) g.make('u2050.FusionPlant', ME, HQ.x, 1800);
    const foes = [0, 1, 2, 3].map(() => g.make('u2050.Ram', FOE, 900, HQ.y));
    for (const f of foes) g.walk(f.id, HQ);
    expect(g.until(() => g.issued.some(press), 200), 'the rule presses Hardline').toBe(true);
    const p = g.view.players[ME]!;
    expect(p.energyProduction < p.energyConsumption, 'power shortfall at the press').toBe(shortfall);
    const order = g.issued.find(press)!;
    expect(order.objects).toEqual([hub.id]);
    const mid = { x: (order.pos!.x + order.to!.x) / 2, y: (order.pos!.y + order.to!.y) / 2 };
    expect(Math.hypot(mid.x - defended.pos.x, mid.y - defended.pos.y)).toBeCloseTo(ahead, 6);
    expect(mid.x).toBeGreaterThan(defended.pos.x);
    expect(Math.hypot(order.to!.x - order.pos!.x, order.to!.y - order.pos!.y)).toBeCloseTo(400, 6);
    g.tick(30);
    expect(rejected(g), 'the sim accepts the press').toEqual([]);
    expect(walls(g)).toHaveLength(7);
  });

  it('without the Hardline card the AI does not press, however strong the force and however long the power has been ready (a player could not)', () => {
    const g = game();
    g.make('u2050.CommandHub', ME, HQ.x, HQ.y); // no science bought
    g.tick(3000); // past the power's 90 s first reload: the module is ready all the same
    expect([...g.view.powers.modulesOf(ME, HARDLINE)].map((s) => s.isReady()), 'the module is ready without the card').toEqual([true]);
    const foes = [0, 1, 2, 3].map(() => g.make('u2050.Ram', FOE, 900, HQ.y));
    for (const f of foes) g.walk(f.id, HQ);
    g.tick(200);
    expect(g.issued.some(press)).toBe(false);
  });

  it('the same force moving away from the base does not press', () => {
    const g = game();
    base(g);
    const foes = [0, 1, 2, 3].map(() => g.make('u2050.Ram', FOE, 900, HQ.y));
    for (const f of foes) g.walk(f.id, { x: 1800, y: HQ.y });
    g.tick(200);
    expect(g.issued.some(press)).toBe(false);
  });

  it('enemy ground value that stops beyond 900 of the base does not press', () => {
    const g = game();
    base(g);
    const foes = [0, 1, 2, 3].map(() => g.make('u2050.Ram', FOE, 1300, HQ.y));
    for (const f of foes) g.walk(f.id, { x: HQ.x + 930, y: HQ.y }); // they stop 930 out, moving toward the base the whole way
    g.tick(200);
    expect(g.issued.some(press)).toBe(false);
  });

  it('a single Ram, under the threshold, does not press', () => {
    const g = game();
    base(g);
    const ram = g.make('u2050.Ram', FOE, 900, HQ.y);
    expect(g.view.queries.calcCostToBuild(FOE, ram.template), 'the layout is under the threshold').toBeLessThan(1500);
    g.walk(ram.id, HQ);
    g.tick(200);
    expect(g.issued.some(press)).toBe(false);
  });

  it('a line that would run off the map is not pressed (the verdict refuses it, so the AI never sends it)', () => {
    const g = game();
    base(g, 20);
    const foes = [0, 1, 2, 3].map(() => g.make('u2050.Ram', FOE, 900, 20));
    for (const f of foes) g.walk(f.id, { x: HQ.x, y: 20 });
    g.tick(200);
    expect(g.issued.some(press)).toBe(false);
    expect(rejected(g)).toEqual([]);
  });
});
