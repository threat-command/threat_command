// death.ejectPilot and pilotFindVehicle (docs/components/pilots.md). A destroyed ground vehicle makes a pilot; the computer player's pilot (scan every 1,000 ms = 30 ticks, range 200)
// walks into the nearest friendly ground vehicle that can still gain a level (the crate.veterancy module promotes it on the collision) and is spent; a human's pilot waits for orders.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup } from '../../src';
import { experienceOf } from '../../src/combat/slots';
import { cWorld } from '../fixtures/m6bCWorld';

const computer: PlayerSetup[] = [
  { index: 1, faction: 'fx.FactionUsa', color: 1, money: 0, type: 'computer', relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.FactionChina', color: 2, money: 0 },
];

describe('death.ejectPilot', () => {
  it('a vehicle destroyed on the ground leaves a pilot of its owner at its position', () => {
    const w = cWorld();
    const tank = w.spawn('fxc.PilotTank', 1, 400, 400);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [tank.id] });
    w.step(2);
    const pilots = w.world.objects().filter((o) => o.template.id === 'fxc.Pilot');
    expect(pilots.length).toBe(1);
    expect(pilots[0]!.owner).toBe(1);
    expect(Math.abs(pilots[0]!.pos.x - 400) + Math.abs(pilots[0]!.pos.y - 400)).toBeLessThan(5);
  });

  it('inherits the veterancy of the dead vehicle', () => {
    const w = cWorld();
    const tank = w.spawn('fxc.PilotTank', 1, 400, 400);
    experienceOf(tank)!.setLevel('elite');
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [tank.id] });
    w.step(2);
    const pilot = w.world.objects().find((o) => o.template.id === 'fxc.Pilot')!;
    expect(experienceOf(pilot)!.level).toBe('elite');
  });

  it('a vehicle that is not significantly above the ground uses the ground list; one in the air uses the air list (none here: no pilot)', () => {
    const w = cWorld();
    const tank = w.spawn('fxc.PilotTank', 1, 400, 400);
    tank.pos.z = 80;
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [tank.id] });
    w.step(2);
    expect(w.world.objects().filter((o) => o.template.id === 'fxc.Pilot').length).toBe(0);
  });
});

describe('pilotFindVehicle', () => {
  it('the computer\'s pilot walks into a friendly vehicle and promotes it one level; the pilot is used up', () => {
    const w = cWorld({ players: computer });
    const dying = w.spawn('fxc.PilotTank', 1, 400, 400);
    const friend = w.spawn('fxc.PilotTank', 1, 470, 400);
    expect(experienceOf(friend)!.level).toBe('regular');
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [dying.id] });
    w.until(() => experienceOf(friend)!.level !== 'regular', 600);
    expect(experienceOf(friend)!.level).toBe('veteran');
    w.step(5);
    expect(w.world.objects().filter((o) => o.template.id === 'fxc.Pilot').length).toBe(0);
  });

  it('skips a vehicle with less than half its health, an enemy vehicle and one already heroic', () => {
    const w = cWorld({ players: computer });
    const dying = w.spawn('fxc.PilotTank', 1, 400, 400);
    const hurt = w.spawn('fxc.PilotTank', 1, 440, 400);
    hurt.slots.body!.changeHealth(-200); // 100 of 300: under half
    const enemy = w.spawn('fxc.PilotTank', 2, 400, 450);
    const maxed = w.spawn('fxc.PilotTank', 1, 400, 350);
    experienceOf(maxed)!.setLevel('heroic');
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [dying.id] });
    w.step(400);
    expect(experienceOf(hurt)!.level).toBe('regular');
    expect(experienceOf(enemy)!.level).toBe('regular');
    expect(w.world.objects().filter((o) => o.template.id === 'fxc.Pilot').length).toBe(1);
  });

  it('a human player\'s pilot stays where it is', () => {
    const w = cWorld();
    const dying = w.spawn('fxc.PilotTank', 1, 400, 400);
    const friend = w.spawn('fxc.PilotTank', 1, 470, 400);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [dying.id] });
    w.step(200);
    expect(experienceOf(friend)!.level).toBe('regular');
    expect(w.world.objects().filter((o) => o.template.id === 'fxc.Pilot').length).toBe(1);
  });
});
