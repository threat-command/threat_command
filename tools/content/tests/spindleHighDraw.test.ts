import { describe, expect, it } from 'vitest';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '@threat-command/sim';
import type { Command, SimEvent, SimObject, World } from '@threat-command/sim';
import { weaponsOf } from '../../../packages/sim/src/combat/slots';
import { commandButtons } from '../../../packages/sim/src/ui/query';
import { U2050_FACTIONS } from '../../../packages/mapkit/cli/u2050Host';
import { toolchain } from './helpers';

const POWER = 'u2050.Ability_SpindleHighDraw';
const BUTTON = 'u2050.Cmd_SpindleHighDraw';
const BASE = 'u2050.Weapon_SpindleRifle';
const HIGH = 'u2050.Weapon_SpindleHighDraw';
const content = () => compileContent(rulesetFromFiles(toolchain().built.files as never));

function fixture(computer = false, opponent: string = U2050_FACTIONS.NullDirective) {
  const c = content();
  const map = flat(100, 100);
  const parts = realParts(map, c);
  const world = createSim({
    seed: 11, content: parts.content ?? c, map, factories: parts.factories, services: parts.services, debugCommands: true,
    players: [
      { index: 1, faction: U2050_FACTIONS.NullDirective, color: 1, money: 0, type: computer ? 'computer' : 'human', difficulty: 'normal', relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: opponent, color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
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

const press = (world: World, ...ids: number[]) => order(world, { type: 'specialPower', player: 1, objects: ids, power: POWER });
const button = (world: World, id: number) => commandButtons(world, 1, [id]).find((b) => b.command === BUTTON);

function armedSpindle(world: World) {
  spawn(world, 'Core', 1, 100, 100);
  spawn(world, 'Reactor', 1, 100, 300);
  spawn(world, 'Stalker', 1, 100, 500); // Its 2 draw must stay on player 1 through either transfer.
  const spindle = spawn(world, 'Spindle', 1, 500, 400);
  expect(press(world, spindle.id)).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: POWER, source: spindle.id }));
  return spindle;
}

function expectSpindle(world: World, spindle: SimObject, owner: 1 | 2, highDraw: boolean, draw: [number, number]) {
  const weapons = weaponsOf(spindle)!;
  expect(spindle.owner).toBe(owner);
  expect(weapons.hasWeaponSetCondition?.('highDraw')).toBe(highDraw);
  expect(weapons.def('primary')).toMatchObject(highDraw ? { id: HIGH, range: 322 } : { id: BASE, range: 230 });
  expect(weapons.rangeOf('primary')).toBe(highDraw ? 319.5 : 227.5);
  expect([world.players[1]!.energyConsumption, world.players[2]!.energyConsumption]).toEqual(draw);
}

describe('Spindle High-Draw on authored 2050 rules', () => {
  it('refuses unaffordable activation, lights while on, and allows manual off with no spare power', () => {
    const { world } = fixture();
    const spindle = spawn(world, 'Spindle', 1, 500, 400);
    const w = weaponsOf(spindle)!;
    expect(w.def('primary')?.id).toBe(BASE);
    expect(w.def('primary')?.range).toBe(230);
    expect(w.rangeOf('primary')).toBe(227.5);
    expect(button(world, spindle.id)).toMatchObject({ state: 'restricted', reason: 'underpowered' });
    expect(press(world, spindle.id)).toContainEqual(expect.objectContaining({ type: 'commandRejected', reason: 'underpowered' }));
    spawn(world, 'Core', 1, 100, 100);
    expect(press(world, spindle.id)).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: POWER }));
    expect(world.players[1]!.energyConsumption).toBe(4);
    expect(w.def('primary')?.id).toBe(HIGH);
    expect(w.def('primary')?.range).toBe(322);
    expect(w.rangeOf('primary')).toBe(319.5);
    expect(button(world, spindle.id)).toMatchObject({ state: 'active', lit: true });
    expect(press(world, spindle.id)).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: POWER }));
    expect(world.players[1]!.energyConsumption).toBe(2);
    expect(w.def('primary')?.id).toBe(BASE);
    expect(button(world, spindle.id)?.lit).toBeUndefined();
  });

  it('preserves the shot gate through activation and brown-out, and leaves ordinary weapons and buttons alone', () => {
    const { world } = fixture();
    const core = spawn(world, 'Core', 1, 100, 100);
    const reactor = spawn(world, 'Reactor', 1, 100, 300);
    const stalker = spawn(world, 'Stalker', 1, 100, 500);
    const unchanged = commandButtons(world, 1, [stalker.id]);
    expect(unchanged).toContainEqual(expect.objectContaining({ command: 'u2050.Cmd_StalkerCapture', state: 'restricted', reason: 'notReady' }));
    const spindle = spawn(world, 'Spindle', 1, 500, 400);
    const target = spawn(world, 'Tote', 2, 670, 400);
    const w = weaponsOf(spindle)!;
    order(world, { type: 'attackObject', player: 1, objects: [spindle.id], target: target.id });
    for (let t = 0; t < 30 && w.lastShotTick('primary') < 0; t++) world.step();
    const oldGate = w.nextShotTick('primary');
    expect(w.lastShotTick('primary')).toBeGreaterThanOrEqual(0);
    expect(oldGate - w.lastShotTick('primary')).toBe(60);
    press(world, spindle.id);
    expect(w.nextShotTick('primary')).toBe(oldGate);
    expect(w.def('primary')?.id).toBe(HIGH);
    expect(button(world, spindle.id)?.lit).toBe(true);
    expect(world.players[1]!.energyConsumption).toBe(6);
    order(world, { type: 'debug.kill', player: 1, objects: [reactor.id] });
    expect(world.players[1]!.energyConsumption).toBe(4);
    expect(world.players[1]!.brownOut).toBe(false); // The shed alone left enough for all base draws.
    expect(w.def('primary')?.id).toBe(BASE);
    expect(w.nextShotTick('primary')).toBe(oldGate);
    expect(button(world, spindle.id)).toMatchObject({ state: 'restricted', reason: 'underpowered' });
    expect(button(world, spindle.id)?.lit).toBeUndefined();
    expect(commandButtons(world, 1, [stalker.id])).toEqual(unchanged);
    expect(weaponsOf(stalker)?.def('primary')?.id).toBe('u2050.Weapon_StalkerRifle');
    // The already-fired round still lands as a standard shot after both switches.
    for (let t = 0; t < 20 && target.slots.body?.health === 200; t++) world.step();
    expect(target.slots.body?.health).toBeCloseTo(191.36, 3);
    order(world, { type: 'debug.kill', player: 1, objects: [core.id] });
    expect(world.players[1]!.brownoutTier).toBe(2);
  });

  it('deals 40 damage to a light vehicle and detaches the surcharge when the armed unit dies', () => {
    const { world } = fixture();
    spawn(world, 'Core', 1, 100, 100);
    const spindle = spawn(world, 'Spindle', 1, 500, 400);
    expect(press(world, spindle.id)).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: POWER }));
    const target = spawn(world, 'Tote', 2, 670, 400);
    order(world, { type: 'attackObject', player: 1, objects: [spindle.id], target: target.id });
    for (let t = 0; t < 60 && target.slots.body?.health === 200; t++) world.step();
    expect(target.slots.body?.health).toBe(160);
    order(world, { type: 'debug.kill', player: 1, objects: [spindle.id] });
    expect(world.players[1]!.energyConsumption).toBe(0);
  });

  it('clears High-Draw on permanent capture and moves only base upkeep to another Null Directive owner', () => {
    const { world } = fixture();
    spawn(world, 'Reactor', 2, 900, 100); // Enough headroom even for High-Draw, so brown-out cannot hide a bad transfer.
    spawn(world, 'Mite', 2, 900, 300);
    const spindle = armedSpindle(world);
    expectSpindle(world, spindle, 1, true, [6, 1]);

    // Infantry capture orders target structures, not the Spindle. Use the real permanent owner-change path.
    expect(world.changeOwner(spindle, 2, 'capture')).toBe(true);
    expect(world.step().events).toContainEqual(expect.objectContaining({ type: 'ownerChanged', id: spindle.id, from: 1, to: 2, reason: 'capture' }));
    expectSpindle(world, spindle, 2, false, [2, 3]);
  });

  it('clears High-Draw during the Jack’s Override, charges Fray nothing, and restores only base upkeep on reversion', () => {
    const { world } = fixture(false, U2050_FACTIONS.Fray);
    const jack = spawn(world, 'Jack', 2, 600, 400);
    // Let the Jack's 45-second initial cooldown finish before spawning the opposing rifle.
    for (let t = 0; t < 45 * 30; t++) world.step();
    const spindle = armedSpindle(world);
    expectSpindle(world, spindle, 1, true, [6, 0]);

    const power = 'u2050.Ability_JackJackOverride';
    const events = order(world, { type: 'specialPower', player: 2, objects: [jack.id], power, target: spindle.id });
    expect(events).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', player: 2, power, source: jack.id }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'ownerChanged', id: spindle.id, from: 1, to: 2, reason: 'override' }));
    expectSpindle(world, spindle, 2, false, [2, 0]);

    // The authored 30-second hold expires 900 ticks after the cast, not before.
    for (let t = 0; t < 899; t++) world.step();
    expectSpindle(world, spindle, 2, false, [2, 0]);
    expect(world.step().events).toContainEqual(expect.objectContaining({ type: 'ownerChanged', id: spindle.id, from: 2, to: 1, reason: 'revert' }));
    expectSpindle(world, spindle, 1, false, [4, 0]);
  });

  it('the shipped Null Directive controller presses High-Draw and fires it at a visible vehicle', () => {
    const { world, parts } = fixture(true);
    spawn(world, 'Core', 1, 100, 100);
    spawn(world, 'Reactor', 1, 100, 300);
    const spindle = spawn(world, 'Spindle', 1, 500, 400);
    const target = spawn(world, 'Tote', 2, 670, 400);
    const controller = parts.controllers?.(1, { difficulty: 'normal' }, world);
    expect(controller).toBeTruthy();
    world.addController(controller!);
    const events: SimEvent[] = [];
    for (let t = 0; t < 100; t++) events.push(...world.step().events);
    expect(events).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', player: 1, power: POWER, source: spindle.id }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'damaged', source: spindle.id, victim: target.id, amount: 40 }));
  });

  it('two Spindles in reach with spare power for one: the controller presses one and no press is refused', () => {
    const { world, parts } = fixture(true);
    spawn(world, 'Core', 1, 100, 100);
    spawn(world, 'Reactor', 1, 100, 300);
    // The controller looks at a unit every 15 ticks, by id: two Spindles whose ids are 15 apart are looked at in the same tick, which is when both saw the same spare power.
    const first = spawn(world, 'Spindle', 1, 500, 380);
    for (let i = 0; i < 14; i++) spawn(world, 'Tote', 1, 60 + 40 * i, 960);
    const near = [first, spawn(world, 'Spindle', 1, 500, 420)];
    expect((near[1]!.id - near[0]!.id) % 15).toBe(0);
    const spare = () => world.players[1]!.energyProduction - world.players[1]!.energyConsumption;
    for (let i = 0; spare() < 2; i++) spawn(world, 'Reactor', 1, 100 + 120 * i, 600); // the padding draws power too
    for (let i = 0; spare() >= 4; i++) spawn(world, 'Spindle', 1, 60 + 40 * i, 900); // out of reach of the Tote; each draws 2
    expect(spare()).toBeGreaterThanOrEqual(2);
    expect(spare()).toBeLessThan(4);
    spawn(world, 'Tote', 2, 670, 400);
    world.addController(parts.controllers!(1, { difficulty: 'normal' }, world)!);
    const events: SimEvent[] = [];
    for (let t = 0; t < 100; t++) events.push(...world.step().events);
    const fired = events.filter((e) => e.type === 'specialPowerFired' && e.power === POWER);
    expect(fired.length).toBe(1);
    expect(near.map((o) => o.id)).toContain((fired[0] as { source: number }).source);
    expect(events.filter((e) => e.type === 'commandRejected' && e.commandType === 'specialPower')).toEqual([]);
  });

  it('generates a matching Field Manual line and names the command', () => {
    const { all, built } = toolchain();
    expect(all.files.get('content/help/u2050/factions/null-directive.md')).toContain('High-Draw: costs 2 extra power, extends range from 230 to 322');
    expect(built.labels[BUTTON]).toMatchObject({ label: 'High-Draw', tip: expect.stringContaining('Switches off in a brown-out') });
  });
});
