// WP1 of docs/plans/null-directive-completion.md: the five later Null Directive entries (Spindle, Phalanx, Auger, Mandate, Blackout) on stand-in art, the tier gate
// (the Core upgrade Escalation Protocol), the power each unit draws, and the Mandate's two weapons. Run on the committed 2050 ruleset in the real sim.
import { describe, expect, it } from 'vitest';
import { canMakeUnit, createSim, flat, realParts } from '@threat-command/sim';
import type { SimObject, World } from '@threat-command/sim';
import { canBuild } from '../../../packages/sim/src/commands/availability';
import { U2050_FACTIONS, u2050Content } from '../../../packages/mapkit/cli/u2050Host';
import { entriesOf, objectOf, toolchain } from './helpers';

type Any = Record<string, any>;
const GATE = 'u2050.Upgrade_EscalationProtocol';
const UNITS = ['Spindle', 'Phalanx', 'Auger', 'Mandate'];

function newWorld(): World {
  const content = u2050Content();
  const map = flat(160, 100);
  const parts = realParts(map, content);
  const world = createSim({
    seed: 1, content: parts.content ?? content, map,
    players: [
      { index: 1, faction: U2050_FACTIONS.NullDirective, color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: U2050_FACTIONS.Argent, color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
    ],
    factories: parts.factories, services: parts.services, debugCommands: true,
  });
  parts.bind?.(world);
  return world;
}

function spawn(world: World, template: string, owner: 1 | 2, x: number, y = 500): SimObject {
  const before = new Set(world.objects().map((o) => o.id));
  world.enqueue({ type: 'debug.spawn', player: owner, template: `u2050.${template}`, owner, pos: { x, y, z: 0 }, yaw: 0 });
  world.step();
  const made = world.objects().filter((o) => !before.has(o.id) && o.template.id === `u2050.${template}`);
  expect(made, template).toHaveLength(1);
  return made[0]!;
}

describe('the roster scaffold', () => {
  it('the ruleset has the five entries, each in the Null Directive roster', () => {
    const { built } = toolchain();
    for (const id of [...UNITS, 'Blackout']) {
      expect(objectOf(built, `u2050.${id}`).faction, id).toBe('u2050.FactionNullDirective');
      expect(built.roster.objects, id).toContain(`u2050.${id}`);
    }
  });

  it('Escalation Protocol is a $2,000, 45 s player upgrade bought at the Core, and the four units are on the Fabricator\'s bar and the Blackout on the Assembler\'s', () => {
    const { built } = toolchain();
    expect(entriesOf(built, 'upgrades').find((u) => u['id'] === GATE)).toMatchObject({ type: 'player', cost: { money: 2000, buildTimeSec: 45 } });
    const sets = entriesOf(built, 'commandSets') as Any[];
    const commandsOf = (set: string): string[] => sets.find((s) => s['id'] === set)!.slots.map((s: Any) => s.command);
    expect(commandsOf('u2050.Set_Core')).toContain('u2050.Cmd_UpgradeEscalationProtocol');
    for (const u of UNITS) expect(commandsOf('u2050.Set_Fabricator')).toContain(`u2050.Cmd_Train${u}`);
    expect(commandsOf('u2050.Set_Assembler')).toContain('u2050.Cmd_BuildBlackout');
    // nothing else waits for it, and each of the five waits for it alone
    // (a general that gives the unit up adds its own `withoutUpgrade` row, N8)
    for (const id of [...UNITS, 'Blackout']) expect(objectOf(built, `u2050.${id}`).prerequisites.filter((p: Any) => !String(p.withoutUpgrade ?? '').startsWith('u2050.Upgrade_General')), id).toEqual([{ upgrade: GATE }]);
  });

  it('the Blackout is one per player', () => {
    expect(objectOf(toolchain().built, 'u2050.Blackout')).toMatchObject({ maxSimultaneousOfType: 1, cost: { money: 3500 } });
  });
});

describe('the tier gate', () => {
  it('a Fabricator refuses each of the four units with needsUpgrade, and builds each once the player owns Escalation Protocol', () => {
    const world = newWorld();
    const fabricator = spawn(world, 'Fabricator', 1, 300);
    for (const u of UNITS) expect(canMakeUnit(world, fabricator, world.content.template(`u2050.${u}`)!), u).toBe('needsUpgrade');
    // a unit that is not gated stays available
    expect(canMakeUnit(world, fabricator, world.content.template('u2050.Stalker')!)).toBeNull();
    world.services.economy.addPlayerUpgrade(1, GATE);
    for (const u of UNITS) expect(canMakeUnit(world, fabricator, world.content.template(`u2050.${u}`)!), u).toBeNull();
    // the gate is the player's: the other player's gate state does not matter
    expect(canMakeUnit(world, spawn(world, 'Fabricator', 1, 400), world.content.template('u2050.Mandate')!)).toBeNull();
  });

  it('a Mandate comes out of the Fabricator when it is queued (the exit takes a unit this size)', () => {
    const world = newWorld();
    world.services.economy.addPlayerUpgrade(1, GATE);
    const fabricator = spawn(world, 'Fabricator', 1, 300);
    world.enqueue({ type: 'debug.complete', player: 1, objects: [fabricator.id] });
    world.step();
    world.enqueue({ type: 'train', player: 1, objects: [fabricator.id], template: 'u2050.Mandate' });
    for (let t = 0; t < 30 * 30 && !world.objects().some((o) => o.template.id === 'u2050.Mandate'); t++) world.step();
    expect(world.objects().filter((o) => o.template.id === 'u2050.Mandate' && o.owner === 1)).toHaveLength(1);
  });

  it('an Assembler refuses the Blackout with needsUpgrade, and may place it once the player owns Escalation Protocol', () => {
    const world = newWorld();
    const blackout = world.content.template('u2050.Blackout')!;
    expect(canBuild(world, 1, blackout)).toBe('needsUpgrade');
    world.services.economy.addPlayerUpgrade(1, GATE);
    expect(canBuild(world, 1, blackout)).toBeNull();
    spawn(world, 'Blackout', 1, 700);
    expect(canBuild(world, 1, blackout)).toBe('maxSimultaneous');
  });
});

describe('power draw', () => {
  it.each([['Spindle', 2], ['Phalanx', 3], ['Auger', 3], ['Mandate', 6]] as const)('a %s draws %i for as long as it lives', (name, draw) => {
    const world = newWorld();
    const base = world.players[1]!.energyConsumption;
    const unit = spawn(world, name, 1, 300);
    expect(world.players[1]!.energyConsumption - base).toBe(draw);
    world.enqueue({ type: 'debug.kill', player: 1, objects: [unit.id] });
    for (let t = 0; t < 120; t++) world.step();
    expect(world.players[1]!.energyConsumption).toBe(base);
  });
});

describe('the Mandate\'s two weapons', () => {
  it('shoots infantry with the gun, and a vehicle and an aircraft with the rockets', () => {
    const world = newWorld();
    const mandate = spawn(world, 'Mandate', 1, 300);
    const weapons = (mandate.slots as Any).weapons;
    const aim = (o: SimObject): string | null => weapons.chooseFor({ kind: 'object', id: o.id });
    expect(aim(spawn(world, 'Warden', 2, 400, 520))).toBe('primary'); // Argent infantry: the gun
    expect(aim(spawn(world, 'Sabre', 2, 400, 560))).toBe('secondary'); // a tank: the rockets
    expect(aim(spawn(world, 'Shrike', 2, 400, 600))).toBe('secondary'); // an aircraft: only the rockets can hit it
  });
});
