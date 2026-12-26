// Act 2 mission 2.5 "Contagion" (Coldwater Basin): the Fray's Contagion against a real, AI-built Null Directive base behind its base shield, on the real core map `coldwater` (6000 square, start 1 at
// (3000, 800), start 4 at (3000, 5200)). Player 1 is the Fray (a person: no controller, a Hailstorm placed at tick 0 so its 210 s power is ready), player 2 the Null Directive computer, left to build
// for 8 minutes (14400 ticks; "no rush" keeps its army home, so the Fray lives). Nothing is faked on the Null Directive side: its Core, Assembler, Fabricators, 14 Reactors and its Mites, Ripper,
// Stalker, Auger and Mandate units are what its plan made. The press is the command the control bar sends (`specialPower` with `pos`), after the bar's own `commandButtons` state and
// `powerTargetVerdict`.
// What the rules say (docs/components/contagion.md, docs/plans/base-shield-strike-hole.md): a machine (kind `machine` or `vehicle`: the Null Directive's soldiers are `infantry` AND `machine`) of an enemy
// within 120 of the seed, standing in the open, takes 12 hits of 20; the virus then jumps 2 a second, within 80; a machine inside a building, and every structure, is untouched. The shield opens for the
// striker and its allies over the seed's circle (120 x 1.25 = 4 cells) while the seed lives and 150 ticks (5 s) after.
import { beforeAll, describe, expect, it } from 'vitest';
import { disabledBit } from '@threat-command/packs/sim';
import { commandButtons, createSim, eventsForViewer, fromMapPack, hasStatus, powerTargetVerdict, skirmishPlayerSetups, spawnMapObjects, startSkirmish } from '@threat-command/sim';
import type { SimEvent, SimObject, World } from '@threat-command/sim';
import { loadMap } from '../cli/balance/match';
import { U2050_FACTIONS, u2050Content, u2050Parts } from '../cli/u2050Host';

const FRAY = 1;
const ND = 2;
const POWER = 'u2050.Power_Contagion';
const BUILD_TICKS = 30 * 60 * 8;
const CELL = 40;

let world: World;
let launcher: SimObject;
let core: SimObject;
let firstPress = 0;
const events: SimEvent[] = [];

const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const isStructure = (o: SimObject): boolean => o.template.kinds.includes('structure');
const isMachine = (o: SimObject): boolean => o.template.kinds.includes('machine') || o.template.kinds.includes('vehicle');
const ndObjects = (): SimObject[] => world.objects().filter((o) => o.owner === ND && !hasStatus(o.status, 'destroyed'));
const within = (o: SimObject, p: { x: number; y: number }, r: number): boolean => Math.hypot(o.pos.x - p.x, o.pos.y - p.y) <= r;
/** The Fray's own view of a ground point: `clear` is the shield open there, `fogged` is it covered. */
const frayCell = (p: { x: number; y: number }): string => world.vision.cell(FRAY, Math.floor(p.x / CELL), Math.floor(p.y / CELL));

function step(n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    const r = world.step();
    out.push(...r.events);
    events.push(...r.events);
  }
  return out;
}

/** The control bar's press: the button must be active and the target legal, then the command goes in and one step runs. Returns that step's events. */
function press(pos: { x: number; y: number }): SimEvent[] {
  const button = commandButtons(world, FRAY, [launcher.id]).find((b) => b.command === 'u2050.Cmd_PowerContagion');
  expect(button?.state, 'the Contagion button on the Hailstorm').toBe('active');
  const cmd = world.content.commands.get('u2050.Cmd_PowerContagion')!;
  expect(powerTargetVerdict(world, FRAY, cmd, { pos })).toBeNull();
  expect(powerTargetVerdict(world, FRAY, cmd, { pos }, launcher)).toBeNull();
  world.enqueue({ type: 'specialPower', player: FRAY, objects: [launcher.id], power: POWER, pos });
  return step(1);
}

beforeAll(async () => {
  const c = await loadMap({ kind: 'core', slug: 'coldwater' });
  const content = u2050Content();
  const map = fromMapPack(c.mapInput());
  const parts = u2050Parts(map, content);
  const slots = [
    { index: FRAY, faction: U2050_FACTIONS.Fray, color: 1, type: 'human' as const },
    { index: ND, faction: U2050_FACTIONS.NullDirective, color: 4, type: 'computer' as const },
  ];
  const players = skirmishPlayerSetups(content, slots, 10000).map((p) => ({ ...p, difficulty: 'normal' as const }));
  world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true, noRushTicks: 30 * 60 * 60 });
  parts.bind?.(world);
  const ctl = parts.controllers?.(ND, { difficulty: 'normal' }, world);
  if (ctl) world.addController(ctl);
  spawnMapObjects(world, map);
  startSkirmish(world, [{ player: FRAY, faction: slots[0]!.faction, start: 1 }, { player: ND, faction: slots[1]!.faction, start: 4 }]);
  launcher = world.create('u2050.Hailstorm', FRAY, { x: 3000, y: 900, z: 0 }, 0);
  world.buildComplete(launcher);
  step(BUILD_TICKS);
  core = ndObjects().find((o) => o.template.id === 'u2050.Core')!;
}, 120_000);

describe('Contagion on Coldwater Basin against a built Null Directive base', () => {
  it('the Null Directive built a real base (Core, factories, 14 reactors, 20+ machines at home) and its base shield is up over it, hiding the Core from the Fray', () => {
    const ids = ndObjects().map((o) => o.template.id);
    expect(core.pos.x).toBe(3000);
    expect(core.pos.y).toBe(5200);
    expect(ids.filter((i) => i === 'u2050.Reactor')).toHaveLength(14);
    expect(ids.filter((i) => i === 'u2050.Fabricator').length).toBeGreaterThanOrEqual(2);
    expect(ndObjects().filter((o) => !isStructure(o) && isMachine(o) && within(o, core.pos, 400)).length).toBeGreaterThanOrEqual(20);
    const shields = world.vision.shields!();
    expect(shields).toHaveLength(1);
    expect(shields[0]).toMatchObject({ id: core.id, owner: ND, cx: 75, cy: 130, r: 10 });
    expect(world.vision.sightOf(FRAY, core)).toBe('obscured');
    expect(frayCell(core.pos)).toBe('fogged');
    expect(hasStatus(world.get(launcher.id)!.status, 'destroyed')).toBe(false);
  });

  it('the strike at the Core is accepted, announced to both players, opens the shield over the strike for the seed plus 5 s, and damages exactly what the rules say', () => {
    const target = { x: core.pos.x, y: core.pos.y };
    const machines = ndObjects().filter((o) => !isStructure(o) && isMachine(o));
    const before = new Map(ndObjects().map((o) => [o.id, hp(o)]));
    const inRadius = machines.filter((o) => within(o, target, 120) && o.containedBy === null);
    const garrisoned = machines.filter((o) => o.containedBy !== null && within(o, target, 120));
    expect(inRadius.length).toBeGreaterThan(0);
    expect(garrisoned.length).toBeGreaterThan(0);

    const pressTick = world.tick;
    const fired = press(target);
    expect(fired.filter((e) => e.type === 'commandRejected')).toHaveLength(0);
    const launch = fired.filter((e) => e.type === 'specialPowerFired');
    expect(launch).toHaveLength(1);
    expect(launch[0]).toMatchObject({ player: FRAY, power: POWER, source: launcher.id, pos: target });
    // both sides are told, with the point the client draws the marker at
    for (const viewer of [FRAY, ND]) expect(eventsForViewer(world, viewer, launch), `viewer ${viewer}`).toHaveLength(1);
    expect(frayCell(target)).toBe('clear');
    expect(frayCell({ x: target.x + 3 * CELL, y: target.y })).toBe('clear');
    expect(frayCell({ x: target.x + 6 * CELL, y: target.y })).toBe('fogged');
    expect(world.vision.sightOf(FRAY, core)).toBe('visible');

    // the hole: clear for the Fray on every tick from the press until the seed is done, and for 150 ticks after; then the shield covers the Core again
    let doneTick = -1;
    let crashed = -1;
    let alive80 = -1;
    let closedTick = -1;
    for (let i = 0; i < 900 && closedTick < 0; i++) {
      const evs = step(1);
      if (evs.some((e) => e.type === 'specialPowerCompleted')) doneTick = world.tick;
      if (world.tick - pressTick === 80) alive80 = inRadius.filter((o) => hp(o) > 0).length;
      if (world.tick - pressTick === 80) crashed = inRadius.filter((o) => hp(o) > 0 && ((o.disabled[0] ?? 0) & (1 << disabledBit('hacked'))) !== 0).length;
      if (frayCell(target) === 'fogged') closedTick = world.tick;
      else expect(world.vision.sightOf(FRAY, core), `tick ${world.tick}`).toBe('visible');
    }
    expect(crashed, 'the guards still standing 80 ticks in are shut down (hacked)').toBe(alive80);
    expect(crashed).toBeGreaterThan(0);
    // the last infection plus the 12 s it lasts: the virus jumps 2 a second, so the length depends on where this match's machines stand (waves of 12, 8, 7 and 1 here; the last lands at +90)
    expect(doneTick - pressTick).toBe(451);
    expect(closedTick - doneTick).toBe(150);
    firstPress = pressTick;
    expect(world.vision.sightOf(FRAY, core)).toBe('obscured');
    expect(world.vision.shields!()).toHaveLength(1);

    // damage: 12 hits of 20 (240) on every machine in the open, none on those inside the Core, none on any structure
    for (const o of inRadius) expect(hp(o), `${o.template.id} ${o.id}`).toBe(Math.max(0, before.get(o.id)! - 240));
    expect(inRadius.filter((o) => hp(o) < before.get(o.id)!)).toHaveLength(inRadius.length);
    expect(inRadius.filter((o) => hp(o) === 0).length).toBe(9); // all 12 in the circle but the three tough ones below
    expect(inRadius.filter((o) => hp(o) > 0 && hp(o) === before.get(o.id)! - 240).map((o) => o.template.id).sort()).toEqual(['u2050.Auger', 'u2050.Auger', 'u2050.Mandate']);
    for (const o of garrisoned) expect(hp(o), `inside the Core: ${o.template.id}`).toBe(before.get(o.id));
    expect(ndObjects().filter((o) => isStructure(o) && hp(o) < before.get(o.id)!)).toHaveLength(0);
    expect(hp(core)).toBe(1700);
    // it jumps: machines that stood beyond 120 of the strike were hit too
    const spread = machines.filter((o) => !within(o, target, 120) && hp(o) < before.get(o.id)!);
    expect(spread.length).toBeGreaterThan(0);
    for (const o of spread) expect(hp(o) === 0 || before.get(o.id)! - hp(o) === 240, `${o.template.id} died or took all 12 hits`).toBe(true);
  });

  it('the power reloads (refused until 210 s after the first press), then fires a second time at a spot at the shield edge: opens the hole, damages, and closes', () => {
    const cmd = world.content.commands.get('u2050.Cmd_PowerContagion')!;
    // not ready yet: the button is greyed and a press is refused
    const early = commandButtons(world, FRAY, [launcher.id]).find((b) => b.command === cmd.id)!;
    expect(early.state).not.toBe('active');
    world.enqueue({ type: 'specialPower', player: FRAY, objects: [launcher.id], power: POWER, pos: { x: core.pos.x, y: core.pos.y } });
    expect(step(1).filter((e) => e.type === 'specialPowerFired')).toHaveLength(0);

    // three Null Directive machines 9 cells (360) from the Core on the Fray's side, inside the 10-cell shield, but with the strike's hole reaching past the edge
    const edge = { x: core.pos.x, y: core.pos.y - 360 };
    const stalkers = [0, 1, 2].map((i) => {
      const s = world.create('u2050.Stalker', ND, { x: edge.x - 30 + i * 30, y: edge.y, z: 0 }, 0);
      world.buildComplete(s);
      return s;
    });
    expect(frayCell(edge)).toBe('fogged');
    let ready = false;
    let waited = 0;
    while (!ready && waited < 7000) {
      step(1);
      waited++;
      ready = commandButtons(world, FRAY, [launcher.id]).find((b) => b.command === cmd.id)?.state === 'active';
    }
    expect(ready, 'the power came back').toBe(true);
    expect(world.tick - firstPress).toBe(6301);

    const hp0 = stalkers.map(hp);
    const pressTick = world.tick;
    const fired = press(edge);
    expect(fired.filter((e) => e.type === 'commandRejected')).toHaveLength(0);
    const launch = fired.filter((e) => e.type === 'specialPowerFired');
    expect(launch).toHaveLength(1);
    for (const viewer of [FRAY, ND]) expect(eventsForViewer(world, viewer, launch), `viewer ${viewer}`).toHaveLength(1);
    expect(frayCell(edge)).toBe('clear');
    // 4 cells either side of the strike: toward the base the hole stays inside the shield, past the shield edge there was never a cover to open
    expect(frayCell({ x: edge.x, y: edge.y + 4 * CELL })).toBe('clear');
    expect(frayCell({ x: edge.x, y: edge.y + 6 * CELL })).toBe('fogged');
    let closedTick = -1;
    for (let i = 0; i < 900 && closedTick < 0; i++) {
      step(1);
      if (frayCell(edge) === 'fogged') closedTick = world.tick;
    }
    expect(closedTick - pressTick).toBe(511);
    for (const [i, s] of stalkers.entries()) expect(hp(s), `stalker ${i}`).toBe(Math.max(0, hp0[i]! - 240));
    expect(stalkers.map(hp)).toEqual([0, 0, 0]);
  });

  it('a third strike just outside the shield (440 from the Core, the shield is 400) still opens the part of the hole that overlaps it, and a machine out there is hit', () => {
    const cmd = world.content.commands.get('u2050.Cmd_PowerContagion')!;
    const out = { x: core.pos.x, y: core.pos.y - 440 };
    const stalker = world.create('u2050.Stalker', ND, { x: out.x, y: out.y, z: 0 }, 0);
    world.buildComplete(stalker);
    let waited = 0;
    while (commandButtons(world, FRAY, [launcher.id]).find((b) => b.command === cmd.id)?.state !== 'active' && waited < 7000) { step(1); waited++; }
    expect(waited).toBeLessThan(7000);
    const toward = (cells: number): { x: number; y: number } => ({ x: out.x, y: out.y + cells * CELL });
    expect(frayCell(toward(3))).toBe('fogged'); // 320 from the Core, under the shield
    const fired = press(out);
    expect(fired.filter((e) => e.type === 'specialPowerFired')).toHaveLength(1);
    expect(frayCell(toward(3))).toBe('clear');
    expect(frayCell(toward(6))).toBe('fogged');
    step(700);
    expect(frayCell(toward(3))).toBe('fogged');
    expect(hp(stalker)).toBe(0);
  });
});
