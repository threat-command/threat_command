// The rule engine of one skirmish AI: EA's script engine reduced to what `SkirmishScripts.scb` uses, run over the compiled `AiScriptDef`s (decision M6-S1).
// Counters, flags and countdown timers, script activity, the first random evaluation offset and the per-script period, one-shot scripts, subroutines,
// team context (`<This Team>` and the team a condition names), the difficulty filter, "otherwise" actions and the sequential scripts of teams.
// Ports `ScriptEngine.cpp` (`executeScript` 6950, `evaluateConditions` 7582, `executeActions` 7633, `evaluateAndProgressAllSequentialScripts` 7884) and
// `Team::updateGenericScripts`. Docs: docs/components/ai-rule-engine.md.

import type { AiAction, AiCondition, AiScriptDef, HashWriter, TeamToken } from '../contracts';
import { ACTIONS } from './actions';
import { CONDITIONS } from './conditions';
import type { AiPlayer } from './player';
import type { CounterRt, ScriptRt, TeamInstance } from './state';
import { persistClasses } from '../persist/registry';

/** `rng.int(0, 60)`: a delayed script's first evaluation falls on a random frame in the first two seconds (ScriptEngine.cpp:6898). */
export const FIRST_EVALUATION_SPREAD = 60;
/** A sequential script may advance this many instructions in one tick (EA's `MAX_SPIN_COUNT` guards the same loop). */
const MAX_SEQUENTIAL_STEPS = 32;

/** FNV-1a 32 over the UTF-16 code units of a name (integer arithmetic only). */
function fnv1a(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    h = Math.imul(h ^ (c & 0xff), 0x01000193);
    h = Math.imul(h ^ (c >>> 8), 0x01000193);
  }
  return h >>> 0;
}
/** The murmur3 32-bit finaliser: integer arithmetic only, so the same on every engine. */
function mix32(x: number): number {
  let h = x | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
/**
 * The first evaluation frame of a delayed script in a plan with `scriptOffsets: "derived"` (2050): from the controller's seed word, the script's name and its place among scripts of the same
 * name, so adding, removing or reordering another script moves nothing here. Same 0..60 spread as EA's draw, and no draw from the stream.
 */
export function derivedOffset(base: number, name: string, occurrence: number): number {
  return mix32(base ^ fnv1a(name) ^ Math.imul(occurrence + 1, 0x9e3779b1)) % (FIRST_EVALUATION_SPREAD + 1);
}

export class RuleEngine {
  readonly counters = new Map<string, CounterRt>();
  readonly flags = new Map<string, boolean>();
  /** How often each flag went from false to true (the debug view counts launched waves with it). */
  private readonly rises = new Map<string, number>();
  scripts: ScriptRt[] = [];
  private readonly byName = new Map<string, ScriptRt>();
  /** `m_callingTeam` and `m_conditionTeam`. */
  callingTeam: TeamInstance | null = null;
  conditionTeam: TeamInstance | null = null;
  /** Flags that a script sets together with a `buildTeam` action: cleared when a team activates or a queued one is given up (EA `clearTeamFlags`). */
  private teamBuildFlags: string[] = [];
  /** Nesting depth of script calls, a guard against a subroutine that calls itself. */
  private depth = 0;

  constructor(private readonly ai: AiPlayer) {}

  /** Builds the runtime of every script and draws the first evaluation offsets, in file order (so the draws are the same in every run). */
  init(): void {
    const defs = this.ai.def.scripts;
    this.scripts = defs.map((def, index) => ({ def, index, active: def.active, frameToEvaluate: 0, conditionTeamName: this.conditionTeamNameOf(def) }));
    const derived = this.ai.def.scriptOffsets === 'derived';
    const seen = new Map<string, number>();
    for (const rt of this.scripts) {
      if (derived) {
        const occurrence = seen.get(rt.def.name) ?? 0;
        seen.set(rt.def.name, occurrence + 1);
        rt.frameToEvaluate = rt.def.delayTicks > 0 ? derivedOffset(this.ai.offsetBase, rt.def.name, occurrence) : 0;
      } else rt.frameToEvaluate = rt.def.delayTicks > 0 ? this.ai.rng.int(0, FIRST_EVALUATION_SPREAD) : 0;
      if (!this.byName.has(rt.def.name)) this.byName.set(rt.def.name, rt);
    }
    const flags = new Set<string>(readTeamBuildFlags(this.ai.def));
    for (const def of defs) {
      const buildsTeam = [...def.then, ...def.otherwise].some((a) => a.kind === 'buildTeam');
      if (!buildsTeam) continue;
      for (const a of [...def.then, ...def.otherwise]) if (a.kind === 'setFlag') {
        const name = a.args.find((x) => typeof x === 'string');
        if (typeof name === 'string') flags.add(name);
      }
    }
    this.teamBuildFlags = [...flags].sort();
  }

  scriptNamed(name: string): ScriptRt | undefined {
    return this.byName.get(name);
  }

  // ---- counters, flags and timers -------------------------------------------------------------------------------------------------------

  private counter(name: string): CounterRt {
    let c = this.counters.get(name);
    if (c === undefined) {
      c = { value: 0, countdown: false };
      this.counters.set(name, c);
    }
    return c;
  }
  getCounter(name: string): number {
    return this.counters.get(name)?.value ?? 0;
  }
  setCounter(name: string, value: number): void {
    const c = this.counter(name);
    const changed = c.value !== value;
    c.value = value;
    if (changed) this.ai.emit({ type: 'aiCounter', player: this.ai.player, name, value });
  }
  addCounter(name: string, delta: number): void {
    this.setCounter(name, this.getCounter(name) + delta);
  }
  getFlag(name: string): boolean {
    return this.flags.get(name) ?? false;
  }
  setFlag(name: string, value: boolean): void {
    const was = this.getFlag(name);
    this.flags.set(name, value);
    if (was !== value) {
      if (value) this.rises.set(name, (this.rises.get(name) ?? 0) + 1);
      this.ai.emit({ type: 'aiFlag', player: this.ai.player, name, value });
    }
  }
  risen(name: string): number {
    return this.rises.get(name) ?? 0;
  }
  /** `SET_TIMER`: the timer expires in `ticks` frames. */
  setTimer(name: string, ticks: number): void {
    const c = this.counter(name);
    c.value = ticks;
    c.countdown = true;
  }
  stopTimer(name: string): void {
    this.counter(name).countdown = false;
  }
  restartTimer(name: string): void {
    const c = this.counter(name);
    if (c.value > 0) c.countdown = true;
  }
  adjustTimer(name: string, delta: number): void {
    this.counter(name).value += delta;
  }
  /** `evaluateTimer`: a timer that was started and has reached zero (it counts down to -1 and stops). */
  timerExpired(name: string): boolean {
    const c = this.counters.get(name);
    return c !== undefined && c.countdown && c.value < 1;
  }
  /** Every frame, before the scripts: running timers count down by one, to -1 (ScriptEngine.cpp:5569). */
  tickTimers(): void {
    for (const c of this.counters.values()) if (c.countdown && c.value >= 0) c.value--;
  }
  clearTeamBuildFlags(): void {
    for (const f of this.teamBuildFlags) if (this.getFlag(f)) this.setFlag(f, false);
  }

  // ---- script activity ---------------------------------------------------------------------------------------------------------------------

  setActive(name: string, on: boolean): void {
    const rt = this.byName.get(name);
    if (rt !== undefined) rt.active = on;
  }

  // ---- teams in scripts --------------------------------------------------------------------------------------------------------------------

  /** `ScriptEngine::getTeamNamed`: `<This Team>` is the calling team, else the team the conditions iterate over; a name is a prototype's first instance. */
  resolveTeam(token: TeamToken | undefined): TeamInstance | 'default' | null {
    if (token === undefined) return this.callingTeam ?? this.conditionTeam;
    if (token === 'this') return this.callingTeam ?? this.conditionTeam;
    if (token === 'default') return 'default';
    const name = token.named;
    if (this.callingTeam !== null && this.ai.teams.nameOf(this.callingTeam) === name) return this.callingTeam;
    if (this.conditionTeam !== null && this.ai.teams.nameOf(this.conditionTeam) === name) return this.conditionTeam;
    return this.ai.teams.firstInstanceNamed(name);
  }

  // ---- evaluation ----------------------------------------------------------------------------------------------------------------------------

  /** `Script::getConditionTeamName` as `checkConditionsForTeamNames` computes it: the one multiply-instanced team a condition names, else a singleton one. */
  private conditionTeamNameOf(def: AiScriptDef): string | null {
    let singleton: string | null = null;
    let multi: string | null = null;
    for (const and of def.when) for (const c of and) for (const a of c.args) {
      if (typeof a !== 'object' || !('team' in a)) continue;
      const t = a.team;
      if (typeof t === 'string') continue;
      const proto = this.ai.def.teams.find((x) => x.name === t.named);
      if (proto === undefined) continue;
      if (proto.maxInstances < 2) singleton = t.named;
      else if (multi === null) multi = t.named;
    }
    return multi ?? singleton;
  }

  evaluateCondition(c: AiCondition): boolean {
    const fn = CONDITIONS.get(c.kind);
    if (fn === undefined) {
      this.ai.unsupported(c.kind);
      return false;
    }
    return fn(this.ai, c.args);
  }

  /** `evaluateConditions`: an OR of ANDs, short-circuited; the calling team is `thisTeam` for the duration (null for a plain script). */
  evaluateConditions(def: AiScriptDef, thisTeam: TeamInstance | null): boolean {
    const savedCalling = this.callingTeam;
    this.callingTeam = thisTeam;
    let result = false;
    for (const and of def.when) {
      if (and.length === 0) continue;
      let ok = true;
      for (const c of and) {
        if (!this.evaluateCondition(c)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        result = true;
        break;
      }
    }
    this.callingTeam = savedCalling;
    return result;
  }

  runActions(actions: readonly AiAction[]): void {
    for (const a of actions) {
      const fn = ACTIONS.get(a.kind);
      if (fn === undefined) {
        this.ai.unsupported(a.kind);
        continue;
      }
      fn(this.ai, a.args);
    }
  }

  /** `friend_executeAction`: run actions with `team` as the calling team. */
  runActionsOn(actions: readonly AiAction[], team: TeamInstance | null): void {
    const saved = this.callingTeam;
    this.callingTeam = team;
    this.runActions(actions);
    this.callingTeam = saved;
  }

  /** `executeScripts` over the player's list: the active scripts that are not subroutines, in file order. */
  runScripts(): void {
    for (const rt of this.scripts) {
      if (rt.def.subroutine) continue;
      this.executeScript(rt);
    }
  }

  /** `ScriptEngine::executeScript`. */
  executeScript(rt: ScriptRt): void {
    const def = rt.def;
    if (!rt.active) return;
    if (!def.difficulties.includes(this.ai.difficulty)) return;
    if (this.ai.tick < rt.frameToEvaluate) return;
    if (def.delayTicks > 0) rt.frameToEvaluate = this.ai.tick + def.delayTicks;
    if (this.depth > 8) return;
    this.depth++;
    const savedCondition = this.conditionTeam;
    const instances = rt.conditionTeamName === null ? [] : this.ai.teams.instancesNamed(rt.conditionTeamName);
    if (instances.length > 0) {
      for (const inst of instances) {
        this.conditionTeam = inst;
        if (this.evaluateConditions(def, null)) {
          this.fire(rt);
          if (def.oneShot) rt.active = false;
        } else if (def.otherwise.length > 0) {
          this.runActions(def.otherwise);
        }
      }
    } else {
      this.conditionTeam = null;
      if (this.evaluateConditions(def, null)) {
        this.fire(rt);
        if (def.oneShot) rt.active = false;
      } else if (def.otherwise.length > 0) {
        this.runActions(def.otherwise);
        if (def.oneShot) rt.active = false; // EA retires a one-shot script after its false actions too (ScriptEngine.cpp:7040)
      }
    }
    this.conditionTeam = savedCondition;
    this.depth--;
  }

  private fire(rt: ScriptRt): void {
    if (rt.def.then.length === 0) return;
    this.ai.emit({ type: 'aiScript', player: this.ai.player, script: rt.def.name });
    this.runActions(rt.def.then);
  }

  /** `CALL_SUBROUTINE` and `runScript`: only a script marked as a subroutine can be called; it runs through `executeScript` (activity, difficulty and delay apply). */
  callSubroutine(name: string): void {
    const rt = this.byName.get(name);
    if (rt === undefined || !rt.def.subroutine) return;
    this.executeScript(rt);
  }

  /** `runScript(name, team)`: a team's on-create script, run with the team as the calling team. */
  runScriptFor(name: string, team: TeamInstance): void {
    const savedCalling = this.callingTeam;
    const savedCondition = this.conditionTeam;
    this.callingTeam = team;
    this.conditionTeam = null;
    this.callSubroutine(name);
    this.callingTeam = savedCalling;
    this.conditionTeam = savedCondition;
  }

  // ---- team hooks and sequential scripts ----------------------------------------------------------------------------------------------

  /** `Team::updateGenericScripts`: each armed hook script's conditions are evaluated for the team every tick; true runs its actions, a one-shot hook is then spent. */
  runGenericHook(team: TeamInstance, slot: number, name: string): void {
    const rt = this.byName.get(name);
    if (rt === undefined) {
      team.hookArmed[slot] = false;
      return;
    }
    if (!this.evaluateConditions(rt.def, team)) return;
    if (rt.def.oneShot) team.hookArmed[slot] = false;
    this.runActionsOn(rt.def.then, team);
  }

  /** `evaluateAndProgressAllSequentialScripts` for the AI's teams: when the whole team is idle the next action of its sequential script runs. */
  progressSequential(): void {
    for (const team of [...this.ai.teams.instances]) {
      let steps = 0;
      while (team.sequential.length > 0 && steps++ < MAX_SEQUENTIAL_STEPS) {
        const run = team.sequential[0];
        if (run === undefined) break;
        if (this.ai.teams.liveMembers(team).length === 0) {
          team.sequential.length = 0;
          break;
        }
        if (!this.ai.teams.isIdle(team)) break;
        if (run.hold) run.hold = false;
        else run.instruction++;
        const rt = this.byName.get(run.script);
        const action = rt?.def.then[run.instruction];
        if (action === undefined) {
          team.sequential.shift();
          if (run.loops !== 0) {
            team.sequential.push({ script: run.script, instruction: -1, loops: run.loops === -1 ? -1 : run.loops - 1, hold: false });
          }
          continue;
        }
        const savedCondition = this.conditionTeam;
        this.conditionTeam = team;
        // no rush (aiplayer/noRush.ts): an order the gate holds makes the script wait on this step until the window is over
        const gate = this.ai.noRush;
        gate.inSequential = true;
        gate.blocked = false;
        this.runActionsOn([action], team);
        gate.inSequential = false;
        if (gate.blocked) run.hold = true;
        gate.blocked = false;
        this.conditionTeam = savedCondition;
      }
    }
  }

  /**
   * 2050 wave switch: a team's wave changed target, so its running script goes back to its approach step and orders it at once, which now reads the new target. The script keeps
   * its own machine: the run's instruction is set to that step, and when the team goes idle the next step follows as usual. Does nothing when the team's script is not before
   * (or at) an approach order, or has none.
   */
  restartApproach(team: TeamInstance): void {
    const run = team.sequential[0];
    if (run === undefined || run.instruction < 0) return;
    const actions = this.byName.get(run.script)?.def.then ?? [];
    const k = actions.findIndex((a) => APPROACH_ACTIONS.has(a.kind));
    const action = actions[k];
    if (action === undefined || run.instruction < k) return;
    run.instruction = k;
    run.hold = false;
    const saved = this.conditionTeam;
    this.conditionTeam = team;
    this.runActionsOn([action], team);
    this.conditionTeam = saved;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.counters.size);
    for (const name of [...this.counters.keys()].sort()) {
      const c = this.counters.get(name) as CounterRt;
      h.str(name);
      h.i32(c.value);
      h.bool(c.countdown);
    }
    h.u32(this.flags.size);
    for (const name of [...this.flags.keys()].sort()) {
      h.str(name);
      h.bool(this.flags.get(name) === true);
    }
    h.u32(this.rises.size);
    for (const name of [...this.rises.keys()].sort()) {
      h.str(name);
      h.u32(this.rises.get(name) as number);
    }
    h.u32(this.scripts.length);
    for (const rt of this.scripts) {
      h.bool(rt.active);
      h.f64(rt.frameToEvaluate);
    }
  }
}

/** The script steps that order a team along the approach paths to its enemy (`restartApproach`). */
const APPROACH_ACTIONS: ReadonlySet<string> = new Set(['teamMoveToApproachPath', 'teamFollowApproachPath', 'teamFollowPath', 'skirmishMoveToApproachPath', 'skirmishFollowApproachPath']);

/** The optional importer-supplied list of flags to clear when a team activates (`SkirmishAiDef.teamBuildFlags`, plan 7.1); absent in stock packs. */
function readTeamBuildFlags(def: unknown): readonly string[] {
  const v = (def as { teamBuildFlags?: unknown }).teamBuildFlags;
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(RuleEngine);
