// The AI plan of `fixture:glaC` (plan 8 item 7 / WP-C): the faction `fxgc.AiGla` plays on the stock fixture economy (command centre, power plant, barracks, Rangers, a dozer) and its scripts use
// the nine kinds of the GLA lists, one script per kind with an observable outcome (a counter, a flag, a timer, a build entry). Literal values, written by hand.
//
//   Build power / Build barracks    the base, as `fixture:skirmish`'s plan builds it
//   Tunnel team wanted              the production condition of `teamTunnel` (two Stalkers) once a barracks stands
//   Fired        playerTriggeredSpecialPower(this, PowerHq)  -> teamIncreasePriority(teamTunnel), counter _FIRED
//   Completed    playerCompletedSpecialPower(this, PowerHq)  -> flag _TUNNEL_READY
//   Guard        flag _TUNNEL_READY                           -> teamGuardInTunnelNetwork(teamTunnel), flag _GUARDING
//   Entered      teamEnteredAreaEntirely(teamTunnel, CombatZone, 3) -> counter _ENTERED, setRandomTimer(_TA, 300, 400)   (once)
//   Stealthy     teamSomeHaveObjectStatus(teamTunnel, stealthed) -> counter _STEALTHY, setRandomMsecTimer(_TB, 30, 60)   (once)
//   Nearest      timerExpired(_TA)                           -> aiBuildTypeNearestTeam(this, fx.PowerPlant, teamTunnel), once
import type { RulesetInput } from '../../src';

type Plan = NonNullable<RulesetInput['skirmishAi']>[number];

const step = (kind: string, ...args: unknown[]) => ({ kind, args });
const cmp = (c: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne') => ({ cmp: c });
const T = { team: { named: 'teamTunnel' } };
const script = (name: string, when: unknown[][], then: unknown[], over: Record<string, unknown> = {}) =>
  ({ name, active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 0, when, then, otherwise: [], ...over });

export function glaCPlan(faction = 'fxgc.AiGla'): Plan {
  const scripts = [
    script('Build power', [[step('hasObjectCount', 'fx.PowerPlant', cmp('lt'), 1)]], [step('buildBuilding', 'fx.PowerPlant')], { delaySeconds: 2 }),
    script('Build barracks', [[step('builtByPlayer', 'fx.PowerPlant', cmp('ge'), 1), step('hasObjectCount', 'fx.Barracks', cmp('lt'), 1)]], [step('buildBuilding', 'fx.Barracks')], { delaySeconds: 2 }),
    script('Tunnel team wanted', [[step('builtByPlayer', 'fx.Barracks', cmp('ge'), 1)]], []),
    script('Fired', [[step('playerTriggeredSpecialPower', { player: 'this' }, 'fxgc.PowerHq')]], [step('teamIncreasePriority', T), step('incrementCounter', '_FIRED', 1)]),
    script('Completed', [[step('playerCompletedSpecialPower', { player: 'this' }, 'fxgc.PowerHq')]], [step('setFlag', '_TUNNEL_READY', true)]),
    script('Guard', [[step('flag', '_TUNNEL_READY', true)]], [step('teamGuardInTunnelNetwork', T), step('setFlag', '_GUARDING', true), step('setFlag', '_TUNNEL_READY', false)]),
    script('Entered', [[step('teamEnteredAreaEntirely', T, { area: { map: 'CombatZone' } }, 3)]], [step('incrementCounter', '_ENTERED', 1), step('setRandomTimer', '_TA', 300, 400)], { oneShot: true }),
    script('Stealthy', [[step('teamSomeHaveObjectStatus', T, 'stealthed')]], [step('incrementCounter', '_STEALTHY', 1), step('setRandomMsecTimer', '_TB', 30, 60)], { oneShot: true }),
    script('Nearest', [[step('timerExpired', '_TA')]], [step('aiBuildTypeNearestTeam', { player: 'this' }, 'fx.PowerPlant', T)], { oneShot: true }),
  ];
  return {
    id: faction,
    sideInfo: { gatherers: { easy: 1, normal: 1, hard: 1 }, baseDefense: null, skillSets: [] },
    buildList: [
      { template: 'fx.CommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
      { template: 'fx.PowerPlant', pos: { x: 80, y: 0 }, angleDeg: 90, rebuilds: 0, initiallyBuilt: false, automatic: false },
      { template: 'fx.Barracks', pos: { x: 0, y: 90 }, angleDeg: 180, rebuilds: 0, initiallyBuilt: false, automatic: false },
    ],
    teams: [{
      name: 'teamTunnel', units: [{ template: 'fxgc.Stalker', min: 2, max: 2 }], priority: 5, successIncrease: 2, failureDecrease: 1, maxInstances: 1, productionCondition: 'Tunnel team wanted',
      onCreate: null, genericHooks: [], initialIdleFrames: 0, autoReinforce: false, recruitable: true, executeActionsOnCreate: false, aggressiveness: 0,
    }],
    scripts,
    objectLists: [],
    attackPrioritySets: [],
    unsupported: [],
  } as unknown as Plan;
}

/**
 * `fxgc.AiGlaTrucks`: the plan of `gla-ai-disguise`. The base is the same; teamTrucks is a Bomb Truck, which is disguised on the nearest enemy Crusader as soon as it exists
 * (`teamAllUseCommandButtonOnNearestObjectType` with `Command_DisguiseAsVehicle`, the lists' own action) and then hunts.
 */
export function glaCTruckPlan(faction = 'fxgc.AiGlaTrucks'): Plan {
  const base = glaCPlan(faction) as unknown as { scripts: unknown[]; teams: Record<string, unknown>[] };
  const TT = { team: { named: 'teamTrucks' } };
  return {
    ...(base as object),
    scripts: [
      script('Build power', [[step('hasObjectCount', 'fx.PowerPlant', cmp('lt'), 1)]], [step('buildBuilding', 'fx.PowerPlant')], { delaySeconds: 2 }),
      script('Build barracks', [[step('builtByPlayer', 'fx.PowerPlant', cmp('ge'), 1), step('hasObjectCount', 'fx.Barracks', cmp('lt'), 1)]], [step('buildBuilding', 'fx.Barracks')], { delaySeconds: 2 }),
      script('Trucks wanted', [[step('builtByPlayer', 'fx.Barracks', cmp('ge'), 1)]], []),
      script('Disguise', [[step('teamHasUnits', TT)]], [step('teamAllUseCommandButtonOnNearestObjectType', TT, 'fxgc.CmdDisguise', 'fxgc.Crusader'), step('setFlag', '_DISGUISED', true)], { oneShot: true, delaySeconds: 3 }),
      script('Attack', [[step('flag', '_DISGUISED', true)]], [step('teamHunt', TT)], { oneShot: true, delaySeconds: 5 }),
    ],
    teams: [{
      name: 'teamTrucks', units: [{ template: 'fxgc.BombTruck', min: 1, max: 1 }], priority: 5, successIncrease: 2, failureDecrease: 1, maxInstances: 1, productionCondition: 'Trucks wanted',
      onCreate: null, genericHooks: [], initialIdleFrames: 0, autoReinforce: false, recruitable: true, executeActionsOnCreate: false, aggressiveness: 0,
    }],
  } as unknown as Plan;
}
