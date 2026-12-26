// The Bandit's tow missions (aiplayer/doctrine/salvage.ts, FI-6c-AI R5, docs/components/wreck-tow.md). Fixed layouts on the real 2050 rules, with the real Fray AI driven as the controller
// drives it (tapGame.ts). The first assertion of each positive test is that the rule gave its order; every order the AI gives must be one the sim accepts (no `commandRejected`).
import { describe, expect, it, vi } from 'vitest';
import type { Command, PlayerSetup, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { diffGraphs } from '../../src/persist/diff';
import { wreckOf } from '../../src/scrap';
import { loadU2050Files } from '../fixtures/u2050';
import { game, type G } from './tapGame';

const FRAY = 3;
const KILN = 2;
const CHOP = { x: 300, y: 1400 };

/** The Fray base: a finished Chop Shop, and an idle Bandit beside it. */
function base(): { g: G; bandit: SimObject } {
  const g = game(FRAY);
  g.make('u2050.ChopShop', FRAY, CHOP.x, CHOP.y);
  const bandit = g.make('u2050.Bandit', FRAY, 340, 1300);
  return { g, bandit };
}

/** A Kiln Ram killed where it stands: a vehicle wreck with scrap, `deadTemplate` a Ram. */
function wreckAt(g: G, x: number, y: number): SimObject {
  const ram = g.make('u2050.Ram', KILN, x, y);
  ram.slots.body?.kill();
  g.tick(2); // the death takes effect: the Ram is a wreck where it fell
  const w = g.world.objects().find((o) => o.template.id === 'u2050.Wreck' && Math.hypot(o.pos.x - x, o.pos.y - y) < 40);
  if (w === undefined) throw new Error('no wreck where the Ram fell');
  return w;
}

const towWreckOf = (id: number) => (c: Command): boolean => c.type === 'towWreck' && c.target === id;
const rejected = (g: G) => g.events.filter((e) => e.type === 'commandRejected');
const ruleEmits = (spy: { mock: { calls: unknown[][] } }, rule: string): boolean =>
  spy.mock.calls.some(([e]) => (e as { type: string; rule?: string }).type === 'aiRule' && (e as { rule?: string }).rule === rule);

describe('the Bandit rules (FI-6c-AI R5): salvage a wreck to the Chop Shop, rescue a disabled friend', () => {
  it('salvage: an idle Bandit hitches the vehicle wreck, drags it to the Chop Shop, and the yield breaks it up for scrap', () => {
    const { g, bandit } = base();
    const ram = wreckAt(g, 600, 1300);
    g.team(bandit);
    const teamOrder: Command = { type: 'attackMove', player: FRAY, objects: [bandit.id], to: { x: 350, y: 1300 } };
    g.ai.doctrine.abilities.noteOrder(teamOrder); // the team's order, remembered without giving it
    const backToTeam = (): boolean => g.issued.some((c) => c.type === 'attackMove' && c.objects[0] === bandit.id);
    expect(backToTeam(), 'nothing has sent the Bandit to its team order yet').toBe(false);
    const emit = vi.spyOn(g.ai, 'emit');
    const scrap0 = g.world.players[FRAY]?.scrap ?? 0;
    expect(g.until(() => g.issued.some(towWreckOf(ram.id)), 60), 'the rule sends the Bandit to the wreck').toBe(true);
    expect(g.until(() => ruleEmits(emit, 'banditSalvage'), 1500), 'the wreck is broken up at the Chop Shop').toBe(true);
    expect(g.world.get(ram.id), 'the wreck is gone').toBeUndefined();
    g.tick(5);
    expect(backToTeam(), 'the Bandit rejoins its team order after the mission').toBe(true);
    expect(g.world.players[FRAY]?.scrap ?? 0, 'the yield adds scrap').toBeGreaterThan(scrap0);
    expect(rejected(g)).toEqual([]);
  });

  it('a wreck the Tinker wall holds is left alone, and the same wreck unclaimed is taken', () => {
    const held = base();
    const wall = wreckAt(held.g, 600, 1300);
    wreckOf(wall)!.setDownBy = FRAY; // the mark a wall piece carries (scrap/index.ts)
    held.g.tick(600);
    expect(held.g.issued.some(towWreckOf(wall.id)), 'the wall piece is not taken').toBe(false);

    const free = base();
    const loose = wreckAt(free.g, 600, 1300);
    expect(free.g.until(() => free.g.issued.some(towWreckOf(loose.id)), 60), 'unclaimed, it is taken').toBe(true);
  });

  it('a wreck under an armed enemy is left alone; the same wreck with the enemy gone is taken', () => {
    const covered = base();
    const under = wreckAt(covered.g, 600, 1300);
    covered.g.make('u2050.Ram', KILN, 650, 1300);
    covered.g.tick(600);
    expect(covered.g.issued.some(towWreckOf(under.id)), 'no tow under the gun').toBe(false);

    const clear = base();
    const open = wreckAt(clear.g, 600, 1300);
    clear.g.make('u2050.Ram', KILN, 1500, 1300); // out of the gun's reach of the wreck
    expect(clear.g.until(() => clear.g.issued.some(towWreckOf(open.id)), 60), 'with the enemy away, it is taken').toBe(true);
  });

  it('rescue: a disabled own vehicle beside an armed enemy is dragged to the Chop Shop and let go there', () => {
    const { g } = base();
    const rattler = g.make('u2050.Rattler', FRAY, 500, 1300);
    rattler.slots.body!.maxHealth = 100000;
    rattler.slots.body!.health = 100000;
    g.world.setDisabled(rattler, 'emp', true);
    g.make('u2050.Ram', KILN, 560, 1300);
    const emit = vi.spyOn(g.ai, 'emit');
    const from = Math.hypot(rattler.pos.x - CHOP.x, rattler.pos.y - CHOP.y);
    expect(g.until(() => g.issued.some(towWreckOf(rattler.id)), 60), 'the rule hitches the disabled vehicle').toBe(true);
    expect(g.until(() => ruleEmits(emit, 'banditRescue'), 1500), 'it is let go at the Chop Shop').toBe(true);
    expect(Math.hypot(rattler.pos.x - CHOP.x, rattler.pos.y - CHOP.y), 'it was dragged toward the Chop Shop').toBeLessThan(from);
    expect(rejected(g)).toEqual([]);
  });

  it('with nothing to take it gives no tow order and draws as much from the random stream as the same game without a Bandit', () => {
    const drawn = (withBandit: boolean): { draws: number; issued: Command[] } => {
      const g = game(FRAY);
      g.make('u2050.ChopShop', FRAY, CHOP.x, CHOP.y);
      if (withBandit) g.make('u2050.Bandit', FRAY, 340, 1300);
      const before = g.draws();
      g.tick(300);
      return { draws: g.draws() - before, issued: g.issued };
    };
    const a = drawn(true);
    expect(a.issued.filter((c) => c.type === 'towWreck' || c.type === 'releaseWreck')).toEqual([]);
    expect(a.draws).toBe(drawn(false).draws);
  });
});

/** The Fray base of the checkpoint test, with the real controller attached (so its doctrine is in the checkpoint): a Chop Shop, a Bandit, and a wreck 300 east of it. */
function buildWorld(): World {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(2400, 2400, 0);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(FRAY, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  make('u2050.ChopShop', FRAY, CHOP.x, CHOP.y);
  make('u2050.Bandit', FRAY, 340, 1300);
  make('u2050.Ram', KILN, 600, 1300).slots.body?.kill();
  return world;
}

describe('the Bandit tow in flight can be checkpointed (risky-tier save check)', () => {
  it('a checkpoint taken while the Bandit is hitched restores to the same hashes, and both worlds agree for 600 ticks after', () => {
    const a = buildWorld();
    const bandit = (w: World): SimObject => w.objects().find((o) => o.template.id === 'u2050.Bandit') as SimObject;
    const hitched = (w: World): boolean => ((bandit(w).components.find((c) => c.type === 'wreckTow') as unknown as { hitched: number }).hitched ?? 0) !== 0;
    let atTick = -1;
    for (let i = 0; i < 1500 && atTick < 0; i++) {
      a.step();
      if (hitched(a)) atTick = a.tick;
    }
    expect(atTick, 'the Bandit hitches the wreck').toBeGreaterThanOrEqual(0);
    expect(aiControllerOf(createReadonlyView(a), FRAY)?.doctrine.abilities.openMissions().some((m) => m.pass === 'salvage')).toBe(true);

    const cp = a.checkpoint();
    const t = buildWorld();
    t.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    const hex = (n: number): string => (n >>> 0).toString(16);
    expect(hex(t.hash()), 'world hash after the restore').toBe(hex(a.hash()));
    expect(hex(t.controllersHash()), 'controllers hash after the restore').toBe(hex(a.controllersHash()));
    for (let i = 0; i < 600; i++) {
      a.step();
      t.step();
      expect(hex(t.hash()), `world hash ${i + 1} ticks on`).toBe(hex(a.hash()));
      expect(hex(t.controllersHash()), `controllers hash ${i + 1} ticks on`).toBe(hex(a.controllersHash()));
    }
    const ca = a.checkpoint();
    const cb = t.checkpoint();
    expect(diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals)).toBeNull();
  }, 300_000);
});
