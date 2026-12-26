// The tech buildings (docs/components/tech-buildings.md; vectors tests/vectors/tech.json), with the stock blocks of the Oil Derrick, Refinery and Reinforcement Pad.
// Mutation 16 (the derrick pays before it is captured) is TB1.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { hasCondition } from '../../src/core/status';
import { costChangesOf, periodicSpawnOf } from '../../src/tech';
import vectors from '../vectors/tech.json';
import { m6bBWorld } from '../fixtures/m6bBWorld';
import type { M6bWorld } from '../fixtures/m6bWorld';

const KILL = { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null } as const;
const money = (w: M6bWorld, p: number): number => w.world.players[p]?.money ?? 0;

function capture(w: M6bWorld, o: SimObject, player: number): void {
  w.world.changeOwner(o, player, 'capture');
}

describe('autoDeposit', () => {
  it('TB1 (mutation 16) a neutral derrick pays nobody; capture after the first period pays the bonus at once; then the amount every period, exactly', () => {
    const w = m6bBWorld();
    const d = w.spawn('fx.B.OilDerrick', 0, 500, 500);
    w.step(vectors.derrick.periodTicks + 40);
    expect(money(w, 1)).toBe(5000);
    expect(money(w, 2)).toBe(5000);
    const at = w.world.tick;
    capture(w, d, 1);
    expect(money(w, 1)).toBe(5000 + vectors.derrick.bonus);
    w.step(vectors.derrick.periodTicks - 1);
    expect(w.world.tick).toBe(at + vectors.derrick.periodTicks - 1);
    expect(money(w, 1)).toBe(5000 + vectors.derrick.bonus);
    w.step(1);
    expect(money(w, 1)).toBe(5000 + vectors.derrick.bonus + vectors.derrick.amount);
    w.step(vectors.derrick.periodTicks);
    expect(money(w, 1)).toBe(5000 + vectors.derrick.bonus + 2 * vectors.derrick.amount);
  });

  it('TB2 a derrick taken before its first period has run out pays no capture bonus (EA arms the bonus at the first period), and the bonus is paid once', () => {
    const w = m6bBWorld();
    const d = w.spawn('fx.B.OilDerrick', 0, 500, 500);
    w.step(100);
    capture(w, d, 1);
    expect(money(w, 1)).toBe(5000); // flag not armed yet
    w.step(vectors.derrick.periodTicks + 1); // the first deposit tick passes: now the flag is armed and the first deposit is paid
    expect(money(w, 1)).toBe(5000 + vectors.derrick.amount);
    capture(w, d, 2); // the next capture pays the bonus
    expect(money(w, 2)).toBe(5000 + vectors.derrick.bonus);
    capture(w, d, 1);
    expect(money(w, 1)).toBe(5000 + vectors.derrick.amount); // once only
  });

  it('TB3 the owner\'s Supply Lines upgrade adds 20 to each deposit', () => {
    const w = m6bBWorld();
    const d = w.spawn('fx.B.OilDerrick', 0, 500, 500);
    w.step(vectors.derrick.periodTicks + 5);
    capture(w, d, 1);
    const base = money(w, 1);
    w.world.services.economy.addPlayerUpgrade(1, 'fx.B.UpgradeSupplyLines');
    w.step(vectors.derrick.periodTicks);
    expect(money(w, 1)).toBe(base + vectors.derrick.amount + vectors.derrick.boost);
  });

  it('TB4 a derrick that dies goes back to the neutral player and its captured condition clears', () => {
    const w = m6bBWorld();
    const d = w.spawn('fx.B.OilDerrick', 0, 500, 500);
    w.step(5);
    expect(hasCondition(d.conditions, 'captured')).toBe(false);
    capture(w, d, 1);
    w.step(2);
    expect(hasCondition(d.conditions, 'captured')).toBe(true);
    w.world.kill(d.id, KILL);
    expect(d.owner).toBe(0);
    expect(hasCondition(d.conditions, 'captured')).toBe(false);
  });
});

describe('upgrade.costModifier', () => {
  it('TB5 the refinery makes its owner\'s vehicles 10% cheaper (800 -> 720), moves with a capture, goes when it dies, and two do not stack', () => {
    const w = m6bBWorld();
    const tank = w.world.content.template('fx.Tank')!;
    const eco = w.world.services.economy;
    expect(eco.calcCostToBuild(1, tank)).toBe(800);
    const r = w.spawn('fx.B.Refinery', 1, 500, 500);
    expect(eco.calcCostToBuild(1, tank)).toBe(vectors.refinery.tankCost);
    expect(eco.calcCostToBuild(2, tank)).toBe(800);
    const ranger = w.world.content.template('fx.Ranger')!;
    expect(eco.calcCostToBuild(1, ranger)).toBe(225); // the effect is for vehicles
    capture(w, r, 2);
    expect(eco.calcCostToBuild(1, tank)).toBe(800);
    expect(eco.calcCostToBuild(2, tank)).toBe(vectors.refinery.tankCost);
    const r2 = w.spawn('fx.B.Refinery', 2, 600, 600);
    expect(eco.calcCostToBuild(2, tank)).toBe(vectors.refinery.tankCost); // not 648
    expect(costChangesOf(w.world, 2)).toHaveLength(1);
    expect(costChangesOf(w.world, 2)[0]?.ref).toBe(2);
    w.world.kill(r.id, KILL);
    expect(eco.calcCostToBuild(2, tank)).toBe(vectors.refinery.tankCost); // one is left
    w.world.kill(r2.id, KILL);
    expect(eco.calcCostToBuild(2, tank)).toBe(800);
  });
});

describe('periodicSpawn', () => {
  it('TB6 a faction-triggered pad waits to be owned, starts its 3,600-tick timer at the first update after the capture, and runs the OCL of its owner\'s side at the nearest map edge', () => {
    const w = m6bBWorld();
    const pad = w.spawn('fx.B.Pad', 0, 300, 500);
    const seen: { ocl: string; tick: number; x: number; y: number }[] = [];
    const watch = (n: number): void => {
      for (let i = 0; i < n; i++) for (const e of w.step(1)) if (e.type === 'oclRequested') seen.push({ ocl: e.ocl, tick: e.tick, x: e.pos.x, y: e.pos.y });
    };
    watch(vectors.pad.periodTicks + 50);
    expect(seen).toEqual([]); // neutral: nothing
    capture(w, pad, 1);
    const at = w.world.tick;
    watch(vectors.pad.periodTicks + 10);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.ocl).toBe('fx.B.OclPadUsa');
    expect(seen[0]?.tick).toBe(at + 1 + vectors.pad.periodTicks);
    expect(seen[0]?.x).toBe(0); // left edge: 300 away, bottom edge 500
    expect(seen[0]?.y).toBe(500);
    capture(w, pad, 2); // another side's pad ... the colour changed: the timer starts over and the other list is used
    seen.length = 0;
    watch(vectors.pad.periodTicks + 10);
    expect(seen.map((s) => s.ocl)).toEqual(['fx.B.OclPadChina']);
  });

  it('TB6b the list is run with the building\'s own position as its target (EA OCLUpdate.cpp 189-217), so a DeliverPayload pad sends its aircraft to the pad and not to the map edge', () => {
    const w = m6bBWorld();
    const pad = w.spawn('fx.B.Pad', 1, 300, 500);
    const runs: { pos: { x: number; y: number }; secondary?: { x: number; y: number } }[] = [];
    const ocl = w.world.services.ocl;
    const run = ocl.run.bind(ocl);
    ocl.run = (id, ctx) => {
      runs.push({ pos: { x: ctx.pos.x, y: ctx.pos.y }, ...(ctx.secondary === undefined ? {} : { secondary: { x: ctx.secondary.x, y: ctx.secondary.y } }) });
      return run(id, ctx);
    };
    w.step(vectors.pad.periodTicks + 10);
    expect(pad.owner).toBe(1);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.pos).toEqual({ x: 0, y: 500 }); // the creation point is the nearest edge
    expect(runs[0]?.secondary).toEqual({ x: 300, y: 500 }); // the target is the pad
  });

  it('TB7 a plain spawner (the Supply Drop Zone) spends its first period starting the timer and spawns every 3,600 ticks after', () => {
    const w = m6bBWorld();
    const zone = w.spawn('fx.B.DropZone', 1, 900, 500);
    const ticks: number[] = [];
    for (let i = 0; i < 3 * vectors.pad.periodTicks + 20; i++) for (const e of w.step(1)) if (e.type === 'oclRequested') ticks.push(e.tick);
    expect(ticks).toEqual([vectors.pad.periodTicks + 1, 2 * vectors.pad.periodTicks + 1, 3 * vectors.pad.periodTicks + 1]);
    expect(periodicSpawnOf(zone)).toBeDefined();
  });
});
