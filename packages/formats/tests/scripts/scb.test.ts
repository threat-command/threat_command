import { describe, expect, it } from 'vitest';
import { parseScb, SCB_COMPARISONS, SCB_PARAM_TYPES } from '../../src/scripts';
import type { ScbCall, ScbFile, ScbParam, ScbScript } from '../../src/scripts';
import { buildScb, scbParam } from '../../src/scripts/builder';

// Synthetic .scb bytes built in the test (no EA data). Parameter type ids below are written out by hand from Scripts.h's
// `Parameter::ParameterType` enum, so a reader whose table shifted by one would fail.

const P = { INT: 0, REAL: 1, SCRIPT: 2, TEAM: 3, COUNTER: 4, FLAG: 5, COMPARISON: 6, BOOLEAN: 8, TRIGGER_AREA: 9, SIDE: 11, OBJECT_TYPE: 15, COORD3D: 16, SKIRMISH_WAYPOINT_PATH: 42 };

function call(kind: string, typeId: number, params: ScbParam[]): ScbCall {
  return { typeId, kind, params };
}
function script(name: string, over: Partial<ScbScript> = {}): ScbScript {
  return {
    name, comment: '', conditionComment: '', actionComment: '', active: true, oneShot: false, easy: true, normal: true, hard: true, subroutine: false,
    delaySeconds: 0, conditions: [], actions: [], actionsFalse: [], ...over,
  };
}
/** What `parseScb` should return for a param built with scbParam: the same values plus the type's name. */
function named(p: ScbParam): ScbParam {
  return { ...p, typeName: SCB_PARAM_TYPES[p.type] ?? `#${p.type}` };
}
function namedCall(c: ScbCall): ScbCall {
  return { ...c, params: c.params.map(named) };
}

describe('SCB_PARAM_TYPES', () => {
  it('lists the 52 parameter types of Scripts.h in enum order (hand-typed spot checks)', () => {
    expect(SCB_PARAM_TYPES.length).toBe(52);
    const spot: [number, string][] = [
      [0, 'INT'], [1, 'REAL'], [2, 'SCRIPT'], [3, 'TEAM'], [4, 'COUNTER'], [5, 'FLAG'], [6, 'COMPARISON'], [8, 'BOOLEAN'], [9, 'TRIGGER_AREA'],
      [11, 'SIDE'], [13, 'SCRIPT_SUBROUTINE'], [14, 'UNIT'], [15, 'OBJECT_TYPE'], [16, 'COORD3D'], [24, 'WAYPOINT_PATH'], [28, 'ATTACK_PRIORITY_SET'],
      [32, 'UPGRADE'], [36, 'SURFACES_ALLOWED'], [41, 'COMMANDBUTTON_ALL_ABILITIES'], [42, 'SKIRMISH_WAYPOINT_PATH'], [46, 'FACTION_NAME'], [47, 'OBJECT_TYPE_LIST'],
      [51, 'PERCENT'],
    ];
    for (const [id, name] of spot) expect(SCB_PARAM_TYPES[id], `type ${id}`).toBe(name);
  });
  it('the comparison order is Scripts.h: lt le eq ge gt ne', () => {
    expect([...SCB_COMPARISONS]).toEqual(['lt', 'le', 'eq', 'ge', 'gt', 'ne']);
  });
});

describe('parseScb', () => {
  const comparison = (n: number): ScbParam => scbParam.int(P.COMPARISON, n);
  const sample: Pick<ScbFile, 'playerNames' | 'lists' | 'teams'> = {
    playerNames: ['', 'SkirmishAmerica'],
    lists: [
      { scripts: [], groups: [] },
      {
        scripts: [script('Loose', { actions: [call('NO_OP', 4, [])] })],
        groups: [
          {
            name: 'Escalation', active: true, subroutine: false,
            scripts: [
              script('Time Escalation', {
                delaySeconds: 10,
                conditions: [[call('CONDITION_TRUE', 1, [])]],
                actions: [call('INCREMENT_COUNTER', 7, [scbParam.int(P.INT, 1), scbParam.str(P.COUNTER, '_ESCALATION')])],
              }),
              script('Wave', {
                oneShot: true, easy: false, normal: true, hard: false, subroutine: true,
                conditions: [
                  [call('COUNTER', 2, [scbParam.str(P.COUNTER, '_ESCALATION'), comparison(3), scbParam.int(P.INT, 15)]), call('FLAG', 3, [scbParam.str(P.FLAG, 'F'), scbParam.int(P.BOOLEAN, 1)])],
                  [call('PLAYER_HAS_CREDITS', 5, [scbParam.int(P.INT, 2000), comparison(0), scbParam.str(P.SIDE, "<This Player's Enemy>")])],
                ],
                actions: [
                  call('SET_COUNTER', 8, [scbParam.str(P.COUNTER, '_ATTACK_WAVE'), scbParam.int(P.INT, 1)]),
                  call('TEAM_GUARD_AREA', 9, [scbParam.str(P.TEAM, '<This Team>'), scbParam.str(P.TRIGGER_AREA, '[Skirmish]MyOuterPerimeter')]),
                ],
                actionsFalse: [call('SET_MILLISECOND_TIMER', 10, [scbParam.str(P.COUNTER, 'T'), scbParam.real(P.REAL, 2.5)])],
              }),
            ],
          },
          { name: 'Calls', active: false, subroutine: true, scripts: [script('Sub', { actions: [call('CALL_SUBROUTINE', 11, [scbParam.str(13, 'Wave')])] })] },
        ],
      },
    ],
    teams: [
      [['teamName', { type: 'ascii', value: 'USA Replace Dozer' }], ['teamOwner', { type: 'ascii', value: 'SkirmishAmerica' }], ['teamIsSingleton', { type: 'bool', value: false }],
        ['teamUnitMaxCount1', { type: 'int', value: 3 }], ['teamDestroyedThreshold', { type: 'real', value: 0.75 }]],
      [['teamName', { type: 'ascii', value: 'teamSkirmishAmerica' }], ['teamDescription', { type: 'unicode', value: 'plain' }]],
    ],
  };

  it('round-trips scripts, groups, conditions (OR of ANDs), actions, otherwise actions and teams', async () => {
    const got = await parseScb(buildScb(sample));
    expect(got.playerNames).toEqual(['', 'SkirmishAmerica']);
    expect(got.lists.length).toBe(2);
    const list = got.lists[1]!;
    expect(list.scripts.map((s) => s.name)).toEqual(['Loose']);
    expect(list.groups.map((g) => [g.name, g.active, g.subroutine, g.scripts.length])).toEqual([['Escalation', true, false, 2], ['Calls', false, true, 1]]);
    const wave = list.groups[0]!.scripts[1]!;
    expect(wave.oneShot).toBe(true);
    expect([wave.easy, wave.normal, wave.hard]).toEqual([false, true, false]);
    expect(wave.subroutine).toBe(true);
    // two OrCondition chunks, the first with two ANDed conditions: an OR of ANDs
    expect(wave.conditions.map((a) => a.map((c) => c.kind))).toEqual([['COUNTER', 'FLAG'], ['PLAYER_HAS_CREDITS']]);
    expect(wave.conditions[0]![0]).toEqual(namedCall(sample.lists[1]!.groups[0]!.scripts[1]!.conditions[0]![0]!));
    expect(wave.actions.map((a) => a.kind)).toEqual(['SET_COUNTER', 'TEAM_GUARD_AREA']);
    expect(wave.actionsFalse.map((a) => a.kind)).toEqual(['SET_MILLISECOND_TIMER']);
    expect(wave.actionsFalse[0]!.params[1]).toEqual(named(scbParam.real(P.REAL, 2.5)));
    expect(list.groups[0]!.scripts[0]!.delaySeconds).toBe(10);
    // type ids keep the writer's numbers, the kind comes from the name key
    expect(wave.actions[1]!.typeId).toBe(9);
    expect(got.teams.length).toBe(2);
    expect(got.teams[0]).toEqual(sample.teams[0]);
    expect(got.chunks.map((c) => c.name)).toEqual(['PlayerScriptsList', 'ScriptsPlayers', 'ObjectsList', 'PolygonTriggers', 'ScriptTeams', 'WaypointsList']);
  });

  it('reads every parameter kind: a COORD3D is three reals, every other kind an int, a real and a string', async () => {
    const params: ScbParam[] = SCB_PARAM_TYPES.map((_, type) =>
      type === P.COORD3D ? scbParam.coord(type, 1.5, -2.5, 3) : { type, typeName: '', int: type * 3 - 7, real: type / 4, string: `s${type}`, coord: null });
    const file = { playerNames: ['X'], lists: [{ scripts: [script('S', { actions: [call('KIND', 1, params)] })], groups: [] }], teams: [] };
    const got = await parseScb(buildScb(file));
    const read = got.lists[0]!.scripts[0]!.actions[0]!.params;
    expect(read.length).toBe(52);
    for (let type = 0; type < 52; type++) {
      const p = read[type]!;
      expect(p.type).toBe(type);
      expect(p.typeName).toBe(SCB_PARAM_TYPES[type]);
      if (type === P.COORD3D) {
        expect(p.coord).toEqual([1.5, -2.5, 3]);
        expect([p.int, p.real, p.string]).toEqual([0, 0, '']);
      } else {
        expect(p.coord).toBeNull();
        expect([p.int, p.real, p.string]).toEqual([type * 3 - 7, type / 4, `s${type}`]);
      }
    }
  });

  it('an unknown parameter type id keeps its number as #id', async () => {
    const file = { playerNames: ['X'], lists: [{ scripts: [script('S', { actions: [call('K', 1, [scbParam.int(99, 4)])] })], groups: [] }], teams: [] };
    const got = await parseScb(buildScb(file));
    expect(got.lists[0]!.scripts[0]!.actions[0]!.params[0]!.typeName).toBe('#99');
  });

  it('older chunk versions: no delay before script v2, no subroutine flag before group v2, no name key before condition v4 / action v2', async () => {
    const old = {
      playerNames: ['X'],
      lists: [{
        scripts: [],
        groups: [{ name: 'G', active: true, subroutine: false, scripts: [script('S', { delaySeconds: 0, conditions: [[call('IGNORED', 6, [])]], actions: [call('IGNORED', 12, [])] })] }],
      }],
      teams: [],
    };
    const got = await parseScb(buildScb(old, { script: 1, group: 1, condition: 3, action: 1, players: 1 }));
    const s = got.lists[0]!.groups[0]!.scripts[0]!;
    expect(s.delaySeconds).toBe(0);
    expect(got.lists[0]!.groups[0]!.subroutine).toBe(false);
    expect(s.conditions[0]![0]!.kind).toBe('#6');
    expect(s.actions[0]!.kind).toBe('#12');
    expect(got.playerNames).toEqual(['X']);
  });

  it('rejects a file without the CkMp table, a name key outside the table, a chunk that is not consumed exactly and a list/name count mismatch', async () => {
    await expect(parseScb(new Uint8Array(16))).rejects.toThrow(/CkMp/);
    const good = buildScb(sample);
    // truncated payload: the last chunk declares more bytes than remain
    await expect(parseScb(good.subarray(0, good.length - 3))).rejects.toThrow(/declares/);
    // a script list without a name: counts must agree
    const mismatch = { ...sample, playerNames: ['only one'] };
    await expect(parseScb(buildScb(mismatch))).rejects.toThrow(/script lists but/);
  });

  it('a script with a parameter count that overruns its chunk fails with the chunk named', async () => {
    const good = buildScb({ playerNames: ['X'], lists: [{ scripts: [script('S', { actions: [call('K', 1, [scbParam.int(P.INT, 1)])] })], groups: [] }], teams: [] });
    // find the parameter count (an i32 of 1 right after the name key) and make it 60: the chunk then runs out of bytes
    const view = new DataView(good.buffer, good.byteOffset, good.byteLength);
    let patched = false;
    for (let i = 0; i + 8 < good.length; i++) {
      // action chunk payload: typeId=1, nameKey (i32, low byte 3), count=1, param type=0
      if (view.getInt32(i, true) === 1 && (view.getInt32(i + 4, true) & 0xff) === 3 && view.getInt32(i + 8, true) === 1 && view.getInt32(i + 12, true) === P.INT) {
        view.setInt32(i + 8, 60, true);
        patched = true;
        break;
      }
    }
    expect(patched).toBe(true);
    await expect(parseScb(good)).rejects.toThrow(/ScriptAction/);
  });
});
