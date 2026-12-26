// Argent's Kite goes forward (aiplayer/doctrine/kiteForward.ts, docs/components/mesh.md): the Kite joins the Mesh within 400 of the Hub or of a joined Relay Pylon, so the AI holds each Kite at the
// point nearest the middle of its army from which it is joined. The AI is the real Argent controller with the `abilities` doctrine (player 1, no money, so it builds nothing); the Hub is at
// (300,300) and a pylon at (680,300), 380 out, so a Kite holds at most 370 past the pylon, at (1050,300). Fixed layouts, hard-coded expected values.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import type { KiteForwardPass } from '../../src/aiplayer/doctrine/kiteForward';
import { weaponsOf } from '../../src/combat/slots';
import { hasStatus, setStatus } from '../../src/core/status';
import { loadU2050Files } from '../fixtures/u2050';

const ME = 1;

interface Game { world: World; events: SimEvent[]; make(template: string, owner: number, x: number, y: number): SimObject; run(n: number): void }

function game(faction = 'u2050.FactionArgent', type: PlayerSetup['type'] = 'computer', map = flat(200, 160, 0)): Game {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction, type, color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(ME, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const events: SimEvent[] = [];
  return {
    world,
    events,
    make(template, owner, x, y) {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    },
    run(n) {
      for (let i = 0; i < n; i++) events.push(...world.step().events);
    },
  };
}

/** The base, a joined pylon at (680,300), a Kite beside the Hub and four Longbows standing at (1200,300): 900 from the Hub, 520 from the pylon. */
function layout(armyX = 1200): { g: Game; kite: SimObject; pylon: SimObject; longbows: SimObject[] } {
  const g = game();
  g.make('u2050.CommandHub', ME, 300, 300);
  const pylon = g.make('u2050.RelayPylon', ME, 680, 300);
  const kite = g.make('u2050.Kite', ME, 320, 320);
  const longbows = [[-10, -10], [10, -10], [-10, 10], [10, 10]].map(([dx, dy]) => g.make('u2050.Longbow', ME, armyX + dx!, 300 + dy!));
  return { g, kite, pylon, longbows };
}

const rules = (g: Game): SimEvent[] => g.events.filter((e) => e.type === 'aiRule' && (e as { rule?: string }).rule === 'kiteForward');
const rejected = (g: Game): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const meshOn = (o: SimObject): boolean => (weaponsOf(o)?.bonusConditions() ?? []).includes('mesh');
const controllerOf = (g: Game) => aiControllerOf(createReadonlyView(g.world), ME)!;
const passOf = (g: Game): KiteForwardPass => controllerOf(g).doctrine.abilities.passes.find((p): p is KiteForwardPass => p.name === 'kiteForward')!;
const held = (g: Game, id: number): boolean => controllerOf(g).doctrine.abilities.passes.some((p) => p.holds(id));
const kiteHeld = (g: Game, id: number): boolean => passOf(g).holds(id);
const dist = (o: SimObject, x: number, y: number): number => Math.hypot(o.pos.x - x, o.pos.y - y);

describe('the Kite rule: hold where joined, as near the army as the Mesh allows', () => {
  it('an army 900 from the Hub draws the Kite to 370 past the pylon, where it joins and covers the army; told once', () => {
    const { g, kite, longbows } = layout();
    g.run(30);
    expect(held(g, kite.id), 'the Kite is the pass\'s, so no team order moves it').toBe(true);
    expect(kiteHeld(g, kite.id)).toBe(true);
    g.run(400);
    expect(dist(kite, 1050, 300), 'at the pylon plus 370 on the line to the army').toBeLessThan(25);
    expect(longbows.every(meshOn), 'every Longbow, 150 from the Kite, has the Mesh range').toBe(true);
    expect(rules(g)).toHaveLength(1);
    expect(rejected(g)).toEqual([]);
  });

  it('an army out of every reach (1000 past the pylon) still gets the Kite at the farthest joined point, and the Kite stays joined', () => {
    const { g, kite } = layout(1700);
    g.run(500);
    expect(dist(kite, 1050, 300), 'no nearer: the pylon limits it').toBeLessThan(25);
    expect(rules(g)).toHaveLength(1);
  });

  it('with no army outside the base the Kite stays where it is (joined) and nothing is told', () => {
    const { g, kite } = layout(500); // the Longbows stand 200 from the Hub: the base
    g.run(300);
    expect(dist(kite, 320, 320), 'it did not move').toBeLessThan(5);
    expect(rules(g)).toEqual([]);
  });

  it('when the pylon dies the Kite comes back to the Hub\'s reach (370 out) and the Longbows lose the range; the return is not told as a hop', () => {
    const { g, kite, pylon, longbows } = layout();
    g.run(450);
    expect(longbows.every(meshOn)).toBe(true);
    g.world.enqueue({ type: 'debug.kill', player: ME, objects: [pylon.id] } as never, 'player');
    g.run(400);
    expect(dist(kite, 670, 300), 'the Hub plus 370 on the line to the army').toBeLessThan(25);
    expect(longbows.some(meshOn), 'no Longbow is in the Mesh now').toBe(false);
    expect(rules(g)).toHaveLength(1);
  });

  it('a pylon that is itself out of the Hub\'s reach is no way in: the Kite holds through the Hub alone', () => {
    const g = game();
    g.make('u2050.CommandHub', ME, 300, 300);
    g.make('u2050.RelayPylon', ME, 900, 300); // 600 from the Hub: not joined
    const kite = g.make('u2050.Kite', ME, 320, 320);
    for (const [dx, dy] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) g.make('u2050.Longbow', ME, 1500 + dx!, 300 + dy!);
    g.run(500);
    expect(dist(kite, 670, 300)).toBeLessThan(25);
    expect(rules(g)).toEqual([]);
  });
});

const FRAY = 'u2050.FactionFray';

/** Stop on the tick the real Fray controller finishes Resurrect, before the next controller update. */
function rebuiltKite(type?: PlayerSetup['type']) {
  const g = game(FRAY, type);
  const home = g.make('u2050.Hideout', ME, 300, 300);
  const wraith = g.make('u2050.Wraith', 2, 330, 440);
  g.make('u2050.Nomad', ME, 900, 300);
  g.make('u2050.CommandHub', 2, 1280, 300); // within Mesh reach, but beyond the Nomad's danger check
  g.run(1820); // Resurrect is ready before the wreck appears
  g.make('u2050.Kite', 2, 960, 300).slots.body!.kill();
  for (let i = 0; i < 220; i++) {
    const from = g.events.length;
    g.run(1);
    const made = g.events.slice(from).find((e) => e.type === 'objectCreated' && e.owner === ME && e.template === 'u2050.Kite');
    if (made?.type !== 'objectCreated') continue;
    const kite = g.world.get(made.id)!;
    expect(hasStatus(kite.status, 'junk')).toBe(true);
    return { g, kite, home, wraith };
  }
  throw new Error('the Nomad did not resurrect the Kite');
}

const ordersFor = (g: Game, id: number) => g.world.commandLog().filter(({ command }) => 'objects' in command && command.objects.includes(id));

describe('Kite reservations require a live, eligible Mesh node', () => {
  it('sends the unassigned Kite resurrected by Fray home once, where it reveals a hidden Wraith', () => {
    const { g, kite, home, wraith } = rebuiltKite();
    g.make('u2050.Hideout', ME, 1620, 300); // equally far from the wreck, but higher ID
    g.make('u2050.Hideout', ME, 1900, 300); // a farther completed HQ
    g.world.create('u2050.Hideout', ME, { x: 960, y: 540, z: 0 }, 0, { underConstruction: true });
    expect(g.world.vision.sightOf(ME, wraith)).toBe('hidden');
    expect(ordersFor(g, kite.id)).toEqual([]);
    expect(kite.slots.ai?.isIdle()).toBe(true);
    const order = { tick: g.world.tick + 1, source: 'ai', command: { type: 'move', player: ME, objects: [kite.id], to: { x: 300, y: 300 } } };
    g.run(1);
    expect(ordersFor(g, kite.id)).toEqual([order]);
    g.run(450);
    expect(dist(kite, home.pos.x, home.pos.y)).toBeLessThan(25);
    expect(g.events).toContainEqual(expect.objectContaining({ type: 'detected', id: wraith.id, detector: kite.id }));
    expect(ordersFor(g, kite.id)).toEqual([order]);
    expect(kiteHeld(g, kite.id)).toBe(false);
    expect(passOf(g).sent.has(kite.id)).toBe(false);
  });

  it('leaves a human-owned or newly created non-junk Kite alone', () => {
    const { g, kite } = rebuiltKite('human'); // even when a controller is attached for autopilot
    g.run(30);
    expect(ordersFor(g, kite.id)).toEqual([]);

    const computer = game(FRAY);
    computer.make('u2050.Hideout', ME, 300, 300);
    const fresh = computer.make('u2050.Kite', ME, 960, 300);
    expect(hasStatus(fresh.status, 'junk')).toBe(false);
    computer.run(30);
    expect(ordersFor(computer, fresh.id)).toEqual([]);
    setStatus(fresh.status, 'junk', true); // JUNK alone is not a resurrection birth event
    computer.run(30);
    expect(ordersFor(computer, fresh.id)).toEqual([]);
  });

  it('does not commandeer an assigned, moving, routed, contained, reserved or disabled rebuilt Kite', () => {
    const { g, kite, home } = rebuiltKite();
    const cp = JSON.parse(JSON.stringify(g.world.checkpoint()));
    const restore = () => {
      const fork = game(FRAY);
      fork.world.restore(cp);
      return { fork, unit: fork.world.get(kite.id)! };
    };
    const assigned = restore();
    const ai = controllerOf(assigned.fork);
    const team = ai.teams.createInstance(0, false);
    ai.teams.join(team, kite.id);

    const moving = restore();
    moving.unit.slots.ai!.moveTo({ x: 980, y: 600 });
    expect(moving.unit.slots.ai?.goal()).toEqual({ kind: 'move', to: { x: 980, y: 600 } });

    const routed = restore();
    routed.unit.slots.locomotion!.setGoal({ pos: { x: 980, y: 600 }, mode: 'direct', arriveWithin: 1 });
    expect(routed.unit.slots.ai?.isIdle()).toBe(true);

    const contained = restore();
    contained.unit.containedBy = home.id; // stage containment directly: the shipped Kite has no transport slots

    const reserved = restore();
    const abilities = controllerOf(reserved.fork).doctrine.abilities;
    abilities.boarding.set(kite.id, reserved.fork.world.tick);

    const disabled = restore();
    disabled.fork.world.setDisabled(disabled.unit, 'emp', true);
    for (const { fork } of [assigned, moving, routed, contained, reserved, disabled]) {
      fork.run(30);
      expect(ordersFor(fork, kite.id)).toEqual([]);
    }
  });

  it('restores immediately after resurrection and replays the same handoff with controllers off', () => {
    const { g, kite } = rebuiltKite();
    const cp = JSON.parse(JSON.stringify(g.world.checkpoint()));
    const restored = game(FRAY);
    const replay = game(FRAY);
    restored.world.restore(cp);
    replay.world.restore(cp);
    expect(replay.world.removeController(ME)).toBe(true);
    expect(restored.world.hash()).toBe(g.world.hash());
    expect(restored.world.controllersHash()).toBe(g.world.controllersHash());
    const before = g.world.commandLog().length;
    for (let i = 0; i < 220; i++) {
      const next = g.world.commandLog().length;
      g.run(1);
      restored.run(1);
      for (const { command, source } of g.world.commandLog().slice(next)) replay.world.enqueue(command, source);
      replay.run(1);
      expect(restored.world.controllersHash(), `controller at +${i + 1}`).toBe(g.world.controllersHash());
      expect(restored.world.hash(), `restored world at +${i + 1}`).toBe(g.world.hash());
      expect(replay.world.hash(), `replayed world at +${i + 1}`).toBe(g.world.hash());
    }
    expect(ordersFor(g, kite.id)).toHaveLength(1);
    expect(restored.world.commandLog().slice(before)).toEqual(g.world.commandLog().slice(before));
    expect(replay.world.commandLog().slice(before)).toEqual(g.world.commandLog().slice(before));
  });

  it('does not reserve through an unjoined pylon or a Forward Relay, but does through a drop anchor', () => {
    const g = game('u2050.FactionFray');
    g.make('u2050.RelayPylon', ME, 550, 300);
    g.make('u2050.ForwardRelay', ME, 360, 410);
    const kite = g.make('u2050.Kite', ME, 360, 300);
    g.run(30);
    expect(kiteHeld(g, kite.id)).toBe(false);
    g.make('u2050.RelayDropAnchor', ME, 300, 300);
    g.run(1);
    expect(kiteHeld(g, kite.id), 'eligibility updates without waiting for the next move scan').toBe(true);
    expect(kite.slots.ai?.isIdle()).toBe(true);
  });

  it('uses a pylon that is joined only through the owner’s Mesh reach bonus', () => {
    const g = game();
    g.world.players[ME]!.upgrades.add('u2050.Upgrade_GeneralNetrunner');
    g.make('u2050.CommandHub', ME, 300, 300);
    g.make('u2050.RelayPylon', ME, 750, 300); // 450 out: requires the +25% reach bonus
    const kite = g.make('u2050.Kite', ME, 320, 320);
    const longbow = g.make('u2050.Longbow', ME, 1300, 300);
    g.run(450);
    expect(dist(kite, 1120, 300)).toBeLessThan(25); // keep the doctrine's conservative hold distance of 370
    expect(meshOn(longbow)).toBe(true);
  });

  it('brings an unjoined Kite back even if its new target is less than one move gap away', () => {
    const g = game();
    g.make('u2050.CommandHub', ME, 300, 300);
    const kite = g.make('u2050.Kite', ME, 705, 300); // five beyond reach, 35 from the return point
    g.run(60);
    expect(kiteHeld(g, kite.id)).toBe(true);
    expect(dist(kite, 300, 300)).toBeLessThan(400);
    expect(rejected(g)).toEqual([]);
  });

  it('releases a sent Kite to its team when the last anchor goes offline and sends it again on its next scan after recovery', () => {
    const { g, kite, longbows } = layout();
    const hub = g.world.objectsOf(ME).find((o) => o.template.id === 'u2050.CommandHub')!;
    g.run(450);
    expect(passOf(g).sent.get(kite.id)).toEqual({ x: 1050, y: 300 });
    const ai = controllerOf(g);
    const team = ai.teams.createInstance(ai.teams.protoIndex('u2050.FactionArgent Kite Picket'), false);
    ai.teams.join(team, longbows[0]!.id);
    ai.teams.join(team, kite.id);
    // Seed the ordinary team order with the lead unit; the Kite is still reserved.
    const order = { type: 'move', player: ME, objects: [longbows[0]!.id], to: { x: 850, y: 500 } } as const;
    ai.doctrine.abilities.noteOrder({ ...order, objects: [...order.objects] });

    g.world.setDisabled(hub, 'emp', true); // pylon remains live but unjoined
    g.run(1);
    expect(kiteHeld(g, kite.id)).toBe(false);
    expect(passOf(g).sent.has(kite.id)).toBe(false);
    expect(kite.slots.ai?.goal()).toEqual({ kind: 'move', to: { x: 850, y: 500 } });
    g.run(120);
    expect(dist(kite, 850, 500)).toBeLessThan(25);

    g.world.setDisabled(hub, 'emp', false);
    const beforeScan = 14 - (kite.id + g.world.tick) % 15;
    g.run(beforeScan);
    expect(passOf(g).sent.has(kite.id)).toBe(false);
    g.run(1);
    expect(kiteHeld(g, kite.id)).toBe(true);
    expect(passOf(g).sent.get(kite.id)).toEqual({ x: 1050, y: 300 });
    g.run(250);
    expect(dist(kite, 1050, 300)).toBeLessThan(25);
    expect(rules(g)).toHaveLength(2);
    expect(rejected(g)).toEqual([]);
  });
});

const PICKET = 'u2050.FactionArgent Kite Picket';
const picketMap = flat(200, 160, 0, {
  waypoints: [{ name: 'Player1Start', pos: { x: 300, y: 300, z: 0 } }, { name: 'Player2Start', pos: { x: 1750, y: 1300, z: 0 } }],
  areas: [
    { name: 'InnerPerimeter1', water: false, river: false, points: [{ x: 250, y: 250 }, { x: 450, y: 250 }, { x: 450, y: 450 }, { x: 250, y: 450 }] },
    { name: 'Rally', water: false, river: false, points: [{ x: 450, y: 250 }, { x: 550, y: 250 }, { x: 550, y: 350 }, { x: 450, y: 350 }] },
  ],
});
const picketGame = (type?: PlayerSetup['type']) => game(undefined, type, picketMap);
const guardOrder = (objects: number[], area = 'InnerPerimeter1') => ({ type: 'guardArea', player: ME, objects, area });
const guardOrders = (g: Game) => g.world.commandLog().filter(({ command }) => command.type === 'guardArea');

function picketLayout(meshOnline = true, type?: PlayerSetup['type']) {
  const g = picketGame(type);
  const hub = g.make('u2050.CommandHub', ME, 300, 300);
  g.make('u2050.RelayPylon', ME, 680, 300);
  const first = g.make('u2050.Kite', ME, 335, 350);
  const second = g.make('u2050.Kite', ME, 335, 400);
  g.make('u2050.Longbow', ME, 1200, 300);
  if (!meshOnline) g.world.setDisabled(hub, 'emp', true);
  g.run(30);
  const ai = controllerOf(g);
  expect(ai.base.startIndex).toBe(0);
  const proto = ai.teams.protoIndex(PICKET);
  expect(proto).toBeGreaterThanOrEqual(0);
  ai.teams.recruitSpecificTeam(proto, 0);
  const team = ai.teams.firstInstanceNamed(PICKET)!;
  expect(team.members).toEqual([first.id, second.id]);
  g.run(420);
  expect(team.active).toBe(true);
  expect(g.events).toContainEqual(expect.objectContaining({ type: 'aiTeamActivated', team: PICKET }));
  expect(g.events).toContainEqual(expect.objectContaining({ type: 'aiScript', script: 'Guard Inner' }));
  return { g, hub, first, second, team };
}

describe('the shipped two-Kite Picket', () => {
  it('resumes Guard Inner on last Mesh anchor loss after strict checkpoint restore', () => {
    const control = picketLayout(false);
    expect(guardOrders(control.g).map(({ command }) => command)).toEqual([guardOrder([control.first.id, control.second.id])]);

    const { g, hub, first, second } = picketLayout();
    expect(guardOrders(g)).toEqual([]);
    expect(kiteHeld(g, first.id)).toBe(true);
    expect(kiteHeld(g, second.id)).toBe(true);
    expect(dist(first, 1050, 300)).toBeLessThan(25);
    expect(dist(second, 1050, 300)).toBeLessThan(25);

    const restored = picketGame();
    restored.world.restore(JSON.parse(JSON.stringify(g.world.checkpoint())));
    expect(restored.world.hash()).toBe(g.world.hash());
    expect(restored.world.controllersHash()).toBe(g.world.controllersHash());

    const before = g.world.commandLog().length;
    const releaseTick = g.world.tick + 1;
    g.world.setDisabled(hub, 'emp', true); // the live pylon can no longer anchor either Kite
    restored.world.setDisabled(restored.world.get(hub.id)!, 'emp', true);
    for (let i = 1; i <= 300; i++) {
      g.run(1);
      restored.run(1);
      expect(restored.world.hash(), `world at +${i}`).toBe(g.world.hash());
      expect(restored.world.controllersHash(), `controller at +${i}`).toBe(g.world.controllersHash());
    }
    expect(guardOrders(g)).toEqual([
      { tick: releaseTick, source: 'ai', command: guardOrder([first.id]) },
      { tick: releaseTick, source: 'ai', command: guardOrder([second.id]) },
    ]);
    expect(restored.world.commandLog().slice(before)).toEqual(g.world.commandLog().slice(before));
    expect(kiteHeld(g, first.id)).toBe(false);
    expect(kiteHeld(g, second.id)).toBe(false);
    expect(first.slots.ai?.stateName()).toBe('behaviour.guardArea');
    expect(second.slots.ai?.stateName()).toBe('behaviour.guardArea');
    // They reach the guard area, not necessarily its exact centre (the Hub occupies part of it).
    expect(dist(first, 350, 350)).toBeLessThan(100);
    expect(dist(second, 350, 350)).toBeLessThan(100);
    expect(rejected(g)).toEqual([]);
  });

  it.each([
    ['stop', null], ['new guard', 'Rally'], ['unknown area', 'InnerPerimeter1'], ['team reassignment', null], ['human', null],
  ] as const)('only resumes valid current team intent after %s', (change, expectedArea) => {
    const { g, hub, first, second, team } = picketLayout(true, change === 'human' ? 'human' : 'computer');
    const ai = controllerOf(g);
    if (change === 'stop') {
      ai.rules.runActionsOn([{ kind: 'teamStop', args: [{ team: 'this' }] }], team);
    } else if (change === 'new guard' || change === 'unknown area') {
      const map = change === 'new guard' ? 'Rally' : 'Missing';
      ai.rules.runActionsOn([{ kind: 'teamGuardArea', args: [{ team: 'this' }, { area: { map } }] }], team);
    } else if (change === 'team reassignment') {
      ai.teams.merge(team, ai.teams.createInstance(team.proto, true));
    }
    expect(guardOrders(g)).toEqual([]);
    g.world.setDisabled(hub, 'emp', true);
    g.run(1);
    expect(kiteHeld(g, first.id)).toBe(false);
    expect(kiteHeld(g, second.id)).toBe(false);
    expect(guardOrders(g).map(({ command }) => command)).toEqual(expectedArea === null
      ? [] : [guardOrder([first.id], expectedArea), guardOrder([second.id], expectedArea)]);
    expect(rejected(g)).toEqual([]);
  });

  it('clears the held Picket order on team stop without interrupting an overlapping reservation', () => {
    const { g, hub, first, second, team } = picketLayout();
    const ai = controllerOf(g);
    const abilities = ai.doctrine.abilities;
    const to = { x: 1400, y: 650 };
    g.world.enqueue({ type: 'move', player: ME, objects: [first.id], to }, 'player');
    g.run(1);
    // Stage the competing reservation; a Kite does not normally board a Mender.
    abilities.boarding.set(first.id, g.world.tick);
    expect(kiteHeld(g, first.id)).toBe(true);
    expect(kiteHeld(g, second.id)).toBe(true);
    expect(abilities.orders.get(`${team.proto}.${team.id}`)).toEqual(guardOrder([first.id, second.id]));
    expect(first.slots.ai?.goal()).toEqual({ kind: 'move', to });

    const before = g.world.commandLog().length;
    ai.rules.runActionsOn([{ kind: 'teamStop', args: [{ team: 'this' }] }], team);
    g.world.setDisabled(hub, 'emp', true);
    g.run(1);

    expect(kiteHeld(g, first.id)).toBe(false);
    expect(kiteHeld(g, second.id)).toBe(false);
    expect(guardOrders(g)).toEqual([]);
    expect(g.world.commandLog().slice(before).filter(({ command }) => command.type === 'stop')).toEqual([]);
    expect(abilities.boarding.has(first.id)).toBe(true);
    expect(first.slots.ai?.goal()).toEqual({ kind: 'move', to });
  });
});

describe('save and reload with a Kite held by the pass', () => {
  it('restores a reserved but never sent Kite and gives it the same team order when the last anchor goes offline', () => {
    const a = game();
    const hub = a.make('u2050.CommandHub', ME, 300, 300);
    const kite = a.make('u2050.Kite', ME, 320, 320);
    const lead = a.make('u2050.Longbow', ME, 450, 300);
    a.run(30);
    const ai = controllerOf(a);
    const team = ai.teams.createInstance(ai.teams.protoIndex('u2050.FactionArgent Kite Picket'), false);
    ai.teams.join(team, lead.id);
    ai.teams.join(team, kite.id);
    const order = { type: 'move' as const, player: ME, objects: [lead.id, kite.id], to: { x: 500, y: 300 } };
    ai.issue(order);
    a.run(1);
    expect(a.world.commandLog().at(-1)?.command).toEqual({ ...order, objects: [lead.id] });
    expect(kiteHeld(a, kite.id)).toBe(true);
    expect(passOf(a).sent.size).toBe(0);
    expect(kite.slots.ai?.goal()).toEqual({ kind: 'idle' });

    const cp = JSON.parse(JSON.stringify(a.world.checkpoint()));
    const b = game();
    const missing = game();
    b.world.restore(cp);
    missing.world.restore(cp);
    expect(held(b, kite.id)).toBe(true);
    expect(kiteHeld(b, kite.id)).toBe(true);
    expect(passOf(b).sent.size).toBe(0);
    expect(b.world.hash()).toBe(a.world.hash());
    expect(b.world.controllersHash()).toBe(a.world.controllersHash());

    // Remove only the prior reservation from the negative branch. Nothing in the world or sent targets changed.
    expect(passOf(missing).reserved.delete(kite.id)).toBe(true);
    expect(missing.world.hash()).toBe(a.world.hash());
    expect(missing.world.controllersHash(), 'prior reservation affects the next tick and must be hashed').not.toBe(a.world.controllersHash());

    const before = a.world.commandLog().length;
    const releaseTick = a.world.tick + 1;
    for (const g of [a, b, missing]) {
      g.world.setDisabled(g.world.get(hub.id)!, 'emp', true);
      g.run(1);
      expect(kiteHeld(g, kite.id)).toBe(false);
    }
    const handoff = { tick: releaseTick, source: 'ai', command: { ...order, objects: [kite.id] } };
    expect(a.world.commandLog().slice(before)).toContainEqual(handoff);
    expect(missing.world.commandLog().slice(before)).not.toContainEqual(handoff);
    expect(missing.world.get(kite.id)?.slots.ai?.goal()).toEqual({ kind: 'idle' });
    for (let i = 0; i < 20; i++) {
      expect(b.world.hash()).toBe(a.world.hash());
      expect(b.world.controllersHash()).toBe(a.world.controllersHash());
      a.run(1);
      b.run(1);
    }
    expect(b.world.commandLog().slice(before)).toEqual(a.world.commandLog().slice(before));
  });

  it('the restored game agrees tick for tick, and the Kite is still the pass\'s', () => {
    const a = layout();
    a.g.run(60);
    const cp = a.g.world.checkpoint();
    const b = layout();
    b.g.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    expect(held(b.g, a.kite.id)).toBe(true);
    expect(kiteHeld(b.g, a.kite.id)).toBe(true);
    const hex = (x: number): string => (x >>> 0).toString(16);
    expect(hex(b.g.world.hash())).toBe(hex(a.g.world.hash()));
    expect(hex(b.g.world.controllersHash())).toBe(hex(a.g.world.controllersHash()));
    a.g.run(200);
    b.g.run(200);
    expect(hex(b.g.world.hash())).toBe(hex(a.g.world.hash()));
  });
});
