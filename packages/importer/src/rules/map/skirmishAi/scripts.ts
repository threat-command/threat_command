// The script compiler (plan 7.3 item 4): one skirmish player's `ScbScriptList` to `AiScriptV3[]` in the closed vocabulary of vocabulary.ts, with the
// object lists and attack priority sets the scripts define folded into data and the kinds no interpreter implements counted in a ledger.
//
// Folding follows the game's own semantics. `OBJECTLIST_ADDOBJECTTYPE` fills a named list that conditions and actions later name in place of a
// template (`ScriptEngine::getObjectTypes`); `SET_ATTACK_PRIORITY_THING` sets, per priority set, a priority for a template or for every member of a list
// (`ScriptEngine::setPriorityThing`, the last write wins, a set not otherwise written has `ATTACK_PRIORITY_DEFAULT` 1). Both run once at the start
// of a game in the stock lists ("Paper Work" and "Attack Priorities"), so they are evaluated at import and the scripts that carried them keep their
// remaining actions. A group's activity and subroutine flags are folded into its scripts (`ScriptEngine::callSubroutine`, `executeScripts`): no
// stock group is inactive or a subroutine and nothing enables or disables a group by name, which the compiler checks and reports.
import type { AiActionV3, AiArgV3, AiConditionV3, AiScriptV3 } from '@threat-command/packs';
import type { ScbCall, ScbGroup, ScbParam, ScbScript, ScbScriptList } from '@threat-command/formats';
import { ACTION_BY_EA, ACTION_BY_EA_V5, CONDITION_BY_EA, CONDITION_BY_EA_V5, convert, secondsToTicks } from './vocabulary';
import type { ArgSpec, ConvEnv, Row } from './vocabulary';

export interface ScriptDiag { severity: 'error' | 'warning' | 'info'; code: string; message: string }

export interface CompiledList {
  scripts: AiScriptV3[];
  objectLists: { name: string; templates: string[] }[];
  attackPrioritySets: { name: string; defaultPriority: number; entries: { template: string; priority: number }[] }[];
  /** Kinds with no interpreter (engine kind, or the EA name of a kind the vocabulary has no row for) and the number of scripts using each; sorted by kind. */
  unsupported: { kind: string; scripts: number }[];
}

/** EA's `ATTACK_PRIORITY_DEFAULT` (ScriptEngine.cpp:148). */
export const ATTACK_PRIORITY_DEFAULT = 1;

const FOLDED = new Set(['OBJECTLIST_ADDOBJECTTYPE', 'SET_ATTACK_PRIORITY_THING']);

interface Placed { script: ScbScript; group: ScbGroup | null }

function placed(list: ScbScriptList): Placed[] {
  return [...list.scripts.map((script) => ({ script, group: null })), ...list.groups.flatMap((group) => group.scripts.map((script) => ({ script, group })))];
}

/** The ENABLE/DISABLE/CALL/SEQUENTIAL actions' targets that name a group instead of a script (none in the stock lists). */
const SCRIPT_TARGETS = new Set(['ENABLE_SCRIPT', 'DISABLE_SCRIPT', 'CALL_SUBROUTINE', 'TEAM_EXECUTE_SEQUENTIAL_SCRIPT']);

export interface CompileOptions {
  listName: string;
  env: Omit<ConvEnv, 'objectLists' | 'listName'>;
  diag(d: ScriptDiag): void;
  /** True for a gen.rules/5 build: the nine GLA kinds have rows (an earlier schema counts them as unsupported, as it always did). */
  v5?: boolean;
}

function argsOf(spec: readonly ArgSpec[], params: readonly ScbParam[], env: ConvEnv): AiArgV3[] {
  return spec.map((a) => ('lit' in a ? a.lit : convert(a[1], params[a[0]] as ScbParam, env)));
}

function signatureOk(row: Row, call: ScbCall): boolean {
  return call.params.length === row.sig.length && row.sig.every((t, i) => call.params[i]!.typeName === t);
}

export function compileList(list: ScbScriptList, opts: CompileOptions): CompiledList {
  const all = placed(list);

  // pass 1: the object lists (an action defines a template of a list), then the priority sets (which may name those lists)
  const lists = new Map<string, string[]>();
  const probe: ConvEnv = { ...opts.env, listName: opts.listName, objectLists: lists };
  const pending: { set: string; type: string; priority: number }[] = [];
  for (const { script } of all) {
    for (const a of [...script.actions, ...script.actionsFalse]) {
      if (a.kind === 'OBJECTLIST_ADDOBJECTTYPE') {
        const [listParam, typeParam] = a.params;
        if (a.params.length !== 2 || listParam === undefined || typeParam === undefined) {
          opts.diag({ severity: 'error', code: 'ai-bad-signature', message: `${opts.listName}/${script.name}: OBJECTLIST_ADDOBJECTTYPE has ${a.params.length} parameters, not 2` });
          continue;
        }
        const id = opts.env.object(typeParam.string);
        if (id === undefined) {
          opts.env.dead('object', typeParam.string);
          continue;
        }
        const members = lists.get(listParam.string) ?? [];
        if (!members.includes(id)) members.push(id);
        lists.set(listParam.string, members);
      } else if (a.kind === 'SET_ATTACK_PRIORITY_THING') {
        const [setParam, typeParam, prioParam] = a.params;
        if (a.params.length !== 3 || setParam === undefined || typeParam === undefined || prioParam === undefined) {
          opts.diag({ severity: 'error', code: 'ai-bad-signature', message: `${opts.listName}/${script.name}: SET_ATTACK_PRIORITY_THING has ${a.params.length} parameters, not 3` });
          continue;
        }
        pending.push({ set: setParam.string, type: typeParam.string, priority: prioParam.int });
      }
    }
  }
  const sets = new Map<string, Map<string, number>>();
  for (const p of pending) {
    let templates: readonly string[];
    const members = lists.get(p.type);
    if (members !== undefined) templates = members;
    else {
      const id = opts.env.object(p.type);
      if (id === undefined) {
        opts.env.dead('object', p.type);
        continue; // EA: "Attempting to set attack priority on an invalid thing" and no set is allocated
      }
      templates = [id];
    }
    const set = sets.get(p.set) ?? new Map<string, number>();
    for (const t of templates) set.set(t, p.priority);
    sets.set(p.set, set);
  }

  // pass 2: the scripts
  const ledger = new Map<string, Set<number>>();
  const note = (kind: string, index: number): void => {
    const s = ledger.get(kind) ?? new Set<number>();
    s.add(index);
    ledger.set(kind, s);
  };
  const scriptNames = new Set(all.map((p) => p.script.name));
  const groupNames = new Set(list.groups.map((g) => g.name));
  const scripts: AiScriptV3[] = all.map(({ script, group }, index) => {
    const where = `${opts.listName}/${script.name}`;
    const condition = (c: ScbCall): AiConditionV3 => {
      const row = (opts.v5 ? CONDITION_BY_EA_V5 : CONDITION_BY_EA).get(c.kind);
      if (row === undefined || !signatureOk(row, c)) {
        opts.diag({
          severity: row === undefined ? 'warning' : 'error', code: row === undefined ? 'ai-unknown-kind' : 'ai-bad-signature',
          message: `${where}: condition ${c.kind}(${c.params.map((p) => p.typeName).join(', ')}) ${row === undefined ? 'has no engine kind' : `does not match ${row.sig.join(', ')}`}; it compiles to a false condition`,
        });
        note(row === undefined ? c.kind : row.kind, index);
        return { kind: 'unsupported', args: [c.kind] };
      }
      if (row.unsupported) note(row.kind, index);
      return { kind: row.kind, args: argsOf(row.args, c.params, probe) };
    };
    const action = (a: ScbCall): AiActionV3 | null => {
      if (FOLDED.has(a.kind)) return null;
      if (SCRIPT_TARGETS.has(a.kind) && a.params[0] !== undefined) {
        const target = a.params[0].string;
        if (groupNames.has(target)) opts.diag({ severity: 'warning', code: 'ai-group-target', message: `${where}: ${a.kind} names the group "${target}"; groups are folded into their scripts, so this does nothing` });
        else if (!scriptNames.has(target)) opts.diag({ severity: 'warning', code: 'ai-dangling-script', message: `${where}: ${a.kind} names the script "${target}", which the list does not define` });
      }
      if (a.kind === 'SET_MILLISECOND_TIMER' && a.params.length === 2 && a.params[0]!.typeName === 'COUNTER' && a.params[1]!.typeName === 'REAL') {
        return { kind: 'setTimer', args: [a.params[0]!.string, secondsToTicks(a.params[1]!.real)] };
      }
      // an old one-parameter SKIRMISH_BUILD_BASE_DEFENSE_FRONT meant front (0) or flank (non-zero) (Scripts.cpp "heal old files")
      if (a.kind === 'SKIRMISH_BUILD_BASE_DEFENSE_FRONT' && a.params.length === 1) {
        return { kind: a.params[0]!.int !== 0 ? 'buildDefenseFlank' : 'buildDefenseFront', args: [] };
      }
      const row = (opts.v5 ? ACTION_BY_EA_V5 : ACTION_BY_EA).get(a.kind);
      if (row === undefined || !signatureOk(row, a)) {
        opts.diag({
          severity: row === undefined ? 'warning' : 'error', code: row === undefined ? 'ai-unknown-kind' : 'ai-bad-signature',
          message: `${where}: action ${a.kind}(${a.params.map((p) => p.typeName).join(', ')}) ${row === undefined ? 'has no engine kind' : `does not match ${row.sig.join(', ')}`}; it is dropped`,
        });
        note(row === undefined ? a.kind : row.kind, index);
        return null;
      }
      if (row.unsupported) note(row.kind, index);
      return { kind: row.kind, args: argsOf(row.args, a.params, probe) };
    };
    const actions = (list: readonly ScbCall[]): AiActionV3[] => list.map(action).filter((x): x is AiActionV3 => x !== null);
    const difficulties = (['easy', 'normal', 'hard'] as const).filter((d) => script[d]);
    return {
      name: script.name,
      active: script.active && (group?.active ?? true),
      oneShot: script.oneShot,
      difficulties: [...difficulties],
      subroutine: script.subroutine || (group?.subroutine ?? false),
      delaySeconds: script.delaySeconds,
      // an OrCondition with no condition is skipped by the game (ScriptEngine::evaluateConditions: "No conditions, so go to the next or"), not true
      when: script.conditions.filter((ands) => ands.length > 0).map((ands) => ands.map(condition)),
      then: actions(script.actions),
      otherwise: actions(script.actionsFalse),
    };
  });

  return {
    scripts,
    objectLists: [...lists].map(([name, templates]) => ({ name, templates: [...templates] })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    attackPrioritySets: [...sets]
      .map(([name, entries]) => ({
        name,
        defaultPriority: ATTACK_PRIORITY_DEFAULT,
        entries: [...entries].map(([template, priority]) => ({ template, priority })).sort((a, b) => (a.template < b.template ? -1 : a.template > b.template ? 1 : 0)),
      }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    unsupported: [...ledger].map(([kind, s]) => ({ kind, scripts: s.size })).sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0)),
  };
}
