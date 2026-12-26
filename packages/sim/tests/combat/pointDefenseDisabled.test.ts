// A Forward Relay's point defence works only while the relay stands finished and enabled: no shot while it is disabled (EMP, Blackout, Contagion, Trojan) or under construction. Real 2050 rules.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { hasStatus, setStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const BEAM = 'u2050.Weapon_ForwardRelayBeam';

const shots = (events: SimEvent[]): number => events.filter((e) => e.type === 'weaponFired' && e.weapon === BEAM).length;

/** An enemy guided missile in the air, held in place (no weapon of its own fires it). */
function missile(w: U2050World, x: number, y: number): SimObject {
  const m = w.make('u2050.Shot_GuidedMissile', KILN, x, y);
  m.layer = 'air';
  return m;
}

describe('the Forward Relay\'s point defence', () => {
  it('control: a finished, enabled relay shoots the missile within its first second', () => {
    const w = u2050World(1);
    w.make('u2050.ForwardRelay', ARGENT, 800, 800);
    missile(w, 840, 800);
    expect(shots(w.run(30))).toBeGreaterThanOrEqual(1);
  });

  it('a disabled relay fires nothing at the missile, and fires once it is enabled again', () => {
    const w = u2050World(1);
    const relay = w.make('u2050.ForwardRelay', ARGENT, 800, 800);
    w.world.setDisabled(relay, 'emp', true);
    missile(w, 840, 800);
    expect(shots(w.run(120))).toBe(0);
    w.world.setDisabled(relay, 'emp', false);
    expect(shots(w.run(60))).toBeGreaterThanOrEqual(1);
  });

  it('a relay still under construction fires nothing', () => {
    const w = u2050World(1);
    const relay = w.world.create('u2050.ForwardRelay', ARGENT, { x: 800, y: 800, z: 0 }, 0, { underConstruction: true });
    expect(hasStatus(relay.status, 'underConstruction')).toBe(true);
    missile(w, 840, 800);
    expect(shots(w.run(120))).toBe(0);
    // finished: the laser wakes and shoots
    setStatus(relay.status, 'underConstruction', false);
    w.world.buildComplete(relay);
    expect(shots(w.run(60))).toBeGreaterThanOrEqual(1);
  });
});
