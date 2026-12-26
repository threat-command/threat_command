// FI-7 R2 follow-ups (docs/components/ghost.md): a ghost is a Fray vehicle to every enemy, so an enemy fires at it, and a hit makes it vanish; a ghost that vanishes (hit, scouted or timed out) leaves
// no wreck and no scrap. Committed 2050 ruleset, real engine parts, flat map.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { DEATH_NORMAL, makeDamageInfo } from '../../src/combat/damage';
import { hasStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const FRAY = 3;
const wrecks = (g: ReturnType<typeof u2050World>): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || (o.slots.body?.health ?? 0) <= 0;

describe('Ghost Army ghosts', () => {
  it('an enemy unit fires at a ghost, and the hit makes it vanish with no wreck', () => {
    const g = u2050World(1);
    const sabre = g.make('u2050.Sabre', ARGENT, 1000, 1000);
    const ghost = g.make('u2050.Ghost', FRAY, 1000, 1165); // outside the 150 scout distance, inside the Sabre's 180 sight
    expect(g.until(() => gone(ghost), 300), 'the ghost vanished within 10 s').toBe(true);
    expect(g.events.filter((e) => e.type === 'weaponFired' && e.source === sabre.id).length, 'the Sabre fired').toBeGreaterThan(0);
    g.run(30);
    expect(wrecks(g)).toHaveLength(0);
  });

  it('any hit, however small, makes the ghost vanish at once, with no wreck', () => {
    const g = u2050World(1);
    const ghost = g.make('u2050.Ghost', FRAY, 1000, 1000);
    g.run(3);
    expect(gone(ghost)).toBe(false);
    ghost.slots.body!.attemptDamage(makeDamageInfo({ source: null, sourcePlayer: ARGENT, damageType: 'EXPLOSION', deathType: DEATH_NORMAL, amount: 1 }));
    g.run(2);
    expect(gone(ghost)).toBe(true);
    expect(wrecks(g)).toHaveLength(0);
  });

  it('a ghost that times out leaves no wreck', () => {
    const g = u2050World(1);
    const ghost = g.make('u2050.Ghost', FRAY, 1000, 1000);
    g.run(45 * 30 + 5);
    expect(gone(ghost)).toBe(true);
    expect(wrecks(g)).toHaveLength(0);
  });

  it('a ghost scouted by an enemy vehicle leaves no wreck', () => {
    const g = u2050World(1);
    const ghost = g.make('u2050.Ghost', FRAY, 1000, 1000);
    g.make('u2050.Ram', ARGENT, 1100, 1000); // inside 150, and a Ram has no gun
    g.run(40);
    expect(gone(ghost)).toBe(true);
    expect(wrecks(g)).toHaveLength(0);
  });
});
