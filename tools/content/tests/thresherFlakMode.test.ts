import { describe, expect, it } from 'vitest';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '@threat-command/sim';
import type { Command, SimEvent, SimObject, World } from '@threat-command/sim';
import { weaponsOf } from '../../../packages/sim/src/combat/slots';
import { commandButtons } from '../../../packages/sim/src/ui/query';
import { U2050_FACTIONS } from '../../../packages/mapkit/cli/u2050Host';
import { toolchain } from './helpers';

const POWER = 'u2050.Ability_ThresherFlakMode';
const BUTTON = 'u2050.Cmd_ThresherFlakMode';
const content = () => compileContent(rulesetFromFiles(toolchain().built.files as never));

function fixture(computer = false) {
  const c = content();
  const map = flat(100, 100);
  const parts = realParts(map, c);
  const world = createSim({
    seed: 11, content: parts.content ?? c, map, factories: parts.factories, services: parts.services, debugCommands: true,
    players: [
      { index: 1, faction: U2050_FACTIONS.Kiln, color: 1, money: 0, type: computer ? 'computer' : 'human', difficulty: 'normal', relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: U2050_FACTIONS.Argent, color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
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

describe('Thresher Flak Mode on authored 2050 rules', () => {
  it('starts in suppression, switches to anti-air on one press and back on the next, free of power', () => {
    const { world } = fixture();
    const t = spawn(world, 'Thresher', 1, 500, 400);
    const w = weaponsOf(t)!;
    for (let i = 0; i < 31; i++) world.step(); // a new unit's powers are ready after a second
    expect([w.def('primary')?.id, w.def('secondary')?.id]).toEqual(['u2050.Weapon_FlakShell', 'u2050.Weapon_FlakBurst']);
    expect(button(world, t.id)).toMatchObject({ state: 'active' });
    expect(button(world, t.id)?.lit).toBeUndefined();
    expect(press(world, t.id)).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: POWER, source: t.id }));
    expect([w.def('primary')?.id, w.def('secondary')?.id]).toEqual(['u2050.Weapon_ThresherFlakPoint', 'u2050.Weapon_ThresherFlakFocus']);
    expect(button(world, t.id)?.lit).toBe(true);
    for (let i = 0; i < 31; i++) world.step(); // the power's 1 s reload
    expect(press(world, t.id)).toContainEqual(expect.objectContaining({ type: 'specialPowerFired', power: POWER }));
    expect([w.def('primary')?.id, w.def('secondary')?.id]).toEqual(['u2050.Weapon_FlakShell', 'u2050.Weapon_FlakBurst']);
    expect(world.players[1]!.energyConsumption).toBe(0);
  });
  it('suppression flak splashes 22 around its aim: a Tote 15 away is hit, a Tote 40 away is not (it was hit at the old 28)', () => {
    const { world } = fixture();
    spawn(world, 'Core', 1, 100, 100);
    const t = spawn(world, 'Thresher', 1, 500, 400);
    const aim = spawn(world, 'Tote', 2, 640, 400);
    const near = spawn(world, 'Tote', 2, 640, 415);
    const far = spawn(world, 'Tote', 2, 640, 440);
    for (let i = 0; i < 31; i++) world.step();
    const hits = new Map<number, number>();
    world.enqueue({ type: 'attackObject', player: 1, objects: [t.id], target: aim.id });
    for (let i = 0; i < 90; i++) for (const e of world.step().events) if (e.type === 'damaged' && e.source === t.id) hits.set(e.victim, (hits.get(e.victim) ?? 0) + e.amount);
    expect(hits.get(aim.id) ?? 0).toBeGreaterThan(0);
    expect(hits.get(near.id) ?? 0).toBeGreaterThan(0);
    expect(hits.get(far.id) ?? 0).toBe(0);
  });

  it('anti-air mode does at least 10 percent more damage (it was 40 before the Kiln balance flak buff, FlakBurst 7 to 10: 49 against 56 in 60 ticks now) to an aircraft in the same time, and drops the ground splash', () => {
    const damageTo = (aa: boolean) => {
      const { world } = fixture();
      spawn(world, 'Core', 1, 100, 100);
      const t = spawn(world, 'Thresher', 1, 500, 400);
      const plane = spawn(world, 'Mantis', 2, 620, 400);
      for (let i = 0; i < 31; i++) world.step();
      if (aa) press(world, t.id);
      world.enqueue({ type: 'attackObject', player: 1, objects: [t.id], target: plane.id });
      let total = 0;
      for (let i = 0; i < 60; i++) for (const e of world.step().events) if (e.type === 'damaged' && e.source === t.id && e.victim === plane.id) total += e.amount;
      return total;
    };
    const standard = damageTo(false);
    const focused = damageTo(true);
    expect(standard).toBeGreaterThan(0);
    expect(focused).toBeGreaterThan(1.1 * standard);
  });

  it('anti-air mode throws no splash at the ground: a Tote beside the aim takes nothing', () => {
    const { world } = fixture();
    spawn(world, 'Core', 1, 100, 100);
    const t = spawn(world, 'Thresher', 1, 500, 400);
    for (let i = 0; i < 31; i++) world.step();
    press(world, t.id);
    const aim = spawn(world, 'Tote', 2, 640, 400); // after the press: the idle Thresher fires at whatever it sees
    const near = spawn(world, 'Tote', 2, 660, 420); // 28 from the aim: inside the splash only if there is one
    world.enqueue({ type: 'attackObject', player: 1, objects: [t.id], target: aim.id });
    let nearHit = 0;
    let aimHit = 0;
    for (let i = 0; i < 90; i++) for (const e of world.step().events) if (e.type === 'damaged' && e.source === t.id) { if (e.victim === near.id) nearHit += e.amount; if (e.victim === aim.id) aimHit += e.amount; }
    expect(aimHit).toBeGreaterThan(0);
    expect(nearHit).toBe(0);
  });

  describe('the Kiln computer', () => {
    const run = (setup: (world: World) => void, ticks = 140) => {
      const { world, parts } = fixture(true);
      spawn(world, 'Core', 1, 100, 100);
      const t = spawn(world, 'Thresher', 1, 500, 400);
      setup(world);
      world.addController(parts.controllers!(1, { difficulty: 'normal' }, world)!);
      const events: SimEvent[] = [];
      for (let i = 0; i < ticks; i++) events.push(...world.step().events);
      return { world, t, events, fired: events.filter((e) => e.type === 'specialPowerFired' && e.power === POWER) };
    };

    it('presses anti-air when an enemy aircraft is near', () => {
      const r = run((w) => { spawn(w, 'Mantis', 2, 760, 400); });
      expect(r.fired.length).toBeGreaterThanOrEqual(1);
      expect(r.fired[0]).toMatchObject({ source: r.t.id });
      expect(weaponsOf(r.t)!.hasWeaponSetCondition?.('flakAir')).toBe(true);
      expect(r.events.filter((e) => e.type === 'commandRejected' && e.commandType === 'specialPower')).toEqual([]);
    });

    it('stays in suppression with no aircraft, or with only ground enemies about', () => {
      const none = run(() => {});
      expect(none.fired).toEqual([]);
      const ground = run((w) => { spawn(w, 'Tote', 2, 640, 400); });
      expect(ground.fired).toEqual([]);
      expect(weaponsOf(ground.t)!.hasWeaponSetCondition?.('flakAir')).toBe(false);
    });

    it('stays in suppression when the aircraft is out of reach, and returns to it when the aircraft is gone', () => {
      const far = run((w) => { spawn(w, 'Mantis', 2, 1100, 400); });
      expect(far.fired).toEqual([]);
      const { world, parts } = fixture(true);
      spawn(world, 'Core', 1, 100, 100);
      const t = spawn(world, 'Thresher', 1, 500, 400);
      const plane = spawn(world, 'Mantis', 2, 760, 400);
      world.addController(parts.controllers!(1, { difficulty: 'normal' }, world)!);
      for (let i = 0; i < 140; i++) world.step();
      expect(weaponsOf(t)!.hasWeaponSetCondition?.('flakAir')).toBe(true);
      world.enqueue({ type: 'debug.kill', player: 2, objects: [plane.id] });
      for (let i = 0; i < 140; i++) world.step();
      expect(weaponsOf(t)!.hasWeaponSetCondition?.('flakAir')).toBe(false);
    });
  });

  it('the Field Manual and the button name the mode', () => {
    const { all, built } = toolchain();
    expect(all.files.get('content/help/u2050/factions/kiln.md')).toContain('Flak Mode: one press swaps wide suppression (the default) for anti-air focus');
    expect(built.labels[BUTTON]).toMatchObject({ label: 'Flak Mode' });
  });
});
