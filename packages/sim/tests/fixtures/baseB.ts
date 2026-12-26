// WP-B's additions to `fixture:base` (construction, dozer, docks, supply). `extendWithB(base)` only ADDS templates, locomotors and
// commands; it never edits what the base or another work package defined, so every other test sees the base unchanged.
// Locomotor numbers are Zero Hour's own (dozer 30 / s, supply truck 40 / s, Chinook 150 / s) and so are the footprints of the two
// supply centers and the supply dock; they are typed by hand here, never read from data.
//   fx.BDozer, fx.BTruck, fx.BChinook (+ fx.BChinookT with a taxi locomotor set), fx.BChinaCenter (dynamic dock), fx.BUsaCenter
//   (nine waiting bones), fx.BDock (400 boxes), fx.BPile (50 boxes, deleted when empty), fx.Hut, fx.Tree (shrubbery),
//   fx.RepairBay (repair dock), fx.Wrecked (a vehicle to repair), fx.BDozerSet (builds plant, barracks, centers, hut).

import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';

export const DOZER_SPEED = 30;
export const TRUCK_SPEED = 40;
export const CHINOOK_SPEED = 150;

const body = (type: 'body.active' | 'body.structure', hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const physics = { key: 'physics', type: 'physics', config: {} };
const aiCommon = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };

const structure = (id: string, hp: number, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 20, minorRadius: 20, height: 20 },
  vision: { range: 200 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  buildCompletion: 'placedByPlayer',
  ...extra,
  kinds: ['selectable', 'structure', 'immobile', ...(extra.kinds ?? [])],
  components: [body('body.structure', hp), ...(extra.components ?? []), die],
});

const unit = (id: string, loco: string, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 15 },
  vision: { range: 150 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: [loco] }],
  ...extra,
  kinds: ['selectable', ...(extra.kinds ?? ['vehicle'])],
  components: [body('body.active', 300), ...(extra.components ?? []), physics, die],
});

/** Nine waiting positions on a ring around the USA center, and the three dock points on its east side (object-local). */
const ring = Array.from({ length: 9 }, (_, i) => ({ x: Math.round(Math.cos((i * 2 * Math.PI) / 9) * 90), y: Math.round(Math.sin((i * 2 * Math.PI) / 9) * 90), z: 0 }));
const usaDock = { start: { x: 60, y: 0, z: 0 }, action: { x: 0, y: 0, z: 0 }, end: { x: 60, y: 0, z: 0 }, waiting: ring };

const truckAi = { ...aiCommon, maxBoxes: 4, supplyCenterActionDelayMs: 400, supplyWarehouseActionDelayMs: 1000, supplyWarehouseScanDistance: 700 };
const chinookAi = { ...aiCommon, maxBoxes: 8, supplyCenterActionDelayMs: 2900, supplyWarehouseActionDelayMs: 1200, supplyWarehouseScanDistance: 700, upgradedSupplyBoost: 60, upgradedSupplyBoostUpgrade: 'fx.UpgradeSupplyLines' };

export function extendWithB(base: RulesetInput): RulesetInput {
  const cmd = (id: string, object: string) => ({ id, action: 'dozerConstruct', object, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [] });
  const objects: Obj[] = [
    unit('fx.BDozer', 'fx.DozerLoco', {
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 15 },
      commandSet: 'fx.BDozerSet',
      cost: { money: 1000, buildTimeSec: 5, refund: 0 },
      buildable: 'yes',
      components: [{ key: 'ai', type: 'ai.dozer', config: { ...aiCommon, repairHealthPercentPerSecond: 2, boredTimeMs: 5000, boredRange: 150 } }],
    }),
    unit('fx.BTruck', 'fx.TruckLoco', {
      geometry: { shape: 'box', majorRadius: 17, minorRadius: 7, height: 14 },
      kinds: ['vehicle', 'harvester'],
      components: [{ key: 'ai', type: 'ai.supplyTruck', config: truckAi }],
    }),
    unit('fx.BChinook', 'fx.ChinookLoco', {
      geometry: { shape: 'box', majorRadius: 20, minorRadius: 6, height: 12 },
      kinds: ['aircraft', 'harvester'],
      components: [{ key: 'ai', type: 'ai.chinook', config: chinookAi }],
    }),
    unit('fx.BChinookT', 'fx.ChinookLoco', {
      geometry: { shape: 'box', majorRadius: 20, minorRadius: 6, height: 12 },
      kinds: ['aircraft', 'harvester'],
      locomotorSets: [{ set: 'normal', refs: ['fx.ChinookLoco'] }, { set: 'taxiing', refs: ['fx.TaxiLoco'] }],
      components: [{ key: 'ai', type: 'ai.chinook', config: chinookAi }],
    }),
    // China's supply center: a dynamic dock (no bones), trucks dock where they stand
    structure('fx.BChinaCenter', 800, {
      geometry: { shape: 'box', majorRadius: 52, minorRadius: 47, height: 30 },
      kinds: ['cannotBuildNearSupplies', 'cashGenerator'],
      cost: { money: 1500, buildTimeSec: 10, refund: 450 },
      buildable: 'yes',
      commandSet: 'fx.CenterSet',
      energy: { production: -1, bonus: 0 },
      components: [
        { key: 'dock', type: 'dock.supplyCenter', config: { numberApproachPositions: -1, allowsPassthrough: false, geometry: null, grantTemporaryStealthMs: 0 } },
        { key: 'create', type: 'onCreate.supplyCenter', config: {} },
      ],
    }),
    // USA's: nine waiting bones and a dock line on its east side, built for a flying docker
    structure('fx.BUsaCenter', 800, {
      geometry: { shape: 'box', majorRadius: 44, minorRadius: 45, height: 24 },
      kinds: ['cannotBuildNearSupplies', 'cashGenerator'],
      cost: { money: 2000, buildTimeSec: 10, refund: 400 },
      buildable: 'yes',
      commandSet: 'fx.CenterSet',
      energy: { production: -1, bonus: 0 },
      components: [
        { key: 'dock', type: 'dock.supplyCenter', config: { numberApproachPositions: 9, allowsPassthrough: false, geometry: usaDock, grantTemporaryStealthMs: 0 } },
        { key: 'create', type: 'onCreate.supplyCenter', config: {} },
      ],
    }),
    structure('fx.BDock', 500, {
      geometry: { shape: 'box', majorRadius: 50, minorRadius: 61, height: 13 },
      kinds: ['supplySource'],
      components: [
        { key: 'dock', type: 'dock.supplyWarehouse', config: { numberApproachPositions: -1, allowsPassthrough: false, geometry: null, startingBoxes: 400, deleteWhenEmpty: false } },
        { key: 'create', type: 'onCreate.supplyWarehouse', config: {} },
      ],
    }),
    structure('fx.BPile', 200, {
      geometry: { shape: 'cylinder', majorRadius: 16, minorRadius: 16, height: 5 },
      kinds: ['supplySource'],
      components: [
        { key: 'dock', type: 'dock.supplyWarehouse', config: { numberApproachPositions: -1, allowsPassthrough: false, geometry: null, startingBoxes: 50, deleteWhenEmpty: true } },
        { key: 'create', type: 'onCreate.supplyWarehouse', config: {} },
      ],
    }),
    { id: 'fx.Tree', kinds: ['shrubbery'], geometry: { shape: 'sphere', majorRadius: 6, minorRadius: 6, height: 20 }, components: [] },
    structure('fx.Hut', 400, { buildable: 'yes', cost: { money: 100, buildTimeSec: 2, refund: 0 } }),
    // a repair dock: dynamic queue, heals a docked vehicle over 10 s
    structure('fx.RepairBay', 600, {
      geometry: { shape: 'box', majorRadius: 30, minorRadius: 30, height: 20 },
      components: [{ key: 'dock', type: 'dock.repair', config: { numberApproachPositions: -1, allowsPassthrough: true, geometry: null, timeForFullHealMs: 10000 } }],
    }),
    unit('fx.Wrecked', 'fx.TruckLoco', {
      geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 },
      components: [{ key: 'ai', type: 'ai.basic', config: aiCommon }],
    }),
  ];
  return {
    ...base,
    objects: [...(base.objects ?? []), ...objects],
    locomotors: [
      ...(base.locomotors ?? []),
      { id: 'fx.DozerLoco', surfaces: ['ground'], speed: DOZER_SPEED, acceleration: 30, braking: 50, turnRateDegPerSec: 90, appearance: 'treads', zAxis: 'noZMotiveForce' },
      { id: 'fx.TruckLoco', surfaces: ['ground'], speed: TRUCK_SPEED, acceleration: 240, braking: 50, turnRateDegPerSec: 90, appearance: 'fourWheels', zAxis: 'noZMotiveForce' },
      { id: 'fx.ChinookLoco', surfaces: ['air'], speed: CHINOOK_SPEED, acceleration: 60, braking: 100, lift: 120, turnRateDegPerSec: 180, preferredHeight: 100, appearance: 'hover', zAxis: 'surfaceRelativeHeight' },
      { id: 'fx.TaxiLoco', surfaces: ['air'], speed: 30, acceleration: 30, braking: 50, lift: 120, turnRateDegPerSec: 90, preferredHeight: 0, appearance: 'hover', zAxis: 'surfaceRelativeHeight' },
    ],
    commandSets: [
      ...(base.commandSets ?? []),
      { id: 'fx.BDozerSet', slots: [1, 2, 3, 4, 5, 6].map((slot, i) => ({ slot, command: ['fx.CmdBuildPlant', 'fx.CmdBuildBarracks', 'fx.BCmdChinaCenter', 'fx.BCmdUsaCenter', 'fx.BCmdWarFactory', 'fx.BCmdHut'][i] as string })) },
      { id: 'fx.CenterSet', slots: [{ slot: 14, command: 'fx.CmdSell' }] },
    ],
    commands: [
      ...(base.commands ?? []),
      cmd('fx.BCmdChinaCenter', 'fx.BChinaCenter'),
      cmd('fx.BCmdUsaCenter', 'fx.BUsaCenter'),
      cmd('fx.BCmdWarFactory', 'fx.WarFactory'),
      cmd('fx.BCmdHut', 'fx.Hut'),
    ],
  };
}
