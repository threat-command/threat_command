// Relay Drop (FI-7 A1, docs/components/drop-site.md) on the real 2050 rules: the verdict of `power.dropSite` (a legal spot for the pylon, and nothing the network could smuggle in), what a press
// makes, and the temporary anchor. Hard-coded expected values. The scenario packages/sim/scenarios/u2050/powers/argent/relay-drop.json proves the Mesh range end to end.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import { u2050World } from '../fixtures/u2050';

const POWER = 'u2050.Power_RelayDrop';
const ARGENT = 1;

function scene() {
  const w = u2050World(5);
  const hub = w.make('u2050.CommandHub', ARGENT, 300, 300);
  // the card is bought as a player buys it (the grant starts the power ready)
  w.world.enqueue({ type: 'debug.addSkillPoints', player: ARGENT, to: ARGENT, amount: 4000 } as never);
  w.run(5);
  w.world.enqueue({ type: 'purchaseScience', player: ARGENT, science: 'u2050.Science_Card_Standard_R2_RelayDrop' } as never);
  w.run(2);
  const verdict = (target: Record<string, unknown>) => powerTargetVerdict(w.world, ARGENT, powerButton(w.world, hub, POWER)!, target, hub);
  const count = (template: string): number => w.world.objects().filter((o: SimObject) => o.template.id === template && o.owner === ARGENT).length;
  return { w, hub, verdict, count };
}

describe('the verdict: a legal spot for the pylon', () => {
  it('open ground is accepted', () => {
    expect(scene().verdict({ pos: { x: 1500, y: 1500 } })).toBeNull();
  });

  it('on top of the Command Hub is refused illegalLocation', () => {
    expect(scene().verdict({ pos: { x: 300, y: 300 } })).toBe('illegalLocation');
  });

  it('a spot on an enemy structure is refused illegalLocation too', () => {
    const s = scene();
    s.w.make('u2050.Depot', 2, 1500, 1500);
    expect(s.verdict({ pos: { x: 1500, y: 1500 } })).toBe('illegalLocation');
  });

  it('an object target, a missing point and a non-finite point are invalidTarget, read before any lookup', () => {
    const s = scene();
    expect(s.verdict({ obj: s.hub.id })).toBe('invalidTarget');
    expect(s.verdict({})).toBe('invalidTarget');
    expect(s.verdict({ pos: { x: Number.NaN, y: 10 } })).toBe('invalidTarget');
    expect(s.verdict({ pos: { x: '1500', y: 1500 } })).toBe('invalidTarget');
  });
});

describe('the press', () => {
  it('makes a Relay Pylon, two Kites and the anchor at the spot, owned by the caster, and the anchor lapses after 90 s while the pylon stays', () => {
    const s = scene();
    s.w.world.enqueue({ type: 'specialPower', player: ARGENT, objects: [s.hub.id], power: POWER, pos: { x: 1500, y: 1500 } } as never);
    s.w.run(3);
    expect(s.count('u2050.RelayPylon')).toBe(1);
    expect(s.count('u2050.Kite')).toBe(2);
    expect(s.count('u2050.RelayDropAnchor')).toBe(1);
    const pylon = s.w.world.objects().find((o) => o.template.id === 'u2050.RelayPylon')!;
    expect([pylon.pos.x, pylon.pos.y]).toEqual([1500, 1500]);
    s.w.run(90 * 30 - 20);
    expect(s.count('u2050.RelayDropAnchor'), 'the anchor is still there just before 90 s').toBe(1);
    s.w.run(60);
    expect(s.count('u2050.RelayDropAnchor'), 'and gone just after').toBe(0);
    expect(s.count('u2050.RelayPylon'), 'the pylon stays').toBe(1);
  });

  it('Skyward drops the pylon and two Talons: its own ladder card selects the Talons creation list; Standard keeps two Kites', () => {
    const w = u2050World(5, undefined, 300, undefined, [
      { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, upgrades: ['u2050.Upgrade_GeneralSkyward'], relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
      { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
      { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
    ]);
    const hub = w.make('u2050.CommandHub', ARGENT, 300, 300);
    w.world.enqueue({ type: 'debug.addSkillPoints', player: ARGENT, to: ARGENT, amount: 4000 } as never);
    w.run(5);
    w.world.enqueue({ type: 'purchaseScience', player: ARGENT, science: 'u2050.Science_Card_Skyward_R3_RelayDrop' } as never);
    w.run(2);
    expect(w.world.players[ARGENT]!.sciences.has('u2050.Science_Card_Skyward_R3_RelayDrop')).toBe(true);
    const count = (template: string): number => w.world.objects().filter((o: SimObject) => o.template.id === template && o.owner === ARGENT).length;
    w.world.enqueue({ type: 'specialPower', player: ARGENT, objects: [hub.id], power: POWER, pos: { x: 1500, y: 1500 } } as never);
    w.run(3);
    expect(count('u2050.RelayPylon')).toBe(1);
    expect(count('u2050.Talon')).toBe(2);
    expect(count('u2050.Kite')).toBe(0);
    expect(count('u2050.RelayDropAnchor')).toBe(1);
    expect(w.world.content.ocls.has('u2050.OCL_RelayDropTalons')).toBe(true);
  });

  it('a refused press (on the Hub) makes nothing', () => {
    const s = scene();
    s.w.world.enqueue({ type: 'specialPower', player: ARGENT, objects: [s.hub.id], power: POWER, pos: { x: 300, y: 300 } } as never);
    s.w.run(3);
    expect(s.count('u2050.RelayPylon')).toBe(0);
    expect(s.count('u2050.RelayDropAnchor')).toBe(0);
  });
});
