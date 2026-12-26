// A player report (2026-12-20, "nothing can fire on this enemy"): two Gnats shot down over a base left their wrecks hanging at flying height, where they looked like a standing enemy that no
// unit ever shot (a wreck is neutral). A wreck of something shot out of the air lies on the ground. The same report asked for every Null Directive unit to be checked for a height trap.
import { describe, expect, it } from 'vitest';
import { flat } from '../../src';
import type { PlayerSetup, SimObject } from '../../src';
import { canAutoTarget } from '../../src/combat/targeting';
import { victimAntiMasks } from '../../src/combat/weaponSet';
import type { CombatRuntime } from '../../src/combat/runtime';
import { hasStatus } from '../../src/core/status';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const FRAY = 2;
const GROUND = 40;

const wrecks = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
const players = (other: string): PlayerSetup[] => [
  { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: other, color: 2, money: 100000 },
];
/** A plane at height 40, so "on the ground" and "at z 0" are different answers. */
const world = (other: string): U2050World => u2050World(1, undefined, 300, undefined, players(other), (size) => flat(size, size, GROUND));

describe('an aircraft shot out of the air', () => {
  for (const id of ['u2050.Gnat', 'u2050.Buzzard']) {
    it(`${id} leaves its wreck on the ground below it`, () => {
      const g = world('u2050.FactionFray');
      const flyer = g.make(id, FRAY, 500, 500, GROUND);
      expect(g.until(() => hasStatus(flyer.status, 'airborneTarget') && flyer.pos.z > GROUND + 60, 300)).toBe(true);
      flyer.slots.body?.kill();
      g.run(2);
      expect(wrecks(g)).toHaveLength(1);
      expect(wrecks(g)[0]?.pos.z).toBe(GROUND);
    });
  }

  it('no other aircraft of the rules leaves a wreck (a new one that does belongs in the list above)', () => {
    const entries = loadU2050Files()['objects']?.entries as { id: string; kinds: string[]; components: { type: string }[] }[];
    expect(entries.filter((o) => o.kinds.includes('aircraft') && o.components.some((c) => c.type === 'wreckOnDeath')).map((o) => o.id).sort()).toEqual(['u2050.Buzzard', 'u2050.Gnat']);
  });
});

const NULL_UNITS = ['Assembler', 'Audit', 'Auger', 'Batch', 'Decree', 'Herald', 'Lien', 'Mandate', 'Mite', 'Packet', 'Phalanx', 'Ripper', 'Spindle', 'Stalker', 'Tote', 'Writ'];

describe('every Null Directive unit is a ground target, whatever size it is drawn', () => {
  it('the list is the whole mobile roster of the faction', () => {
    const entries = loadU2050Files()['objects']?.entries as { id: string; faction: string | null; kinds: string[]; locomotorSets: unknown[] }[];
    expect(entries.filter((o) => o.faction === 'u2050.FactionNullDirective' && o.locomotorSets.length > 0 && !o.kinds.includes('projectile')).map((o) => o.id.slice('u2050.'.length)).sort()).toEqual(NULL_UNITS);
  });

  for (const name of NULL_UNITS) {
    it(`a ground-only gun may shoot the ${name}`, () => {
      const g = world('u2050.FactionNullDirective');
      const unit = g.make(`u2050.${name}`, FRAY, 560, 500, GROUND);
      const gun = g.make('u2050.RailBattery', ARGENT, 500, 500, GROUND);
      g.run(5);
      expect(victimAntiMasks(unit)).toEqual(['ground']);
      const rt = (g.world.services.combat as unknown as { runtime: CombatRuntime }).runtime;
      // a stealthed unit is hidden until detected, which is not what this asks: the weapon itself must accept it
      expect(gun.slots.weapons?.chooseFor({ kind: 'object', id: unit.id })).toBe('primary');
      if (!hasStatus(unit.status, 'stealthed')) expect(canAutoTarget(rt, gun, unit)).toBe(true);
    });
  }
});
