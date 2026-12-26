// "No rush" (game setup, `SimConfig.noRushTicks`): the gate every command a skirmish AI gives passes (aiplayer/noRush.ts), on the committed 2050 ruleset with the real engine parts. The AI is
// the real `AiPlayer`, driven by hand as in tests/u2050/aiOwnActions.test.ts; its commands are captured, not applied. The matches that play a whole window (an AI that would have
// attacked early stays home, the units still shoot an enemy in its base, powers wait) are tools/content/tests/noRush.scenario.test.ts.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx } from '../../src';
import { createReadonlyView } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { registerQuietGate } from '../../src/combat/quietOpening';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const WINDOW = 200;
/** The AI's base: a circle of 60 around (100, 100), so its own ground reaches 210 from there. */
const HOME = { x: 100, y: 100 };

function game(noRushTicks?: number) {
  const w = u2050World(1, undefined, 1000, noRushTicks);
  const ai = new AiPlayer(KILN, 'normal', def({ faction: 'u2050.FactionKiln' }));
  const view = createReadonlyView(w.world);
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); }, emit: () => {} });
  for (const p of [ARGENT, KILN]) (w.world.players[p] as { type: string }).type = 'computer';
  registerQuietGate(w.world.players, KILN, ai.noRush); // what the controller factory does in a game
  ai.w = view;
  ai.base.center = { ...HOME };
  ai.base.radius = 60;
  const refresh = (): void => {
    ai.ctx = ctx();
    (ai as unknown as { scan(): void }).scan();
  };
  refresh();
  return {
    ...w, ai, issued,
    /** Gives the command as a script would, after refreshing the AI's view of the tick; the commands that went out. */
    give(c: Command): Command[] {
      refresh();
      const before = issued.length;
      ai.issue(c);
      return issued.slice(before);
    },
    refresh,
  };
}

describe('the gate, inside the window', () => {
  it('holds a hunt, at any spot, and lets it out once the window is over', () => {
    const g = game(WINDOW);
    const unit = g.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    const hunt: Command = { type: 'hunt', player: KILN, objects: [unit.id] };
    expect(g.give(hunt)).toEqual([]);
    expect(g.give({ type: 'commandButtonHunt', player: KILN, objects: [unit.id], button: 'u2050.Command_Whatever' })).toEqual([]);
    g.run(WINDOW - g.world.tick - 1); // the last tick of the window: tick WINDOW - 1 is still inside it
    expect(g.world.tick).toBe(WINDOW - 1);
    expect(g.give(hunt)).toEqual([]);
    g.run(1);
    expect(g.give(hunt)).toEqual([hunt]);
  });

  it('holds an order aimed outside its own ground (attack-move, attack, move, a power at a spot) and lets one at home out', () => {
    const g = game(WINDOW);
    const unit = g.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    const farEnemy = g.make('u2050.Sabre', ARGENT, 800, 800);
    const nearEnemy = g.make('u2050.Sabre', ARGENT, HOME.x + 150, HOME.y); // inside the base circle plus its margin
    const objects = [unit.id];
    // held
    expect(g.give({ type: 'attackMove', player: KILN, objects, to: { x: 800, y: 800 } })).toEqual([]);
    expect(g.give({ type: 'move', player: KILN, objects, to: { x: 800, y: 800 } })).toEqual([]);
    expect(g.give({ type: 'attackObject', player: KILN, objects, target: farEnemy.id })).toEqual([]);
    expect(g.give({ type: 'specialPower', player: KILN, objects, power: 'u2050.Power_DeepBore', pos: { x: 800, y: 800 }, to: { x: 800, y: 1000 } })).toEqual([]);
    expect(g.give({ type: 'specialPower', player: KILN, objects, power: 'u2050.Power_DeepBore', target: farEnemy.id })).toEqual([]);
    expect(g.give({ type: 'guardArea', player: KILN, objects, area: 'NoSuchArea' })).toEqual([]); // an area that cannot be placed is not home
    expect(g.give({ type: 'enterAndCollide', player: KILN, objects, target: farEnemy.id, kind: 'latch' })).toEqual([]); // a Tick's latch outside the own ground blows it up there (FI-6c-AI G)
    // let out: at home, whoever is there
    const home: Command[] = [
      { type: 'attackMove', player: KILN, objects, to: { x: 120, y: 120 } },
      { type: 'move', player: KILN, objects, to: { x: HOME.x, y: HOME.y } },
      { type: 'attackObject', player: KILN, objects, target: nearEnemy.id },
      { type: 'enterAndCollide', player: KILN, objects, target: nearEnemy.id, kind: 'latch' },
      { type: 'specialPower', player: KILN, objects, power: 'u2050.Power_DeepBore', pos: { x: HOME.x + 100, y: HOME.y }, to: { x: HOME.x + 100, y: HOME.y + 300 } },
    ];
    for (const c of home) expect(g.give(c)).toEqual([c]);
  });

  it('lets through what is no order to units, and a power that takes no aim', () => {
    const g = game(WINDOW);
    const factory = g.make('u2050.AssemblyPlant', KILN, HOME.x, HOME.y);
    for (const c of [
      { type: 'train', player: KILN, objects: [factory.id], template: 'u2050.Sabre' },
      { type: 'upgrade', player: KILN, objects: [factory.id], upgrade: 'u2050.Upgrade_RailRotors' },
      { type: 'purchaseScience', player: KILN, science: 'u2050.Science_Pyre' },
      { type: 'specialPower', player: KILN, objects: [factory.id], power: 'u2050.Power_DeepBore' },
      { type: 'stop', player: KILN, objects: [factory.id] },
    ] as Command[]) expect(g.give(c)).toEqual([c]);
  });

  it('own ground reaches the margin past a structure of the AI that stands away from the base (an expansion)', () => {
    const g = game(WINDOW);
    const unit = g.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    g.make('u2050.DrillYard', KILN, 700, 700);
    const near = { type: 'attackMove', player: KILN, objects: [unit.id], to: { x: 700 + 100, y: 700 } } as Command;
    const far = { type: 'attackMove', player: KILN, objects: [unit.id], to: { x: 700 + 300, y: 700 } } as Command;
    expect(g.give(near)).toEqual([near]);
    expect(g.give(far)).toEqual([]);
  });
});

describe('the gate, with no window', () => {
  it('lets every order out: a game that sets no No rush plays as before', () => {
    const g = game();
    const unit = g.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    for (const c of [
      { type: 'hunt', player: KILN, objects: [unit.id] },
      { type: 'attackMove', player: KILN, objects: [unit.id], to: { x: 800, y: 800 } },
      { type: 'specialPower', player: KILN, objects: [unit.id], power: 'u2050.Power_DeepBore', pos: { x: 800, y: 800 }, to: { x: 800, y: 1000 } },
    ] as Command[]) expect(g.give(c)).toEqual([c]);
    expect(g.world.noRushTicks).toBeNull();
    expect(g.ai.noRush.held).toEqual([]);
  });
});

describe('held orders', () => {
  it('are given when the window ends, to the units still alive that have no newer order', () => {
    const g = game(WINDOW);
    const a = g.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    const b = g.make('u2050.Sabre', KILN, HOME.x + 10, HOME.y);
    const c = g.make('u2050.Sabre', KILN, HOME.x + 20, HOME.y);
    const d = g.make('u2050.Sabre', KILN, HOME.x + 30, HOME.y);
    expect(g.give({ type: 'hunt', player: KILN, objects: [a.id, b.id, c.id] })).toEqual([]);
    expect(g.give({ type: 'attackMove', player: KILN, objects: [d.id], to: { x: 800, y: 800 } })).toEqual([]);
    // b is given a newer order at home; c is lost
    const stop: Command = { type: 'stop', player: KILN, objects: [b.id] };
    expect(g.give(stop)).toEqual([stop]);
    g.world.destroy(c.id);
    g.run(WINDOW - g.world.tick - 1);
    g.refresh();
    g.ai.noRush.release();
    expect(g.issued.filter((x) => x.type === 'hunt')).toEqual([]); // still inside the window
    g.run(1);
    g.refresh();
    const before = g.issued.length;
    g.ai.noRush.release();
    const given = g.issued.slice(before);
    expect(given).toEqual([
      { type: 'hunt', player: KILN, objects: [a.id] },
      { type: 'attackMove', player: KILN, objects: [d.id], to: { x: 800, y: 800 } },
    ]);
    expect(g.ai.noRush.held).toEqual([]);
    // and only once
    const again = g.issued.length;
    g.ai.noRush.release();
    expect(g.issued).toHaveLength(again);
  });

  it('a power held in the window is dropped, not kept: the script that fired it asks again', () => {
    const g = game(WINDOW);
    const o = g.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    expect(g.give({ type: 'specialPower', player: KILN, objects: [o.id], power: 'u2050.Power_DeepBore', pos: { x: 800, y: 800 }, to: { x: 800, y: 1000 } })).toEqual([]);
    expect(g.ai.noRush.held).toEqual([]);
  });

  it('are part of the AI\'s hash while they wait', () => {
    const g = game(WINDOW);
    const o = g.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    g.world.addController(g.ai);
    const empty = g.world.controllersHash();
    expect(g.world.controllersHash()).toBe(empty);
    g.give({ type: 'hunt', player: KILN, objects: [o.id] });
    expect(g.ai.noRush.held).toHaveLength(1);
    expect(g.world.controllersHash()).not.toBe(empty);
  });
});

describe('the quiet opening: no auto-targeting outside the own ground', () => {
  const sees = (g: ReturnType<typeof game>, seeker: { id: number }, range: number): number | null => {
    const obj = g.world.get(seeker.id);
    return obj === undefined ? null : (g.world.services.combat.targeting.find(obj, range)?.id ?? null);
  };

  it('a computer unit picks no enemy standing outside its own ground in the window, and picks it once the window is over', () => {
    const g = game(WINDOW);
    const seeker = g.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    const far = g.make('u2050.Sabre', ARGENT, HOME.x + 280, HOME.y); // 280 off: outside the 210 of the base circle plus its margin, inside the range asked for
    g.run(1);
    expect(sees(g, seeker, 400)).toBeNull();
    g.run(WINDOW - g.world.tick); // the window is over
    expect(g.world.tick).toBe(WINDOW);
    expect(sees(g, seeker, 400)).toBe(far.id);
  });

  it('an enemy on its own ground is still answered in the window', () => {
    const g = game(WINDOW);
    const seeker = g.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    const near = g.make('u2050.Sabre', ARGENT, HOME.x + 150, HOME.y);
    g.run(1);
    expect(g.world.tick).toBeLessThan(WINDOW);
    expect(sees(g, seeker, 400)).toBe(near.id);
  });

  it('an enemy that stands by one of its structures (an expansion) is answered, and the person\'s unit outside its ground is too', () => {
    const g = game(WINDOW);
    g.make('u2050.AssemblyPlant', KILN, 900, 900);
    const seeker = g.make('u2050.Sabre', KILN, 850, 900);
    const atExpansion = g.make('u2050.Sabre', ARGENT, 950, 900);
    g.run(1);
    g.refresh(); // the AI's view of its own structures
    expect(sees(g, seeker, 400)).toBe(atExpansion.id);
    const g2 = game(WINDOW);
    const s2 = g2.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    const person = g2.make('u2050.Sabre', ARGENT, HOME.x + 280, HOME.y);
    (g2.world.players[ARGENT] as { type: string }).type = 'human';
    g2.run(1);
    expect(sees(g2, s2, 400)).toBe(person.id);
  });

  it('a world with no window is not touched', () => {
    const g = game();
    const seeker = g.make('u2050.Sabre', KILN, HOME.x, HOME.y);
    const far = g.make('u2050.Sabre', ARGENT, HOME.x + 280, HOME.y);
    g.run(1);
    expect(sees(g, seeker, 400)).toBe(far.id);
  });
});

describe('the setting', () => {
  it('is a positive integer of ticks; a world without it says null', () => {
    expect(() => u2050World(1, undefined, 300, 0)).toThrow(/noRushTicks must be a positive integer/);
    expect(() => u2050World(1, undefined, 300, 1.5)).toThrow(RangeError);
    expect(u2050World(1, undefined, 300, 5400).world.noRushTicks).toBe(5400);
    expect(u2050World(1).world.noRushTicks).toBeNull();
  });

  it('is in the world hash only when set, and by its value', () => {
    const off = u2050World(1).world.hash();
    expect(u2050World(1).world.hash()).toBe(off);
    const three = u2050World(1, undefined, 300, 5400).world.hash();
    expect(three).not.toBe(off);
    expect(u2050World(1, undefined, 300, 5400).world.hash()).toBe(three);
    expect(u2050World(1, undefined, 300, 1800).world.hash()).not.toBe(three);
  });
});
