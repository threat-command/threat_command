import { describe, expect, it } from 'vitest';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '@threat-command/sim';
import type { Command, SimEvent, SimObject, World } from '@threat-command/sim';
import { weaponsOf } from '../../../packages/sim/src/combat/slots';
import { commandButtons } from '../../../packages/sim/src/ui/query';
import { U2050_FACTIONS } from '../../../packages/mapkit/cli/u2050Host';
import { toolchain } from './helpers';

const OVERDRAW = 'u2050.Ability_MandateOverdraw';
const POUNCE = 'u2050.Ability_RipperPounce';
const ROCKETS = 'u2050.Weapon_MandateRockets';
const FAST_ROCKETS = 'u2050.Weapon_MandateOverdraw';
const content = () => compileContent(rulesetFromFiles(toolchain().built.files as never));

function fixture(computer = false) {
  const c = content();
  const map = flat(100, 100);
  const parts = realParts(map, c);
  const world = createSim({
    seed: 11, content: parts.content ?? c, map, factories: parts.factories, services: parts.services, debugCommands: true,
    players: [
      { index: 1, faction: U2050_FACTIONS.NullDirective, color: 1, money: 0, type: computer ? 'computer' : 'human', difficulty: 'normal', relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: U2050_FACTIONS.NullDirective, color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
    ],
  });
  parts.bind?.(world);
  return { world, parts };
}

function spawn(world: World, name: string, owner: 1 | 2, x: number, y: number) {
  world.enqueue({ type: 'debug.spawn', player: owner, template: `u2050.${name}`, owner, pos: { x, y, z: 0 }, yaw: 0 });
  const event = world.step().events.find((e) => e.type === 'objectCreated' && e.template === `u2050.${name}`);
  if (event?.type !== 'objectCreated') throw new Error(`Failed to spawn ${name}`);
  return world.get(event.id)!;
}

function order(world: World, command: Command) {
  world.enqueue(command);
  return world.step().events;
}

const pressOverdraw = (world: World, id: number) => order(world, { type: 'specialPower', player: 1, objects: [id], power: OVERDRAW });
const overdrawButton = (world: World, id: number) => commandButtons(world, 1, [id]).find((b) => b.command === 'u2050.Cmd_MandateOverdraw');
const consumption = (world: World) => world.players[1]!.energyConsumption;

/** A grid with room for a Mandate (6) and its Overdraw (6) and nothing else. */
function powered(world: World, reactors = 2) {
  spawn(world, 'Core', 1, 100, 100);
  const made: SimObject[] = [];
  for (let i = 0; i < reactors; i++) made.push(spawn(world, 'Reactor', 1, 100, 300 + 200 * i));
  return made;
}

/** Rocket shots the Mandate fires in `ticks`, at a Core it has been ordered to attack. */
function rocketShots(world: World, mandate: SimObject, ticks: number) {
  const target = spawn(world, 'Core', 2, 660, 400);
  order(world, { type: 'attackObject', player: 1, objects: [mandate.id], target: target.id });
  let shots = 0;
  for (let t = 0; t < ticks; t++) for (const e of world.step().events) if (e.type === 'weaponFired' && e.source === mandate.id && e.slot === 'secondary') shots++;
  return shots;
}

describe('Mandate Overdraw on authored 2050 rules', () => {
  it('costs 6 extra power, is refused without it, lights while on, and goes off by hand', () => {
    const { world } = fixture();
    const mandate = spawn(world, 'Mandate', 1, 500, 400);
    const w = weaponsOf(mandate)!;
    expect(w.def('secondary')?.id).toBe(ROCKETS);
    expect(overdrawButton(world, mandate.id)).toMatchObject({ state: 'restricted', reason: 'underpowered' });
    expect(pressOverdraw(world, mandate.id)).toContainEqual(expect.objectContaining({ type: 'commandRejected', reason: 'underpowered' }));
    powered(world);
    expect(consumption(world)).toBe(6);
    expect(pressOverdraw(world, mandate.id)).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: OVERDRAW }));
    expect(consumption(world)).toBe(12);
    expect(w.def('secondary')?.id).toBe(FAST_ROCKETS);
    expect(w.def('primary')?.id).toBe('u2050.Weapon_MandateGun'); // The rotary gun is not part of the mode.
    expect(overdrawButton(world, mandate.id)).toMatchObject({ state: 'active', lit: true });
    expect(pressOverdraw(world, mandate.id)).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: OVERDRAW }));
    expect(consumption(world)).toBe(6);
    expect(w.def('secondary')?.id).toBe(ROCKETS);
  });

  it('raises the rate of rocket fire by half', () => {
    const base = fixture();
    powered(base.world);
    const standard = rocketShots(base.world, spawn(base.world, 'Mandate', 1, 500, 400), 180);
    const fast = fixture();
    powered(fast.world);
    const mandate = spawn(fast.world, 'Mandate', 1, 500, 400);
    pressOverdraw(fast.world, mandate.id);
    const faster = rocketShots(fast.world, mandate, 180);
    expect(standard).toBe(4);
    expect(faster).toBe(6);
  });

  it('switches off before a brown-out is worked out, and recovery does not turn it back on', () => {
    const { world } = fixture();
    powered(world); // Core 4 + 2 Reactors 12 = 16 power
    const mandate = spawn(world, 'Mandate', 1, 500, 400);
    pressOverdraw(world, mandate.id);
    expect(world.players[1]!.energyProduction).toBe(16);
    expect(consumption(world)).toBe(12);
    spawn(world, 'Stalker', 1, 100, 700); // Draw 2 more: 14 against 16
    spawn(world, 'Stalker', 1, 100, 760); // 16 against 16
    expect(consumption(world)).toBe(16);
    spawn(world, 'Stalker', 1, 100, 820); // 18 against 16
    // The mode is shed first, which leaves 12 against 16, so no brown-out tier is entered.
    expect(consumption(world)).toBe(12);
    expect(world.players[1]!.brownOut).toBe(false);
    expect(weaponsOf(mandate)!.def('secondary')?.id).toBe(ROCKETS);
    expect(overdrawButton(world, mandate.id)?.lit).toBeUndefined();
    spawn(world, 'Reactor', 1, 100, 900); // Power is back in plenty: the mode stays off
    for (let t = 0; t < 30; t++) world.step();
    expect(world.players[1]!.energyProduction).toBe(22);
    expect(consumption(world)).toBe(12);
    expect(weaponsOf(mandate)!.def('secondary')?.id).toBe(ROCKETS);
  });

  it('is pressed by the shipped controller for a visible vehicle in rocket reach, and not for nothing', () => {
    const { world, parts } = fixture(true);
    powered(world);
    const mandate = spawn(world, 'Mandate', 1, 500, 400);
    world.addController(parts.controllers!(1, { difficulty: 'normal' }, world)!);
    const idle: SimEvent[] = [];
    for (let t = 0; t < 100; t++) idle.push(...world.step().events);
    expect(idle).not.toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: OVERDRAW }));
    spawn(world, 'Tote', 2, 695, 400); // 195 away: in reach of the rockets (190 and the two radii), out of reach of the gun (140)
    const events: SimEvent[] = [];
    for (let t = 0; t < 100; t++) events.push(...world.step().events);
    expect(events).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', player: 1, power: OVERDRAW, source: mandate.id }));
    expect(consumption(world)).toBeGreaterThanOrEqual(10);
  });
});

describe('Ripper saws and Pounce on authored 2050 rules', () => {
  /** The damage of the first saw hit on a victim, or 0 when it takes none in 90 ticks. */
  function sawHit(victim: string) {
    const { world } = fixture();
    const ripper = spawn(world, 'Ripper', 1, 500, 400);
    const target = spawn(world, victim, 2, 520, 400);
    const events = order(world, { type: 'attackObject', player: 1, objects: [ripper.id], target: target.id });
    for (let t = 0; t < 90; t++) events.push(...world.step().events);
    const hit = events.find((e) => e.type === 'damaged' && e.source === ripper.id && e.victim === target.id);
    return hit?.type === 'damaged' ? hit.amount : 0;
  }

  it('the saws hurt a light vehicle (3), a heavy one by three quarters (2.25), infantry as before (14), and not a building', () => {
    expect(sawHit('Tote')).toBe(3);
    expect(sawHit('Mandate')).toBe(2.25);
    expect(sawHit('Stalker')).toBe(14);
    expect(sawHit('Core')).toBe(0);
  });


  it('Pounce carries the Ripper toward a target within 120, and refuses one beyond it', () => {
    const { world } = fixture();
    const ripper = spawn(world, 'Ripper', 1, 500, 400);
    for (let t = 0; t < 750; t++) world.step(); // the power charges for 25 seconds first
    const press = (x: number) => order(world, { type: 'specialPower', player: 1, objects: [ripper.id], power: POUNCE, pos: { x, y: 400 } });
    expect(press(700)).toContainEqual(expect.objectContaining({ type: 'commandRejected', reason: 'invalidTarget' }));
    expect(ripper.pos.x).toBe(500);
    expect(press(610)).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: POUNCE, source: ripper.id }));
    for (let t = 0; t < 60; t++) world.step();
    expect(ripper.pos.x).toBeGreaterThan(590);
    expect(ripper.pos.x).toBeLessThan(630);
    expect(ripper.layer).toBe('ground');
    expect(press(500)).toContainEqual(expect.objectContaining({ type: 'commandRejected', reason: 'notReady' })); // reloading
  });

  it('the shipped controller pounces on a visible enemy 50 to 110 away, and not on one at saw reach', () => {
    const run = (preyX: number) => {
      const { world, parts } = fixture(true);
      spawn(world, 'Core', 1, 100, 100);
      const ripper = spawn(world, 'Ripper', 1, 500, 400);
      for (let t = 0; t < 750; t++) world.step(); // the power charges for 25 seconds first
      spawn(world, 'Stalker', 2, preyX, 400);
      world.addController(parts.controllers!(1, { difficulty: 'normal' }, world)!);
      const events: SimEvent[] = [];
      for (let t = 0; t < 45; t++) events.push(...world.step().events);
      return { events, ripper };
    };
    const near = run(520);
    expect(near.events).not.toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: POUNCE }));
    const far = run(590);
    expect(far.events).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', player: 1, power: POUNCE, source: far.ripper.id }));
    expect(far.ripper.pos.x).toBeGreaterThan(540);
  });
});
