// Argent's Hush goes with the army (aiplayer/doctrine/hushForward.ts, docs/components/silence.md): the Hush stands level with the army's front, where its 200 pulse reaches what the army is fighting,
// and the pulse rule (hush.ts) then presses. The AI is the real Argent controller with the `abilities` doctrine (player 1, no money, so it builds nothing); the Hub is at (300,300), the army of
// four Sabres at (1200,300), 900 from it. Fixed layouts, hard-coded expected values.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import type { HushForwardPass } from '../../src/aiplayer/doctrine/hushForward';
import { pool } from '../../src/map/synthetic';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files } from '../fixtures/u2050';

const ME = 1;
const FOE = 2;
const PULSE = 'u2050.Ability_HushPulse';
/** Ticks after which the pulse is ready (its reload is 60 s, and the first press is ready that long after the Hush appears). */
const READY = 1850;

interface Game { world: World; events: SimEvent[]; make(template: string, owner: number, x: number, y: number): SimObject; run(n: number): void }

function build(map = flat(200, 160, 0)): { world: World; make: Game['make'] } {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(ME, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  return {
    world,
    make(template, owner, x, y) {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    },
  };
}

function game(map?: Parameters<typeof build>[0]): Game {
  const { world, make } = build(map);
  const events: SimEvent[] = [];
  return {
    world,
    events,
    make,
    run(n) {
      for (let i = 0; i < n; i++) events.push(...world.step().events);
    },
  };
}

/** The Hub, a Hush beside it and four Sabres standing at (1200,300): 900 from the Hub. `armyX` moves the army (a home army stands inside 300 of the Hub). */
function layout(armyX = 1200): { g: Game; hush: SimObject; sabres: SimObject[] } {
  const g = game();
  g.make('u2050.CommandHub', ME, 300, 300);
  const hush = g.make('u2050.Hush', ME, 320, 320);
  const sabres = [[-10, -10], [10, -10], [-10, 10], [10, 10]].map(([dx, dy]) => g.make('u2050.Sabre', ME, armyX + dx!, 300 + dy!));
  return { g, hush, sabres };
}

const rules = (g: Game): SimEvent[] => g.events.filter((e) => e.type === 'aiRule' && (e as { rule?: string }).rule === 'hushForward');
const rejected = (g: Game): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const pulses = (g: Game): SimEvent[] => g.events.filter((e) => e.type === 'specialPowerFired' && (e as { power?: string }).power === PULSE);
const held = (g: Game, id: number): boolean => aiControllerOf(createReadonlyView(g.world), ME)?.doctrine.abilities.passes.some((p) => p.holds(id)) === true;
const sentOf = (g: Game, id: number): { x: number; y: number } | undefined => (aiControllerOf(createReadonlyView(g.world), ME)?.doctrine.abilities.passes.find((p) => p.name === 'hushForward') as { sent: Map<number, { x: number; y: number }> } | undefined)?.sent.get(id);
const dist = (o: SimObject, x: number, y: number): number => Math.hypot(o.pos.x - x, o.pos.y - y);

describe('the Hush rule: go with the army, level with its front, and pulse what it fights', () => {
  it('a Hush at home with an army 900 out walks to the army, stops level with its front, and presses the pulse on the enemy ability holders the army meets', () => {
    const { g, hush, sabres } = layout();
    g.run(30);
    expect(held(g, hush.id), 'the Hush is the pass\'s, so no team order moves it').toBe(true);
    g.run(READY);
    expect(dist(hush, 1200, 300), 'at the army, not at home').toBeLessThan(80);
    g.make('u2050.Static', FOE, 1380, 300); // an aura source and an ability holder, 180 and 185 past the army: both within 200 of the Hush
    g.make('u2050.Vesper', FOE, 1380, 340);
    for (let i = 0; i < 12 && pulses(g).length === 0; i++) g.run(15); // the Sabres kill the Static in about 200 ticks: the press comes at the first scan
    expect(pulses(g), 'the pulse is pressed on them').toHaveLength(1);
    expect(rejected(g)).toEqual([]);
    expect(hush.pos.x, 'level with the front, never ahead of it').toBeLessThanOrEqual(Math.max(...sabres.map((s) => s.pos.x)) + 1);
    expect(rules(g).length, 'told once per order, and not every scan').toBeLessThan(20);
    expect(rules(g)).not.toHaveLength(0);
  });

  it('with the army at home (inside 300 of the Hub) the Hush stays where it is and is never ordered', () => {
    const { g, hush } = layout(450);
    g.run(400);
    expect(dist(hush, 320, 320)).toBeLessThan(5);
    expect(rules(g)).toEqual([]);
  });

  it('with no army out at all (the Hush and the Hub, nothing armed away from the base) the Hush stays where it is, is never ordered, and is still the pass\'s', () => {
    const g = game();
    g.make('u2050.CommandHub', ME, 300, 300);
    const hush = g.make('u2050.Hush', ME, 320, 320);
    g.make('u2050.Static', FOE, 1900, 300); // an enemy ability holder far away: with no army there is nothing it is fighting
    g.run(400);
    expect(dist(hush, 320, 320)).toBeLessThan(5);
    expect(rules(g)).toEqual([]);
    expect(sentOf(g, hush.id), 'no place was ever sent').toBeUndefined();
    expect(held(g, hush.id), 'it stays reserved from team orders').toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('when the enemy\'s guns near the army are worth more than twice the army, the Hush is held at the base edge (300 from the Hub) and does not follow it in', () => {
    const { g, hush } = layout();
    for (let i = 0; i < 10; i++) g.make('u2050.Sabre', FOE, 1450 + 10 * i, 300 + 10 * i); // ten enemy Sabres 250 to 350 past the four: 10 x 1,050 against 2 x 4 x 1,050 is over the line
    g.run(300); // the first scan sends the Hush; the fight has hardly begun
    const sent = sentOf(g, hush.id);
    expect(sent, 'the Hush was ordered').toBeDefined();
    expect(Math.hypot(sent!.x - 600, sent!.y - 300), 'to the base edge on the line to the army (300 out from the Hub), not to the army').toBeLessThan(20);
    expect(rejected(g)).toEqual([]);
  });

  it('keeps the Hush moving when its route clips water and retargets once it is back on dry ground', () => {
    const g = game(pool({ cells: [200, 180], base: 0, height: 10, polygon: [[1101, 1351], [1271, 1351], [1271, 1481], [1101, 1481]] }));
    g.make('u2050.CommandHub', ME, 1800, 900);
    const hush = g.make('u2050.Hush', ME, 1333, 1465);
    g.make('u2050.Sabre', ME, 1120, 1500);
    g.make('u2050.Sabre', ME, 1360, 1500);
    const view = createReadonlyView(g.world);
    const pass = aiControllerOf(view, ME)?.doctrine.abilities.passes.find((p) => p.name === 'hushForward') as HushForwardPass;
    const onGround = (): boolean => view.queries.reachable(hush.pos, hush.pos, ['ground']);

    g.run(87);
    expect(hush.pathLayer).toBe(0);
    expect(hush.slots.locomotion?.state()).toBe('moving');
    expect(onGround(), 'the moving Hush is clipping the pool edge').toBe(false);
    expect(pass.sent.get(hush.id)).toEqual({ x: 1240, y: 1500 });
    expect(pass.sentTick.get(hush.id)).toBe(13);
    g.make('u2050.Sabre', ME, 1000, 1500); // the army centre moves 80 units, enough to retarget at tick 88
    g.run(1);
    expect(rules(g).map((e) => e.tick), 'no retarget while the ground cell is invalid').toEqual([13]);
    expect(pass.sent.get(hush.id)).toEqual({ x: 1240, y: 1500 });
    expect(pass.sentTick.get(hush.id)).toBe(13);
    expect(hush.slots.locomotion?.state()).toBe('moving');

    let dryBeforeOrder = false;
    while (g.world.tick < 240 && rules(g).length === 1) {
      dryBeforeOrder = onGround();
      g.run(1);
    }
    expect(rules(g)).toHaveLength(2);
    expect(dryBeforeOrder, 'the first retarget starts from dry ground').toBe(true);
    const target = pass.sent.get(hush.id)!;
    expect(Math.round(target.x)).toBe(1163);
    expect(Math.round(target.y)).toBe(1497);
    g.run(240 - g.world.tick);
    expect(dist(hush, 1163, 1497), 'the Hush reaches the new army centre').toBeLessThan(15);
    expect(onGround()).toBe(true);
  });

  it('with the enemy holders out of the army\'s reach the Hush stands at the army\'s middle and does not run ahead to them', () => {
    const { g, hush } = layout();
    g.run(30);
    g.make('u2050.Static', FOE, 1900, 300); // 700 past the army: not what it is fighting
    g.make('u2050.Vesper', FOE, 1920, 340);
    g.run(700);
    expect(dist(hush, 1200, 300), 'at the army\'s middle').toBeLessThan(80);
    expect(pulses(g)).toHaveLength(0);
  });
});

describe('the press of a Hush the pass holds passes only the pass\'s own reservation', () => {
  // Abilities.give (doctrine/abilities.ts) lets the press of a held Hush through `screen()` whole, not only past the pass: `screen()` also reserves units for Tap and flush missions
  // (a unit with a `tap` component), the wreck tow (`wreckTow`), the Mesh refill (`meshReload`, air) and a medevac boarding (infantry). Before the pass the press met all of them; the question is
  // whether a Hush can be under one. It cannot: each of those five picks its units by a component or a kind the Hush does not have, so the pass is the only reservation it can be under.
  it('the Hush has no tap, wreck tow or mesh reload component, is not infantry and not air, and the pass holds it', () => {
    const { g, hush } = layout();
    g.run(30);
    expect(held(g, hush.id), 'the pass holds it').toBe(true);
    const types = hush.template.components.map((c) => c.type);
    for (const type of ['tap', 'wreckTow', 'meshReload']) expect(types, `no ${type} component`).not.toContain(type);
    expect(hush.template.kinds, 'not infantry (a medevac rider is)').not.toContain('infantry');
    expect(hush.layer, 'not air (a Mesh refill unit is)').not.toBe('air');
    // and the pass is the only one of the seam's passes that holds it
    const passes = aiControllerOf(createReadonlyView(g.world), ME)?.doctrine.abilities.passes ?? [];
    expect(passes.filter((p) => p.holds(hush.id)).map((p) => p.name)).toEqual(['hushForward']);
  });
});

describe('the Hush rule is saved', () => {
  const hex = (n: number): string => (n >>> 0).toString(16);
  const lay = (): World => {
    const b = build();
    b.make('u2050.CommandHub', ME, 300, 300);
    b.make('u2050.Hush', ME, 320, 320);
    for (const [dx, dy] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) b.make('u2050.Sabre', ME, 1200 + dx!, 300 + dy!);
    return b.world;
  };
  interface PassState { sent: Map<number, { x: number; y: number }>; sentTick: Map<number, number>; anchor: number | null }
  const passOf = (w: World): PassState => aiControllerOf(createReadonlyView(w), ME)?.doctrine.abilities.passes.find((p) => p.name === 'hushForward') as never;
  /** The pass's remembered state as text; a field a load left unset (a break) reads as `undefined` rather than throwing. */
  const stateOf = (w: World): string => {
    const p = passOf(w) as Partial<PassState>;
    return JSON.stringify({ sent: [...(p.sent ?? [])], sentTick: [...(p.sentTick ?? [])], anchor: p.anchor });
  };

  it('a checkpoint taken while the Hush walks to the army restores to the same state, gives the same orders and reaches the same hashes', () => {
    const a = lay();
    for (let i = 0; i < 100; i++) a.step();
    expect(passOf(a).sent.size, 'the pass has sent the Hush before the checkpoint, so there is state to save').toBe(1);
    expect(passOf(a).anchor, 'and holds an anchor').not.toBeNull();
    const cp = a.checkpoint();
    const t = lay();
    t.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    expect(stateOf(t), 'the pass\'s own state is read back as it was written').toBe(stateOf(a));
    expect(hex(t.controllersHash()), 'controllers hash right after the restore').toBe(hex(a.controllersHash()));
    const before = a.commandLog().length;
    expect(t.commandLog().length, 'the restored world carries the same orders given so far').toBe(before);
    for (let i = 0; i < 400; i++) {
      a.step();
      t.step();
      expect(hex(t.hash()), `world hash ${i + 1} ticks on`).toBe(hex(a.hash()));
      expect(hex(t.controllersHash()), `controllers hash ${i + 1} ticks on`).toBe(hex(a.controllersHash()));
    }
    expect(JSON.stringify(t.commandLog().slice(before)), 'the orders given after the checkpoint, tick for tick').toBe(JSON.stringify(a.commandLog().slice(before)));
    expect(stateOf(t)).toBe(stateOf(a));
    const ca = a.checkpoint();
    const cb = t.checkpoint();
    expect(diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals)).toBeNull();
  }, 300_000);

  it('what the pass remembers (where each Hush was sent, when, and the anchor) is in the controllers hash', () => {
    const w = lay();
    for (let i = 0; i < 100; i++) w.step();
    const p = passOf(w);
    const id = [...p.sent.keys()][0]!;
    const base = hex(w.controllersHash());
    const place = p.sent.get(id)!;
    const tick = p.sentTick.get(id)!;
    const anchor = p.anchor!;
    p.anchor = anchor + 1000;
    expect(hex(w.controllersHash()), 'the anchor').not.toBe(base);
    p.anchor = anchor;
    p.sent.set(id, { x: place.x + 100, y: place.y });
    expect(hex(w.controllersHash()), 'the place sent to').not.toBe(base);
    p.sent.set(id, place);
    p.sentTick.set(id, tick + 15);
    expect(hex(w.controllersHash()), 'the tick sent').not.toBe(base);
    p.sentTick.set(id, tick);
    expect(hex(w.controllersHash()), 'back as it was').toBe(base);
  });
});
