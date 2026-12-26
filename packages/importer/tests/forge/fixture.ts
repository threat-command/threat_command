// A synthetic `INIZH.big` for the Forge bridge tests: hand-written INI (no EA data), shaped like the stock files. It holds exactly the
// sharing situations the clone rule has to tell apart:
//   CrusaderGun   3 objects (TankA, TankB, TankC); TankC holds it in two weapon sets          -> shared, partly or fully edited
//   TomahawkGun   2 objects (MissileA, MissileB), nothing else references it                  -> shareable when both change alike
//   OclGun        1 object (Lone) and a creation list FireWeapon step                          -> an `other` use: always cloned
//   TankLoco      4 objects (TankA, TankB, MissileA, MissileB)
//   DualGround + DualCliff: Burton and Burton2 hold both (Burton also holds DualGround in normalUpgraded) -> the mirror case
//   SoloLoco      2 objects (TankC, Lone);  HermitLoco: Hermit alone -> patched in place
import { bigBytes } from '@threat-command/formats/testing';

const WEAPON_INI = `
Weapon CrusaderGun
  PrimaryDamage = 60.0
  PrimaryDamageRadius = 5.0
  AttackRange = 150.0
  DamageType = ARMOR_PIERCING
  DelayBetweenShots = 2000
  ClipSize = 0
  ClipReloadTime = 0
  WeaponSpeed = 400.0
End

Weapon TomahawkGun
  PrimaryDamage = 150.0
  AttackRange = 350.0
  DamageType = EXPLOSION
  DelayBetweenShots = 7000
  ClipSize = 1
  ClipReloadTime = 7000
End

Weapon OclGun
  PrimaryDamage = 20.0
  AttackRange = 100.0
  DelayBetweenShots = 500
End
`;

const LOCOMOTOR_INI = `
Locomotor TankLoco
  Surfaces = GROUND
  Speed = 30.0
  SpeedDamaged = 20.0
  TurnRate = 100.0
  Acceleration = 50.0
  Braking = 60.0
  Appearance = TREADS
End

Locomotor DualGround
  Surfaces = GROUND
  Speed = 40.0
  SpeedDamaged = 30.0
  TurnRate = 120.0
  Acceleration = 70.0
  Braking = 80.0
  Appearance = LEGS
End

Locomotor DualCliff
  Surfaces = GROUND CLIFF
  Speed = 12.0
  SpeedDamaged = 10.0
  TurnRate = 60.0
  Acceleration = 20.0
  Braking = 30.0
  Appearance = LEGS
End

Locomotor SoloLoco
  Surfaces = GROUND
  Speed = 25.0
  SpeedDamaged = 25.0
  TurnRate = 90.0
  Acceleration = 40.0
  Braking = 40.0
  Appearance = WHEELS
End

Locomotor HermitLoco
  Surfaces = GROUND
  Speed = 15.0
  SpeedDamaged = 10.0
  TurnRate = 70.0
  Acceleration = 30.0
  Braking = 35.0
  Appearance = LEGS
End
`;

const ARMOR_INI = `
Armor TankArmor
  Armor = DEFAULT 100%
End
`;

const OCL_INI = `
ObjectCreationList OCL_FireIt
  FireWeapon
    WeaponTemplate = OclGun
  End
End
`;

const tank = (name: string, gunSets: string, loco = 'TankLoco'): string => `
Object ${name}
  DisplayName = OBJECT:${name}
  Side = America
  KindOf = SELECTABLE VEHICLE
  BuildCost = 900
  BuildTime = 10.0
  VisionRange = 150.0
  ShroudClearingRange = 200.0
  TransportSlotCount = 3
  ${gunSets}
  ArmorSet
    Conditions = None
    Armor = TankArmor
  End
  Body = ActiveBody ModuleTag_02
    MaxHealth = 480.0
    InitialHealth = 480.0
  End
  Locomotor = SET_NORMAL ${loco}
End
`;

const gunSet = (conditions: string, weapon: string): string => `WeaponSet
    Conditions = ${conditions}
    Weapon = PRIMARY ${weapon}
  End`;

const OBJECT_INI = [
  tank('TankA', gunSet('None', 'CrusaderGun')),
  tank('TankB', gunSet('None', 'CrusaderGun')),
  // TankC holds the gun in the default set AND in the upgraded set
  tank('TankC', `${gunSet('None', 'CrusaderGun')}\n  ${gunSet('PLAYER_UPGRADE', 'CrusaderGun')}`, 'SoloLoco'),
  tank('MissileA', gunSet('None', 'TomahawkGun')),
  tank('MissileB', gunSet('None', 'TomahawkGun')),
  `
Object Burton
  DisplayName = OBJECT:Burton
  Side = America
  KindOf = SELECTABLE INFANTRY
  BuildCost = 500
  BuildTime = 20.0
  VisionRange = 100.0
  Locomotor = SET_NORMAL DualGround DualCliff
  Locomotor = SET_NORMAL_UPGRADED DualGround
End
`,
  `
Object Burton2
  DisplayName = OBJECT:Burton2
  Side = America
  KindOf = SELECTABLE INFANTRY
  BuildCost = 550
  BuildTime = 22.0
  VisionRange = 110.0
  Locomotor = SET_NORMAL DualGround DualCliff
End
`,
  `
Object Hermit
  DisplayName = OBJECT:Hermit
  Side = America
  KindOf = SELECTABLE INFANTRY
  BuildCost = 100
  BuildTime = 3.0
  VisionRange = 80.0
  Locomotor = SET_NORMAL HermitLoco
End
`,
  `
Object Lone
  DisplayName = OBJECT:Lone
  Side = America
  KindOf = SELECTABLE VEHICLE
  BuildCost = 300
  BuildTime = 5.0
  VisionRange = 90.0
  ${gunSet('None', 'OclGun')}
  Locomotor = SET_NORMAL SoloLoco
End
`,
].join('\n');

/** The synthetic archive's files, by path in the archive. */
export const FIXTURE_FILES: Record<string, string> = {
  'Data\\INI\\Weapon.ini': WEAPON_INI,
  'Data\\INI\\Locomotor.ini': LOCOMOTOR_INI,
  'Data\\INI\\Armor.ini': ARMOR_INI,
  'Data\\INI\\ObjectCreationList.ini': OCL_INI,
  'Data\\INI\\Object\\Fixture.ini': OBJECT_INI,
};

export const fixtureArchive = (overrides: Record<string, string> = {}): Uint8Array => bigBytes({ ...FIXTURE_FILES, ...overrides });
