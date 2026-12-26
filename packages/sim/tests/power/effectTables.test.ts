// Truth tables for the effect objects: who the EMP pulse (EMPUpdate.cpp:204-275), the leaflet drop (LeafletDropBehavior.cpp) and Frenzy (WeaponBonusUpdate.cpp) touch, and what the Nuke
// Cannon shell (NeutonBlastBehavior.cpp) does. Three players: 1 casts, 2 is its enemy, 3 is its ally; owner 0 is neutral. Everything stands within 20 of the effect, which has radius 60 (EMP),
// 110 (leaflet), 200 (Frenzy) and 70 (shell).
import { describe, expect, it } from 'vitest';
import { disabledMask } from '@threat-command/packs/sim';
import type { PlayerSetup, RulesetInput, SimObject } from '../../src';
import { m6bAWorld } from '../fixtures/m6bAWorld';

const EMP = disabledMask(['emp']);
const UNMANNED = disabledMask(['unmanned']);

const players: PlayerSetup[] = [
  { index: 1, faction: 'fx.FactionUsa', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'allies' }] },
  { index: 2, faction: 'fx.FactionChina', color: 2, money: 0, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'fx.FactionUsa', color: 3, money: 0 },
];

/** A bare object of the given kinds, 100 hp, the fixture armour. */
const bare = (id: string, kinds: string[], extra: Record<string, unknown> = {}) => ({
  id, kinds, geometry: { shape: 'sphere', majorRadius: 5, minorRadius: 5, height: 5 }, armorSets: [{ key: '', conditions: [], armor: 'fx.BaseArmor' }],
  components: [{ key: 'body', type: 'body.active', config: { maxHealth: 100, initialHealth: 100, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } }, { key: 'die', type: 'death.destroy', config: {} }],
  ...extra,
});

const KINDS: Record<string, string[]> = {
  vehicle: ['vehicle'],
  infantry: ['infantry'],
  factory: ['structure', 'fsFactory'],
  lamp: ['structure'],
  aircraft: ['aircraft', 'vehicle'],
  hardAircraft: ['aircraft', 'vehicle', 'empHardened'],
  spawner: ['spawnsAreTheWeapons'],
  projectile: ['projectile'],
  drone: ['vehicle', 'drone'],
  jumper: ['vehicle', 'cliffJumper'],
  gunman: ['canAttack', 'infantry'],
  gunTank: ['canAttack', 'vehicle'],
  gunTower: ['canAttack', 'structure'],
};

const withKinds = (r: RulesetInput): RulesetInput => ({ ...r, objects: [...(r.objects ?? []), ...Object.entries(KINDS).map(([k, kinds]) => bare(`fxa.T.${k}`, kinds))] } as RulesetInput);

const world = () => m6bAWorld({ players, extend: withKinds });
const airborne = (o: SimObject): void => {
  o.status[0] = (o.status[0] ?? 0) | (1 << 7); // the sim's `airborneTarget` status (EA isAirborneTarget)
};

describe('emp: who is disabled', () => {
  // [template, owner, z, result]
  it.each([
    ['vehicle', 2, 0, 'disabled'],
    ['vehicle', 0, 0, 'disabled'], // neutral is not an ally
    ['vehicle', 1, 0, 'none'], // the caster's own vehicle is an ally (DoesNotAffect ALLIES)
    ['vehicle', 3, 0, 'none'], // an ally's vehicle too
    ['factory', 2, 0, 'disabled'],
    ['factory', 1, 0, 'none'], // DoesNotAffectMyOwnBuildings
    ['factory', 3, 0, 'disabled'], // the ALLIES rule sits in the else of the structure branch: an ally's faction structure IS hit
    ['lamp', 2, 0, 'none'], // a structure that is not a faction structure
    ['infantry', 2, 0, 'none'],
    ['spawner', 2, 0, 'disabled'], // "spawns are the weapons" counts like a vehicle
    ['projectile', 2, 0, 'none'],
    ['aircraft', 2, 0, 'disabled'], // on the ground: an ordinary vehicle
    ['aircraft', 2, 40, 'killed'], // in the sky
    ['hardAircraft', 2, 40, 'none'], // EMP hardened
  ] as const)('%s of player %i at height %i: %s', (template, owner, z, result) => {
    const w = world();
    const v = w.spawn(`fxa.T.${template}`, owner, 1020, 1000, z);
    if (z > 0) airborne(v);
    const pulse = w.world.create('fxa.EmpPulse', 1, { x: 1000, y: 1000, z }, 0);
    w.world.buildComplete(pulse);
    w.step(10);
    const now = w.world.get(v.id);
    if (result === 'killed') expect(now).toBeUndefined();
    else if (result === 'disabled') expect(((now!.disabled[0] ?? 0) & EMP) !== 0).toBe(true);
    else {
      expect(now).toBeDefined();
      expect(((now!.disabled[0] ?? 0) & EMP) !== 0).toBe(false);
    }
  });

  it.each([
    [40, true],
    [55, true], // the query is a point and a radius against the victim's bounding sphere (radius 5): reach 60 + 5 = 65, exclusive
    [64, true],
    [66, false],
    [90, false],
    [300, false],
  ] as const)('a vehicle %i away (reach 60 + its own radius 5, exclusive): %s', (dist, hit) => {
    const w = world();
    const v = w.spawn('fxa.T.vehicle', 2, 1000 + dist, 1000);
    const pulse = w.world.create('fxa.EmpPulse', 1, { x: 1000, y: 1000, z: 0 }, 0);
    w.world.buildComplete(pulse);
    w.step(10);
    expect(((w.world.get(v.id)!.disabled[0] ?? 0) & EMP) !== 0).toBe(hit);
  });
});

describe('leafletDrop: who is disabled', () => {
  it.each([
    ['infantry', 2, true],
    ['vehicle', 2, true],
    ['aircraft', 2, true], // an aircraft that is also a vehicle
    ['vehicle', 3, false], // ally
    ['vehicle', 1, false], // its own
    ['vehicle', 0, false], // neutral is not an enemy
    ['factory', 2, false], // a structure
    ['projectile', 2, false],
    ['spawner', 2, false],
  ] as const)('%s of player %i: %s', (template, owner, hit) => {
    const w = world();
    const v = w.spawn(`fxa.T.${template}`, owner, 1050, 1000);
    const bomb = w.world.create('fxa.Leaflet', 1, { x: 1000, y: 1000, z: 20 }, 0);
    w.world.buildComplete(bomb);
    w.step(60);
    expect(((w.world.get(v.id)!.disabled[0] ?? 0) & EMP) !== 0).toBe(hit);
  });
  it.each([
    [60, true],
    [100, true],
    [140, false],
  ] as const)('an enemy vehicle %i away (110 reach from the edge, a vehicle bounds 5): %s', (dist, hit) => {
    const w = world();
    const v = w.spawn('fxa.T.vehicle', 2, 1000 + dist, 1000);
    const bomb = w.world.create('fxa.Leaflet', 1, { x: 1000, y: 1000, z: 20 }, 0);
    w.world.buildComplete(bomb);
    w.step(60);
    expect(((w.world.get(v.id)!.disabled[0] ?? 0) & EMP) !== 0).toBe(hit);
  });
});

describe('weaponBonus: who is given Frenzy', () => {
  const bonusOf = (o: SimObject): readonly string[] => ((o.slots.weapons as unknown as { bonusConditions(): readonly string[] } | undefined)?.bonusConditions() ?? []);
  // the marker's data: RequiredAffectKindOf canAttack, ForbiddenAffectKindOf structure; objects with a weapon component only carry a bonus at all
  it.each([
    ['gunman', 1, true],
    ['gunman', 3, true], // an ally
    ['gunman', 2, false], // an enemy
    ['gunman', 0, false], // neutral
    ['gunTank', 1, true],
    ['gunTower', 1, false], // forbidden: structure
  ] as const)('%s of player %i: %s', (template, owner, given) => {
    const w = m6bAWorld({
      players,
      extend: (r) => ({
        ...withKinds(r),
        objects: [...(withKinds(r).objects ?? []), ...['gunman', 'gunTank', 'gunTower'].map((k) => ({
          ...bare(`fxa.W.${k}`, KINDS[k]!), weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.RifleGun' }] }],
          components: [{ key: 'body', type: 'body.active', config: { maxHealth: 100, initialHealth: 100, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } }, { key: 'die', type: 'death.destroy', config: {} }],
        }))],
      } as RulesetInput),
    });
    const o = w.spawn(`fxa.W.${template}`, owner, 1050, 1000);
    const marker = w.world.create('fxa.FrenzyMarker', 1, { x: 1000, y: 1000, z: 0 }, 0);
    w.world.buildComplete(marker);
    w.step(2);
    expect(bonusOf(w.world.get(o.id)!).includes('frenzyOne')).toBe(given);
  });
});

describe('neutronBlast: what the shell does', () => {
  // [template, owner, result]
  it.each([
    ['infantry', 2, 'killed'],
    ['gunman', 2, 'killed'],
    ['vehicle', 2, 'unmanned'], // the crew dies: unmanned, idle, neutral
    ['gunTank', 2, 'unmanned'],
    ['jumper', 2, 'killed'], // a cliff jumper is killed outright
    ['drone', 2, 'none'], // a drone is a vehicle but is spared
    ['lamp', 2, 'none'],
    ['vehicle', 3, 'none'], // allies, AffectAllies No
    ['vehicle', 1, 'none'], // its own side's
    ['aircraft', 2, 'none'], // an aircraft is skipped when AffectAirborne is No
  ] as const)('%s of player %i: %s', (template, owner, result) => {
    const w = world();
    const shell = w.spawn('fxa.Shell', 1, 1000, 1000);
    const v = w.spawn(`fxa.T.${template}`, owner, 1020, 1000);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [shell.id] });
    w.step(3);
    const now = w.world.get(v.id);
    if (result === 'killed') expect(now === undefined || now.slots.body!.health === 0).toBe(true);
    else if (result === 'unmanned') {
      expect(now!.owner).toBe(0);
      expect(((now!.disabled[0] ?? 0) & UNMANNED) !== 0).toBe(true);
    } else {
      expect(now!.owner).toBe(owner);
      expect(((now!.disabled[0] ?? 0) & UNMANNED) !== 0).toBe(false);
      expect(now!.slots.body!.health).toBe(100);
    }
  });
});
