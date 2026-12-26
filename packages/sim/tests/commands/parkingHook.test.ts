// The `noParking` hook of command availability (Milestone 6 plan 6.2, 7.2): a producer with a parking slot (WP-B's `parkingPlace` fills `obj.slots.parking`)
// that has no free place for the aircraft refuses it; the control bar shows the same reason. Until WP-B lands, this test installs a stand-in slot.
import { describe, expect, it } from 'vitest';
import type { ParkingSlot, SimEvent, TemplateDef } from '../../src';
import { canMakeUnit, commandButtons } from '../../src';
import { skirmishWorld } from '../fixtures/skirmishWorld';

function airfield(free: (t: TemplateDef) => boolean) {
  const s = skirmishWorld();
  s.create('fx.CommandCenter', 1, 150, 150);
  s.create('fx.SupplyCenter', 1, 250, 150); // the airfield's prerequisite
  const af = s.create('fx.Airfield', 1, 350, 150);
  const slot: ParkingSlot = { hasAvailableSpaceFor: (t) => free(t) };
  af.slots.parking = slot;
  s.step();
  return { s, af };
}

describe('noParking', () => {
  it('canMakeUnit refuses an aircraft when the slot has no space, accepts it when it has, and asks the slot with the template', () => {
    const asked: string[] = [];
    let space = false;
    const { s, af } = airfield((t) => { asked.push(t.id); return space; });
    const jet = s.world.content.template('fx.Jet')!;
    expect(canMakeUnit(s.world, af, jet)).toBe('noParking');
    space = true;
    expect(canMakeUnit(s.world, af, jet)).toBeNull();
    expect(asked).toEqual(['fx.Jet', 'fx.Jet']);
  });

  it('the train command is rejected noParking and nothing is queued or paid', () => {
    const { s, af } = airfield(() => false);
    const money = s.world.players[1]!.money;
    s.world.enqueue({ type: 'train', player: 1, objects: [af.id], template: 'fx.Jet' });
    const r = s.world.step();
    expect(r.events.filter((e): e is Extract<SimEvent, { type: 'commandRejected' }> => e.type === 'commandRejected').map((e) => [e.commandType, e.reason])).toEqual([['train', 'noParking']]);
    expect(r.events.some((e) => e.type === 'productionQueued')).toBe(false);
    expect(s.world.players[1]!.money).toBe(money);
  });

  it('the button is restricted with the reason, and a producer without a parking slot is unaffected', () => {
    const { s, af } = airfield(() => false);
    expect(commandButtons(s.world, 1, [af.id]).find((b) => b.command === 'fx.CmdTrainJet')).toMatchObject({ state: 'restricted', reason: 'noParking' });
    delete af.slots.parking;
    expect(commandButtons(s.world, 1, [af.id]).find((b) => b.command === 'fx.CmdTrainJet')).toMatchObject({ state: 'active' });
  });

  it('the money check still follows the parking check: no space is reported before no money', () => {
    const { s, af } = airfield(() => false);
    s.world.players[1]!.money = 0;
    expect(canMakeUnit(s.world, af, s.world.content.template('fx.Jet')!)).toBe('noParking');
  });
});
