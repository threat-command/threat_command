// Team templates from the `ScriptTeams` dicts (plan 7.3 item 4): `TeamTemplateInfo::TeamTemplateInfo(Dict*)`, Team.cpp:617-760.
// A unit slot counts only when its type key exists and its maximum is above zero (`max>0 && exists`); a key a dict lacks reads as the type's default
// (0, false, empty), which is also what EA's `Dict::getInt(key, &exists)` returns. Script references are plain names; an empty name is null.
import type { RawDict, RawDictValue } from '@threat-command/formats';
import type { AiTeamV3 } from '@threat-command/packs';

const MAX_UNITS = 7;
const MAX_GENERIC_HOOKS = 16; // MAX_GENERIC_SCRIPTS

class TeamDict {
  private readonly values = new Map<string, RawDictValue>();
  constructor(d: RawDict) {
    for (const [k, v] of d) this.values.set(k, v);
  }
  has(key: string): boolean {
    return this.values.has(key);
  }
  str(key: string): string {
    const v = this.values.get(key);
    return v !== undefined && (v.type === 'ascii' || v.type === 'unicode') ? v.value : '';
  }
  int(key: string): number {
    const v = this.values.get(key);
    if (v === undefined) return 0;
    if (v.type === 'int' || v.type === 'real') return Math.trunc(v.value);
    if (v.type === 'bool') return v.value ? 1 : 0;
    return 0;
  }
  real(key: string): number {
    const v = this.values.get(key);
    return v !== undefined && (v.type === 'real' || v.type === 'int') ? v.value : 0;
  }
  bool(key: string): boolean {
    const v = this.values.get(key);
    if (v === undefined) return false;
    return v.type === 'bool' ? v.value : v.type === 'int' ? v.value !== 0 : false;
  }
}

export interface TeamEnv {
  /** An object template name to its ruleset id, or undefined. */
  object(name: string): string | undefined;
  dead(what: string, name: string): void;
}

const orNull = (s: string): string | null => (s === '' ? null : s);

/** `teamOwner` of a dict (the skirmish player whose list the team belongs to). */
export function teamOwner(d: RawDict): string {
  return new TeamDict(d).str('teamOwner');
}

export function compileTeam(d: RawDict, env: TeamEnv): AiTeamV3 {
  const t = new TeamDict(d);
  const units: AiTeamV3['units'] = [];
  for (let i = 1; i <= MAX_UNITS; i++) {
    const type = t.str(`teamUnitType${i}`);
    const max = t.int(`teamUnitMaxCount${i}`);
    if (!t.has(`teamUnitType${i}`) || max <= 0) continue;
    const id = type === '<none>' || type === '' ? undefined : env.object(type);
    if (id === undefined) {
      if (type !== '<none>' && type !== '') env.dead('object', type);
      continue;
    }
    units.push({ template: id, min: t.int(`teamUnitMinCount${i}`), max });
  }
  const genericHooks: string[] = [];
  for (let i = 0; i < MAX_GENERIC_HOOKS; i++) {
    const name = t.str(`teamGenericScriptHook${i}`);
    if (name !== '') genericHooks.push(name);
  }
  return {
    name: t.str('teamName'),
    units,
    priority: t.int('teamProductionPriority'),
    successIncrease: t.int('teamProductionPrioritySuccessIncrease'),
    failureDecrease: t.int('teamProductionPriorityFailureDecrease'),
    maxInstances: t.int('teamMaxInstances'),
    productionCondition: orNull(t.str('teamProductionCondition')),
    onCreate: orNull(t.str('teamOnCreateScript')),
    genericHooks,
    initialIdleFrames: t.int('teamInitialIdleFrames'),
    autoReinforce: t.bool('teamAutoReinforce'),
    recruitable: t.bool('teamIsAIRecruitable'),
    executeActionsOnCreate: t.bool('teamExecutesActionsOnCreate'),
    aggressiveness: t.int('teamAggressiveness'),
    onDestroyed: orNull(t.str('teamOnDestroyedScript')),
    onIdle: orNull(t.str('teamOnIdleScript')),
    enemySighted: orNull(t.str('teamEnemySightedScript')),
    allClear: orNull(t.str('teamAllClearScript')),
    onUnitDestroyed: orNull(t.str('teamOnUnitDestroyedScript')),
    attackCommonTarget: t.bool('teamAttackCommonTarget'),
    destroyedThreshold: t.real('teamDestroyedThreshold'),
    singleton: t.bool('teamIsSingleton'),
  };
}
