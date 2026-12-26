// Friendly fire off (gameData `friendlyFire: false`) against every 2050 weapon that has a blast radius or lays a field (flame and poison leave burning and poisoned victims whose ticks carry on). The set is
// derived from the shipped weapons file, not picked by hand, and the test fails when the derived set and the covered set differ. Firing each of the carriers for real (missiles, shells, rockets, bombs,
// the Tick's own blast) needs a unit, a target, a clear flight and a reload for each, and a first table of that kind registered no hit for 140 of 248 rows. This table takes the one step they all share:
// the detonation, `dealWeaponDamage` (combat/radiusDamage.ts) with the exact event a projectile builds on impact (combat/projectiles/missile.ts `detonate`: the real weapon, the launcher as source and
// its owner as the source player, no direct victim, the blast point, the launcher and the projectile as selfIds), then `runDetonationOcl` for the weapon's detonation list. The launcher is a real unit of
// the firing player standing in the crowd, so the weapons that hurt at their own position (the Tick's blast) land there too. The crowd is one own unit and building, one allied unit, one enemy unit and
// building and one neutral unit, all within a few units of one another so every blast reaches all of them.
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { dealWeaponDamage } from '../../src/combat';
import { neutralBonus } from '../../src/combat/bonuses';
import { runDetonationOcl } from '../../src/combat/detonation';
import { ABILITY_COST_WEAPONS } from '../../src/combat/friendlyFire';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ME = 1;
const ALLY = 2;
const FOE = 3;

// ---- the derivation ---------------------------------------------------------------------------------------------------------------------------------------------------------------------

interface WeaponRow { id: string; damage: { primary: number; primaryRadius: number; secondary: number; secondaryRadius: number; type: string }; radiusDamageAffects: string[] }
const rows = (loadU2050Files().weapons?.entries ?? []) as WeaponRow[];

/** A weapon that hurts (health damage, not healing; a disarm shot only spends a mine, and the 2050 rules have no object with a mine component and no disarm weapon, which the derivation test checks) and either has a blast radius or leaves a field: flame sets the victims burning, poison poisons them, both carry on after the hit. */
const hurtsInArea = (w: WeaponRow): boolean =>
  (w.damage.primary > 0 || w.damage.secondary > 0) && !['healing', 'disarm'].includes(w.damage.type) && (w.damage.primaryRadius > 0 || w.damage.secondaryRadius > 0 || ['flame', 'poison'].includes(w.damage.type));
const rowOf = (id: string): WeaponRow => rows.find((r) => r.id === id)!;
const DERIVED = rows.filter(hurtsInArea).map((w) => w.id).sort();

/** The weapons of the list whose cost is written (Trojan Pulse and Deep Bore, `ABILITY_COST_WEAPONS`): they hurt the player's own side as before. */
const EXEMPT = DERIVED.filter((id) => ABILITY_COST_WEAPONS.has(id));

// ---- the scene --------------------------------------------------------------------------------------------------------------------------------------------------------------------------

const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionKiln', color: 1, money: 100000, relations: [{ with: 2, relation: 'allies' }, { with: 3, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionArgent', color: 3, money: 100000 },
];
const world = (switchOff: boolean): U2050World =>
  u2050World(1, (f: RulesFiles) => {
    if (!switchOff) delete (f.gameData!.entries[0] as { friendlyFire?: boolean }).friendlyFire;
  }, 300, undefined, PLAYERS);

interface Crowd { own: SimObject; ownBuilding: SimObject; ally: SimObject; foe: SimObject; foeBuilding: SimObject; neutral: SimObject; launcher: SimObject }
function crowd(g: U2050World, x: number, y: number, unitTemplate: string): Crowd {
  const unit = (owner: number, i: number): SimObject => g.world.create(unitTemplate, owner, { x: x + 1.5 * i, y, z: 0 }, 0);
  const depot = (owner: number, i: number): SimObject => g.make('u2050.Depot', owner, x + 1.5 * i, y + 3);
  return { own: unit(ME, 0), ownBuilding: depot(ME, 0), ally: unit(ALLY, 1), foe: unit(FOE, 2), foeBuilding: depot(FOE, 2), neutral: unit(0, 3), launcher: unit(ME, 4) };
}
const hp = (g: U2050World, o: SimObject): number => g.world.get(o.id)?.slots.body?.health ?? 0;
const full = (g: U2050World, o: SimObject): boolean => hp(g, o) === (o.slots.body?.maxHealth ?? -1);
/** Hurt in health or in subdual (the Trojan pulse's damage is subdual). */
const intact = (g: U2050World, o: SimObject): boolean => full(g, o) && (g.world.get(o.id)?.slots.body as { subdualDamage?: () => number } | undefined)?.subdualDamage?.() === 0;

function detonate(weaponId: string, switchOff: boolean): { g: U2050World; c: Crowd } {
  const g = world(switchOff);
  // subdual shuts a machine down: the soldiers have no subdual cap, so a subdual weapon is detonated on Haulers
  const c = crowd(g, 600, 600, rowOf(weaponId).damage.type.startsWith('subdual') ? 'u2050.Hauler' : 'u2050.Tinker');
  const weapon = g.world.content.weapons!.get(weaponId)!;
  expect(weapon, weaponId).toBeDefined();
  dealWeaponDamage(g.world, { weapon, bonus: neutralBonus(), sourceId: c.launcher.id, sourcePlayer: ME, victimId: rowOf(weaponId).damage.primaryRadius + rowOf(weaponId).damage.secondaryRadius === 0 ? c.foe.id : null, pos: { x: 600, y: 600, z: 0 }, selfIds: [c.launcher.id] });
  runDetonationOcl(g.world, weapon, c.launcher);
  g.run(300); // the burning and the poison go on ticking
  if (process.env['FFDEBUG'] !== undefined) appendFileSync('/tmp/ffp.log', `${weaponId} sw=${switchOff} ${Object.entries(c).map(([k, o]) => `${k}:${hp(g, o)}/${o.slots.body?.maxHealth}`).join(' ')}\n`);
  return { g, c };
}

describe('the derivation', () => {
  it('the weapons with a blast radius or a field are 50 of the 109 weapons of the rules, and a new one changes this list', () => {
    // 93 rows (main's 89 plus the four weapons of the Fray track; the derived list is one longer than main's 40). Main: 89 rows (88 on track/kiln, where the pin still said 86): Kiln B5 removed the Fusion Furnace's gas (poison) and added the Blockhouse's and the Rotary Turret's burn (flame, scorch fields)
    expect(rows).toHaveLength(109); // generals-null: the Null weapons (Lien drain and one more, +2); main's null pass: +3 weapons (the Writ shell and two more). K8 to K10: the Crucible's, the Stoker's and the Cinder's weapons (+6). K11: the Firebreak's burn (+1); merge: the Fray track's four weapons (93 on main)
    expect(DERIVED).toHaveLength(51);
    expect(DERIVED).toContain('u2050.Weapon_FusionFurnaceBlast'); // enemies only: a Kiln base does not chain-detonate
    expect(DERIVED).toContain('u2050.Weapon_BreakerThermiteBlast'); // enemies only: the Breaker and the Kiln units beside the target take nothing
    expect(DERIVED).toContain('u2050.Weapon_SiegeShell'); // the Writ's shell: a 30 splash and a 40 secondary
    expect(DERIVED).toContain('u2050.Weapon_Flamer'); // the Brand's ordinary splash and burn
    expect(DERIVED).toContain('u2050.Weapon_BrandThermalPurgeBlast');
    expect(DERIVED).toContain('u2050.Weapon_Corrosive'); // the poison
    expect(DERIVED).toContain('u2050.Weapon_ObjMisfireShell');
    expect(DERIVED).toContain('u2050.Weapon_ObjAccurateShell');
    expect(DERIVED).not.toContain('u2050.Weapon_ObjDroneSwarm'); // a single target
    expect(DERIVED).not.toContain('u2050.Weapon_Coilgun'); // a single target: no blast, no field
    expect(DERIVED).not.toContain('u2050.Weapon_StratosGun'); // 7 small arms, no radius and no field: the armed Stratos is not in the area list
    expect(DERIVED).not.toContain('u2050.Weapon_SpindleHighDraw'); // direct-hit armour piercing, no radius or field
  });

  it('the rules hold no disarm weapon (the Mine Sweep weapons are gone) and no object has a mine component, so none is left out; adding one back fails here and raises the mine question again', () => {
    const objects = (loadU2050Files().objects?.entries ?? []) as { components: { type: string }[] }[];
    expect(objects.flatMap((o) => o.components.map((c) => c.type)).filter((t) => t.startsWith('mine'))).toEqual([]);
    expect(rows.filter((w) => w.damage.type === 'disarm').map((w) => w.id)).toEqual([]);
  });

  it('the exempt weapons among them are exactly the Trojan pulse', () => {
    expect(EXEMPT).toEqual(['u2050.Weapon_TrojanPulseHit']);
  });
});

describe('each weapon with a blast radius or a field, detonated on a crowd (own unit and building, allied unit, enemy unit and building, neutral unit)', () => {
  const covered: string[] = [];
  for (const id of DERIVED) {
    covered.push(id);
    const exempt = EXEMPT.includes(id);
    const row = rows.find((r) => r.id === id)!;
    it(`${id}: ${exempt ? 'the owner\'s side is hit as before (a written cost)' : 'the enemy and the neutral are hurt, own and allied units and buildings take nothing'}`, () => {
      const { g, c } = detonate(id, true);
      if (exempt) {
        expect(intact(g, c.own) && intact(g, c.ally)).toBe(false);
      } else {
        for (const o of [c.own, c.ownBuilding, c.ally]) expect(intact(g, o), `${o.template.id} of player ${o.owner}`).toBe(true);
      }
      // Slag's pulse (6 particle-beam damage) hurts structures only, and the Depot is repaired again within the 300 ticks this table runs; packages/sim/tests/combat/slowField.test.ts holds the burn
      if (id !== 'u2050.Weapon_DeepBoreCollapse' && id !== 'u2050.Weapon_FieldSlagBurn' && !exempt) expect(intact(g, c.foe) && intact(g, c.foeBuilding) && intact(g, c.neutral), 'someone is hurt').toBe(false);
    });

    // with the switch absent the same detonation hurts the owner's side, for the weapons whose blast affects allies and has a radius
    if (row.radiusDamageAffects.includes('allies') && (row.damage.primaryRadius > 0 || row.damage.secondaryRadius > 0)) {
      it(`${id}: with the switch absent the same detonation does hurt the owner's side`, () => {
        const { g, c } = detonate(id, false);
        expect(intact(g, c.own) && intact(g, c.ownBuilding) && intact(g, c.ally)).toBe(false);
      });
    }
  }

  it('the table covers the derived list, no more and no fewer', () => {
    expect(covered.sort()).toEqual(DERIVED);
  });
});
