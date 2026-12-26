// WP-D additions to `fixture:base` (spread, never edit it): the scenery and neutral objects a map places, and a faction whose start
// building has round numbers so the start ring can be computed by hand.
//   fx.Tree, fx.Ambient          scenery: stay with the client (no spawn kind)
//   fx.Bunker                    a neutral structure
//   fx.GunBoat                   a boat
//   fx.BigHq                     start building, box 30 x 40 x 0: bounding-sphere radius sqrt(30^2 + 40^2) = 50
//   fx.FactionD                  starts with fx.BigHq and three dozers
//   fx.FactionNoHq               a faction with no starting building
import { baseRuleset } from './base';
import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];

const body = (type: 'body.active' | 'body.structure', hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };

export function baseDRuleset(): RulesetInput {
  const base = baseRuleset();
  const objects: Obj[] = [
    { id: 'fx.Tree', kinds: ['immobile', 'shrubbery'], geometry: { shape: 'cylinder', majorRadius: 6, minorRadius: 6, height: 40 }, components: [] },
    { id: 'fx.Ambient', kinds: ['immobile'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, components: [] },
    { id: 'fx.Bunker', kinds: ['selectable', 'structure'], geometry: { shape: 'box', majorRadius: 15, minorRadius: 15, height: 20 }, components: [body('body.structure', 500), die] },
    { id: 'fx.GunBoat', kinds: ['selectable', 'boat'], geometry: { shape: 'box', majorRadius: 20, minorRadius: 8, height: 8 }, components: [body('body.active', 300), die] },
    {
      id: 'fx.BigHq', kinds: ['selectable', 'structure', 'commandCenter'], geometry: { shape: 'box', majorRadius: 30, minorRadius: 40, height: 0 },
      commandSet: 'fx.CommandCenterSet', components: [body('body.structure', 1000), die],
    },
  ];
  return {
    ...base,
    objects: [...(base.objects ?? []), ...objects],
    factions: [
      ...(base.factions ?? []),
      { id: 'fx.FactionD', side: 'fx.usa', playable: true, startMoney: 250, startingBuilding: 'fx.BigHq', startingUnits: ['fx.Dozer', 'fx.Dozer', 'fx.Dozer'], intrinsicSciences: [] },
      { id: 'fx.FactionNoHq', side: 'fx.usa', playable: false, startMoney: 0, startingBuilding: null, startingUnits: ['fx.Dozer'], intrinsicSciences: [] },
    ],
  };
}

