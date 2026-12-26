// The Razor rule of the 2050 AI (aiplayer/doctrine/razor.ts, FI-6c-AI R2, docs/components/launch-passenger.md): a Razor of the team orders a free Tick into it, and a loaded Razor throws it at a valuable
// enemy vehicle. The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the controller drives it; the units and powers are the 2050 rules. Each positive layout's first
// assertion is that the rule chose its target, and no press or order the AI makes may be one the sim refuses (no `commandRejected`). The checkpoint test runs a whole Fray controller.
import { describe, expect, it } from 'vitest';
import type { Command, ContainSlot, ControllerCtx, ObjectId, PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const LAUNCH = 'u2050.Ability_RazorLaunch';

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: 'u2050.Razor', min: 1, max: 1 }] })] }), ['abilities']));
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
  const team = (...units: { id: ObjectId }[]): void => {
    const inst = ai.teams.createInstance(0, true);
    for (const u of units) ai.teams.join(inst, u.id);
  };
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  return { ...w, ai, issued, events, tick, team, until, rng };
}
type G = ReturnType<typeof game>;

const press = (power: string) => (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === power;
const enters = (c: Command): c is Extract<Command, { type: 'enter' }> => c.type === 'enter';
const sturdy = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
const disabled = (o: { disabled: readonly number[] }): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');

describe('the Razor rule: load a Tick, then launch it', () => {
  it('load: a free Tick of the team within 300 is ordered into an empty Razor, and boards it', () => {
    const g = game();
    g.run(60);
    const razor = g.make('u2050.Razor', ME, 200, 500);
    const tick = g.make('u2050.Tick', ME, 260, 500);
    g.run(60);
    g.team(razor, tick);
    expect(g.until(() => g.issued.some(enters), 40), 'the rule orders the Tick in').toBe(true);
    expect(g.issued.find(enters)).toMatchObject({ objects: [tick.id], target: razor.id });
    expect(g.until(() => tick.containedBy === razor.id, 200), 'the Tick boards the Razor').toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('a load that cannot finish (the Razor dies on the way) sends the Tick back to its team\'s order', () => {
    const g = game();
    g.run(60);
    const razor = g.make('u2050.Razor', ME, 200, 500);
    const tick = g.make('u2050.Tick', ME, 290, 500);
    g.run(60);
    g.team(razor, tick);
    g.ai.doctrine.abilities.noteOrder({ type: 'attackMove', player: ME, objects: [tick.id], to: { x: 900, y: 500 } }); // the team's order, remembered without giving it
    const backToTeam = (): boolean => g.issued.some((c) => c.type === 'attackMove' && c.objects[0] === tick.id);
    expect(g.until(() => g.issued.some(enters), 40), 'the rule orders the Tick in').toBe(true);
    expect(backToTeam(), 'not yet sent back').toBe(false);
    razor.slots.body?.kill();
    expect(g.until(backToTeam, 20), 'the Tick rejoins its team order').toBe(true);
  });

  it('load holds: a Tick out of reach, or not of the Razor\'s team, is not ordered', () => {
    const far = game();
    const r1 = far.make('u2050.Razor', ME, 200, 500);
    const t1 = far.make('u2050.Tick', ME, 600, 500); // 400 away: beyond the 300 reach
    far.run(60);
    far.team(r1, t1);
    far.tick(120);
    expect(far.issued.some(enters)).toBe(false);

    const other = game();
    const r2 = other.make('u2050.Razor', ME, 200, 500);
    const t2 = other.make('u2050.Tick', ME, 260, 500);
    other.run(60);
    other.team(r2);
    other.team(t2);
    other.tick(120);
    expect(other.issued.some(enters)).toBe(false);
  });

  it('launch: a loaded Razor throws its Tick at a Ram 200 away, and the Ram is disabled', () => {
    const g = game();
    g.run(60);
    const razor = g.make('u2050.Razor', ME, 200, 500);
    const tick = g.make('u2050.Tick', ME, 200, 500);
    (razor.slots.contain as ContainSlot).add(tick);
    const ram = g.make('u2050.Ram', FOE, 400, 500);
    sturdy(ram);
    g.run(60);
    g.team(razor);
    expect(g.until(() => g.issued.some(press(LAUNCH)), 60), 'the rule gives a Launch order').toBe(true);
    const order = g.issued.find(press(LAUNCH))!;
    expect(order.objects).toEqual([razor.id]);
    expect(Math.hypot(order.pos!.x - 400, order.pos!.y - 500), 'aimed at the Ram where it stands').toBeLessThan(1);
    expect(g.until(() => disabled(ram), 240), 'the Tick latches on and disables the Ram').toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('launch holds with a Dart (under 500) or a Ram beyond 250 in range, and with no Tick aboard', () => {
    const cheap = game();
    const r1 = cheap.make('u2050.Razor', ME, 200, 500);
    (r1.slots.contain as ContainSlot).add(cheap.make('u2050.Tick', ME, 200, 500));
    sturdy(cheap.make('u2050.Dart', FOE, 330, 500));
    const beyond = cheap.make('u2050.Ram', FOE, 480, 500); // 280 away
    sturdy(beyond);
    cheap.run(60);
    cheap.team(r1);
    cheap.tick(180);
    expect(cheap.issued.some(press(LAUNCH))).toBe(false);
    expect(disabled(beyond)).toBe(false);

    const empty = game();
    const r2 = empty.make('u2050.Razor', ME, 200, 500);
    sturdy(empty.make('u2050.Ram', FOE, 350, 500));
    empty.run(60);
    empty.team(r2);
    empty.tick(180);
    expect(empty.issued.some(press(LAUNCH)), 'an empty Razor never presses').toBe(false);
    expect(empty.issued.some(enters), 'and orders no Tick in, with none near').toBe(false);
  });
});

// ---- the checkpoint: a whole Fray controller, saved while a Tick is on its way into a Razor ------------------------------------------------------------------------

const FRAY = 3;
const KILN = 2;

function build(): { world: World; razor: SimObject; tick: SimObject } {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(1200, 1200, 0);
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
  const fray = world.players[FRAY];
  if (fray === undefined) throw new Error('no Fray player');
  fray.type = 'computer';
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  const razor = make('u2050.Razor', FRAY, 300, 500);
  const tick = make('u2050.Tick', FRAY, 360, 500);
  sturdy(make('u2050.Ram', KILN, 900, 900));
  const ai = aiControllerOf(createReadonlyView(world), FRAY);
  if (ai === undefined) throw new Error('no Fray AI');
  const inst = ai.teams.createInstance(0, true);
  ai.teams.join(inst, razor.id);
  ai.teams.join(inst, tick.id);
  return { world, razor, tick };
}

const hex = (n: number): string => (n >>> 0).toString(16);

describe('the Razor rule: a checkpoint during a load', () => {
  it('a checkpoint taken while the Tick is on its way restores to the same hashes, and runs on identically', () => {
    const a = build();
    const pending = (): boolean => (aiControllerOf(createReadonlyView(a.world), FRAY)?.doctrine.abilities.openMissions() ?? []).some((m) => m.pass === 'razor' && m.unit === a.tick.id);
    let open = false;
    for (let i = 0; i < 300 && !open; i++) {
      a.world.step();
      open = pending();
    }
    expect(open, 'the load mission is open at the checkpoint').toBe(true);
    const cp = a.world.checkpoint();
    const t = build();
    t.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    expect(hex(t.world.hash()), 'world hash after the restore').toBe(hex(a.world.hash()));
    expect(hex(t.world.controllersHash()), 'controllers hash after the restore').toBe(hex(a.world.controllersHash()));
    for (let i = 0; i < 200; i++) {
      a.world.step();
      t.world.step();
      expect(hex(t.world.hash()), `world hash ${i + 1} ticks on`).toBe(hex(a.world.hash()));
      expect(hex(t.world.controllersHash()), `controllers hash ${i + 1} ticks on`).toBe(hex(a.world.controllersHash()));
    }
    expect(a.tick.containedBy, 'the Tick boarded the Razor in the original game').toBe(a.razor.id);
  });
});
