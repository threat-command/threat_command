// The nine skirmish-AI kinds the generals' GLA lists add (gen.rules/5, GLA milestone plan section 6 item 3), one signature test each: the EA parameter types the row requires, the
// engine kind, and the argument layout the sim's fixed kinds read (`docs/formats/ruleset-v5.md`). A gen.rules/4 compile keeps them unsupported (conditions become `unsupported`, actions
// are dropped), and a call whose parameters do not match the row's signature is reported and compiled to nothing.
import { describe, expect, it } from 'vitest';
import { parseScb } from '@threat-command/formats';
import type { ScbCall, ScbParam, ScbScript } from '@threat-command/formats';
import { buildScb, scbParam } from '@threat-command/formats/testing';
import { compileList } from '../../../src/rules/map/skirmishAi/scripts';
import type { ScriptDiag } from '../../../src/rules/map/skirmishAi/scripts';
import { ACTION_ROWS_V5, CONDITION_ROWS_V5, secondsToTicks } from '../../../src/rules/map/skirmishAi/vocabulary';

const P = { INT: 0, REAL: 1, TEAM: 3, COUNTER: 4, TRIGGER_AREA: 9, SIDE: 11, OBJECT_TYPE: 15, SPECIAL_POWER: 30, SURFACES_ALLOWED: 36, OBJECT_STATUS: 40 } as const;
const prm = {
  int: (n: number): ScbParam => scbParam.int(P.INT, n),
  real: (n: number): ScbParam => scbParam.real(P.REAL, n),
  counter: (s: string): ScbParam => scbParam.str(P.COUNTER, s),
  side: (s = '<This Player>'): ScbParam => scbParam.str(P.SIDE, s),
  team: (s = '<This Team>'): ScbParam => scbParam.str(P.TEAM, s),
  area: (s: string): ScbParam => scbParam.str(P.TRIGGER_AREA, s),
  obj: (s: string): ScbParam => scbParam.str(P.OBJECT_TYPE, s),
  power: (s: string): ScbParam => scbParam.str(P.SPECIAL_POWER, s),
  surfaces: (n: number): ScbParam => scbParam.int(P.SURFACES_ALLOWED, n),
  status: (s: string): ScbParam => scbParam.str(P.OBJECT_STATUS, s),
};
const call = (kind: string, ...params: ScbParam[]): ScbCall => ({ typeId: 1, kind, params });
function script(name: string, over: Partial<ScbScript> = {}): ScbScript {
  return {
    name, comment: '', conditionComment: '', actionComment: '', active: true, oneShot: false, easy: true, normal: true, hard: true, subroutine: false,
    delaySeconds: 0, conditions: [], actions: [], actionsFalse: [], ...over,
  };
}

const diags: ScriptDiag[] = [];
const env = {
  object: (n: string) => (n.startsWith('GLA') ? `zh.${n}` : undefined),
  upgrade: () => undefined,
  science: () => undefined,
  specialPower: (n: string) => (n.startsWith('SpecialAbility') ? `zh.${n}` : undefined),
  faction: () => undefined,
  dead: () => undefined,
};
async function compile(scripts: ScbScript[], v5: boolean) {
  diags.length = 0;
  const f = await parseScb(buildScb({ playerNames: ['SkirmishGLA'], lists: [{ scripts, groups: [] }], teams: [] }));
  return compileList(f.lists[0]!, { listName: 'SkirmishGLA', env, diag: (d) => diags.push(d), v5 });
}

describe('the nine GLA script kinds at gen.rules/5', () => {
  it('has exactly the four condition and five action rows', () => {
    expect(CONDITION_ROWS_V5.map((r) => r.ea)).toEqual(['PLAYER_TRIGGERED_SPECIAL_POWER', 'PLAYER_COMPLETED_SPECIAL_POWER', 'TEAM_ENTERED_AREA_ENTIRELY', 'TEAM_SOME_HAVE_OBJECT_STATUS']);
    expect(ACTION_ROWS_V5.map((r) => r.ea)).toEqual(['AI_PLAYER_BUILD_TYPE_NEAREST_TEAM', 'SET_RANDOM_TIMER', 'SET_RANDOM_MSEC_TIMER', 'TEAM_GUARD_IN_TUNNEL_NETWORK', 'TEAM_INCREASE_PRIORITY']);
  });

  it('PLAYER_TRIGGERED_SPECIAL_POWER and PLAYER_COMPLETED_SPECIAL_POWER: the player and the power id', async () => {
    const out = await compile([script('s', {
      conditions: [[call('PLAYER_TRIGGERED_SPECIAL_POWER', prm.side(), prm.power('SpecialAbilityRebelCaptureBuilding')), call('PLAYER_COMPLETED_SPECIAL_POWER', prm.side("<This Player's Enemy>"), prm.power('SpecialAbilityRebelCaptureBuilding'))]],
    })], true);
    expect(out.scripts[0]!.when).toEqual([[
      { kind: 'playerTriggeredSpecialPower', args: [{ player: 'this' }, 'zh.SpecialAbilityRebelCaptureBuilding'] },
      { kind: 'playerCompletedSpecialPower', args: [{ player: 'enemy' }, 'zh.SpecialAbilityRebelCaptureBuilding'] },
    ]]);
    expect(out.unsupported).toEqual([]);
  });

  it('TEAM_ENTERED_AREA_ENTIRELY: the team, the area and the surfaces integer', async () => {
    const out = await compile([script('s', {
      conditions: [[call('TEAM_ENTERED_AREA_ENTIRELY', prm.team(), prm.area('CombatZone'), prm.surfaces(3)), call('TEAM_ENTERED_AREA_ENTIRELY', prm.team('GLA Tunnel Guards'), prm.area('[Skirmish]EnemyOuterPerimeter'), prm.surfaces(1))]],
    })], true);
    expect(out.scripts[0]!.when[0]).toEqual([
      { kind: 'teamEnteredAreaEntirely', args: [{ team: 'this' }, { area: { map: 'CombatZone' } }, 3] },
      { kind: 'teamEnteredAreaEntirely', args: [{ team: { named: 'GLA Tunnel Guards' } }, { area: 'enemyOuter' }, 1] },
    ]);
  });

  it('TEAM_SOME_HAVE_OBJECT_STATUS: the team and the engine status name', async () => {
    const out = await compile([script('s', { conditions: [[call('TEAM_SOME_HAVE_OBJECT_STATUS', prm.team(), prm.status('IS_FIRING_WEAPON'))]] })], true);
    expect(out.scripts[0]!.when[0]).toEqual([{ kind: 'teamSomeHaveObjectStatus', args: [{ team: 'this' }, 'isFiring'] }]);
  });

  it('AI_PLAYER_BUILD_TYPE_NEAREST_TEAM: the player, the object id and the team', async () => {
    const out = await compile([script('s', { actions: [call('AI_PLAYER_BUILD_TYPE_NEAREST_TEAM', prm.side(), prm.obj('GLATunnelNetwork'), prm.team())] })], true);
    expect(out.scripts[0]!.then).toEqual([{ kind: 'aiBuildTypeNearestTeam', args: [{ player: 'this' }, 'zh.GLATunnelNetwork', { team: 'this' }] }]);
  });

  it('SET_RANDOM_TIMER keeps its integer frames; SET_RANDOM_MSEC_TIMER turns its seconds into ticks with the float32 rule', async () => {
    const out = await compile([script('s', {
      actions: [call('SET_RANDOM_TIMER', prm.counter('_DEMO_BUILD'), prm.int(90), prm.int(300)), call('SET_RANDOM_MSEC_TIMER', prm.counter('GLA Random'), prm.real(15), prm.real(120.5))],
    })], true);
    expect(out.scripts[0]!.then).toEqual([
      { kind: 'setRandomTimer', args: ['_DEMO_BUILD', 90, 300] },
      { kind: 'setRandomMsecTimer', args: ['GLA Random', 450, secondsToTicks(120.5)] },
    ]);
    expect(secondsToTicks(120.5)).toBe(3615);
  });

  it('TEAM_GUARD_IN_TUNNEL_NETWORK and TEAM_INCREASE_PRIORITY: the team alone', async () => {
    const out = await compile([script('s', { actions: [call('TEAM_GUARD_IN_TUNNEL_NETWORK', prm.team()), call('TEAM_INCREASE_PRIORITY', prm.team('GLA H 5W Tunnel Guards'))] })], true);
    expect(out.scripts[0]!.then).toEqual([
      { kind: 'teamGuardInTunnelNetwork', args: [{ team: 'this' }] },
      { kind: 'teamIncreasePriority', args: [{ team: { named: 'GLA H 5W Tunnel Guards' } }] },
    ]);
  });

  it('the ledger of unsupported kinds is empty for a script that uses all nine', async () => {
    const out = await compile([script('s', {
      conditions: [[call('PLAYER_TRIGGERED_SPECIAL_POWER', prm.side(), prm.power('SpecialAbilityX')), call('TEAM_SOME_HAVE_OBJECT_STATUS', prm.team(), prm.status('STEALTHED'))]],
      actions: [call('TEAM_GUARD_IN_TUNNEL_NETWORK', prm.team()), call('SET_RANDOM_TIMER', prm.counter('c'), prm.int(1), prm.int(2))],
    })], true);
    expect(out.unsupported).toEqual([]);
    expect(diags).toEqual([]);
  });

  it('a call whose parameters do not match the signature is reported: the condition is `unsupported`, the action is dropped', async () => {
    const out = await compile([script('s', {
      conditions: [[call('TEAM_SOME_HAVE_OBJECT_STATUS', prm.side(), prm.status('STEALTHED'))]],
      actions: [call('SET_RANDOM_TIMER', prm.counter('c'), prm.int(1))],
    })], true);
    expect(out.scripts[0]!.when).toEqual([[{ kind: 'unsupported', args: ['TEAM_SOME_HAVE_OBJECT_STATUS'] }]]);
    expect(out.scripts[0]!.then).toEqual([]);
    expect(diags.map((d) => d.code)).toEqual(['ai-bad-signature', 'ai-bad-signature']);
  });

  it('gen.rules/4 does not know the kinds: they stay in the unsupported ledger, as they always did', async () => {
    const out = await compile([script('s', {
      conditions: [[call('TEAM_SOME_HAVE_OBJECT_STATUS', prm.team(), prm.status('IS_FIRING_WEAPON'))]],
      actions: [call('TEAM_GUARD_IN_TUNNEL_NETWORK', prm.team())],
    })], false);
    expect(out.scripts[0]!.when).toEqual([[{ kind: 'unsupported', args: ['TEAM_SOME_HAVE_OBJECT_STATUS'] }]]);
    expect(out.scripts[0]!.then).toEqual([]);
    expect(out.unsupported).toEqual([{ kind: 'TEAM_GUARD_IN_TUNNEL_NETWORK', scripts: 1 }, { kind: 'TEAM_SOME_HAVE_OBJECT_STATUS', scripts: 1 }]);
  });
});
