// Milestone 3b's additions to `fixture:base`: a ground unit that can use bridges, the generic bridge object a map places, a landmark bridge with a real body, its corner towers and the
// scaffold pieces. `extendWithBridge(base)` only ADDS templates. Literal numbers chosen by hand (the tower and scaffold sizes are the stock ones so the repair arithmetic is the real one),
// never read from Zero Hour data. Ids start `fx.Br`.
//
//   fx.BrTank          a 3-cell ground unit on treads (60 per second), 300 hit points
//   fx.BrGenericBridge the object a map-placed bridge gets: an immortal body, the bridge module
//   fx.BrLandmark      a landmark bridge: 1000 hit points, a 300 x 80 box deck, the bridge module (towers from the map's `bridgeTemplates`)
//   fx.BrTower         a corner tower: an immortal body of 1 hit point, kind `bridgeTower`
//   fx.BrScaffold, fx.BrScaffoldSupport   scaffold pieces, 30 x 30 x 20 boxes

import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const body = (type: string, hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const physics = { key: 'physics', type: 'physics', config: {} };
const aiCommon = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const bridge = { key: 'bridge', type: 'bridge', config: { lateralScaffoldSpeedPerSec: 100, verticalScaffoldSpeedPerSec: 70 } };

export const BRIDGE_TEMPLATES = {
  'fx.BrLandmark': {
    towers: { fromLeft: 'fx.BrTower', fromRight: 'fx.BrTower', toLeft: 'fx.BrTower', toRight: 'fx.BrTower' },
    scaffold: 'fx.BrScaffold',
    scaffoldSupport: 'fx.BrScaffoldSupport',
  },
} as const;

export function extendWithBridge(base: RulesetInput): RulesetInput {
  const objects: Obj[] = [
    {
      id: 'fx.BrTank',
      kinds: ['selectable', 'vehicle'],
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 8, height: 10 },
      vision: { range: 150 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }],
      components: [body('body.active', 300), { key: 'ai', type: 'ai.basic', config: aiCommon }, physics, die],
    },
    {
      id: 'fx.BrGenericBridge',
      kinds: ['immobile', 'structure', 'bridge'],
      geometry: { shape: 'box', majorRadius: 1, minorRadius: 1, height: 1 },
      components: [body('body.immortal', 1), bridge],
    },
    {
      id: 'fx.BrLandmark',
      kinds: ['immobile', 'structure', 'bridge', 'landmarkBridge'],
      geometry: { shape: 'box', majorRadius: 150, minorRadius: 40, height: 5 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [body('body.structure', 1000), bridge],
    },
    {
      id: 'fx.BrTower',
      kinds: ['immobile', 'structure', 'bridgeTower', 'noHealIcon', 'unattackable'],
      geometry: { shape: 'box', majorRadius: 5, minorRadius: 5, height: 30 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [body('body.immortal', 1), { key: 'tower', type: 'bridgeTower', config: {} }],
    },
    {
      id: 'fx.BrScaffold',
      kinds: [],
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 15, height: 20 },
      components: [body('body.inactive', 0), { key: 'scaffold', type: 'bridgeScaffold', config: {} }],
    },
    {
      id: 'fx.BrScaffoldSupport',
      kinds: [],
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 15, height: 20 },
      components: [body('body.inactive', 0), { key: 'scaffold', type: 'bridgeScaffold', config: {} }],
    },
  ];
  // trains (Milestone 3b): a locomotive and a car on a track of map waypoints, a power plant to run over
  const rail = (isLocomotive: boolean, carriages: readonly string[]) => ({
    key: 'rail',
    type: 'ai.railroad',
    config: { isLocomotive, carriages, runningGarrisonSpeedMax: 1, killSpeedMin: 1, speedMax: 3, acceleration: 1.03, braking: 0.97, friction: 0.995, waitAtStationMs: 1000 },
  });
  objects.push(
    { id: 'fx.TrLoco', kinds: ['selectable', 'vehicle'], geometry: { shape: 'box', majorRadius: 20, minorRadius: 10, height: 10 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], components: [body('body.active', 500), rail(true, ['fx.TrCar', 'fx.TrCar']), die] },
    { id: 'fx.TrCar', kinds: ['selectable', 'vehicle'], geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], components: [body('body.active', 500), rail(false, []), die] },
    { id: 'fx.TrStation', kinds: ['selectable', 'structure'], geometry: { shape: 'box', majorRadius: 15, minorRadius: 15, height: 20 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], components: [body('body.structure', 200), die] },
    { id: 'fx.TrPlant', kinds: ['selectable', 'structure', 'fsPower'], geometry: { shape: 'box', majorRadius: 15, minorRadius: 15, height: 20 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], components: [body('body.structure', 200), die] },
  );
  return { ...base, objects: [...(base.objects ?? []), ...objects] };
}
