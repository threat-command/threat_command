// Teams of the skirmish AI: prototypes (`AiTeamDef`), instances (`Team`), the build queue and ready queue (`TeamInQueue`, `WorkOrder`), team selection by priority with the
// logic-stream-free RNG among equals, recruitment, reinforcement, the 60-second activation rule and the team hooks. Ports `AIPlayer.cpp` (1451-1735 selection, 2413-2535
// building, 2540-2639 recruiting, 2654-2717 queueUnits, 2753-2926 ready and queued teams, 3479-3591 TeamInQueue) and `Team.cpp` (`tryToRecruit` 2336, `updateState` 1807,
// `updateGenericScripts` 2530). Docs: docs/components/ai-teams.md.

import type { AiTeamDef, HashWriter, ObjectId, ObjectView, Vec2 } from '../../contracts';
import { isDozerTemplate, isDying, isSold, isStructure, isUnit, isUnitTemplate, isV4Ruleset } from '../objects';
import type { AiPlayer } from '../player';
import type { QueuedTeam, ScriptRt, SequentialRun, TeamInstance, WorkOrder } from '../state';
import { persistClasses } from '../../persist/registry';
import { scrapPriceOf } from '../../production/scrapPrice';

const READY_TIMEOUT = 60 * 30;
/** A member that has not moved for this long while its orders say it should is treated as done by the idle tests (EA's pathfinder frees such units; ours may not). */
export const STUCK_TICKS = 5 * 30;
const MAX_TIMER = 3 * 30;

/** The mutable per-prototype state: EA changes `m_productionPriority` at run time (success and failure), and caches the production-condition script. */
interface ProtoRt {
  priority: number;
  counter: number;
  prodScript: ScriptRt | null;
  prodFrame: number;
  prodAlwaysFalse: boolean;
}

const waiting = (o: WorkOrder): boolean => o.factory === 0 && o.numCompleted < o.numRequired;

export class Teams {
  instances: TeamInstance[] = [];
  buildQueue: QueuedTeam[] = [];
  readyQueue: QueuedTeam[] = [];
  protos: ProtoRt[];
  /** `m_readyToBuildTeam`, `m_teamTimer` (2: no team before the second frame), `m_teamDelay`. */
  readyToBuildTeam = false;
  teamTimer = 2;
  teamDelay = 0;
  /** The last wave number a launch flag set (debug view). */
  private readonly memberOf = new Map<ObjectId, TeamInstance>();
  /** Where each team member last was and since when it has been there. */
  private readonly motion = new Map<ObjectId, { x: number; y: number; since: number }>();

  constructor(private readonly ai: AiPlayer) {
    this.protos = ai.def.teams.map((t) => ({ priority: t.priority, counter: 0, prodScript: null, prodFrame: 0, prodAlwaysFalse: false }));
  }

  init(): void {}

  // ---- lookup -------------------------------------------------------------------------------------------------------------------------

  def(inst: TeamInstance): AiTeamDef {
    return this.ai.def.teams[inst.proto] as AiTeamDef;
  }
  nameOf(inst: TeamInstance): string {
    return this.def(inst).name;
  }
  protoIndex(name: string): number {
    return this.ai.def.teams.findIndex((t) => t.name === name);
  }
  instancesOf(proto: number): TeamInstance[] {
    return this.instances.filter((i) => i.proto === proto);
  }
  instancesNamed(name: string): TeamInstance[] {
    const idx = this.protoIndex(name);
    return idx < 0 ? [] : this.instancesOf(idx);
  }
  /** `getTeamNamed` for a prototype name: the newest instance (EA's list is newest first). */
  firstInstanceNamed(name: string): TeamInstance | null {
    return this.instancesNamed(name)[0] ?? null;
  }
  teamOf(id: ObjectId): TeamInstance | null {
    return this.memberOf.get(id) ?? null;
  }

  // ---- membership ---------------------------------------------------------------------------------------------------------------------

  createInstance(proto: number, active: boolean): TeamInstance {
    const pr = this.protos[proto] as ProtoRt;
    pr.counter++;
    const def = this.ai.def.teams[proto] as AiTeamDef;
    const inst: TeamInstance = {
      proto, id: pr.counter, members: [], active, created: false, hookArmed: def.genericHooks.map(() => true), recruitable: null, sequential: [], ordersTick: -1,
      curUnits: 0, destroyThreshold: 0, wasIdle: false, seeEnemy: false,
    };
    this.instances.unshift(inst); // EA prepends: the newest instance is first
    return inst;
  }

  /** `Object::setTeam`. */
  join(inst: TeamInstance, id: ObjectId): void {
    this.leave(id);
    inst.members.push(id);
    this.memberOf.set(id, inst);
  }
  private leave(id: ObjectId): void {
    const old = this.memberOf.get(id);
    if (old === undefined) return;
    const i = old.members.indexOf(id);
    if (i >= 0) old.members.splice(i, 1);
    this.memberOf.delete(id);
  }
  /**
   * An object of this player was replaced by another (`objectReplaced`: a Hive that unpacked into a Drill Yard, docs/components/pack-unpack.md): its team membership ENDS, deliberately. The new
   * object starts on the default team (where every structure lives), the team is not told a member died (its on-unit-destroyed script does not run), and a team left with no member is dropped
   * by the next `updateStates`. The wave rule that sends the Hive's infantry on to the new yard is FI-6b-AI.
   */
  forget(id: ObjectId): void {
    this.leave(id);
    this.motion.delete(id);
  }
  /** Members go back to the player's default team. */
  releaseAll(inst: TeamInstance): void {
    for (const id of [...inst.members]) this.leave(id);
  }
  private removeInstance(inst: TeamInstance, event: boolean): void {
    this.releaseAll(inst);
    const i = this.instances.indexOf(inst);
    if (i >= 0) this.instances.splice(i, 1);
    // `aiPreTeamDestroy`: queue entries of a team that no longer exists go with it
    this.buildQueue = this.buildQueue.filter((q) => q.team !== inst);
    this.readyQueue = this.readyQueue.filter((q) => q.team !== inst);
    if (event) this.ai.emit({ type: 'aiTeamDisbanded', player: this.ai.player, team: this.nameOf(inst), instance: inst.id });
  }
  /** `TEAM_MERGE_INTO_TEAM` / disband: move every member of `src` into `dst` (or the default team) and delete `src`. */
  merge(src: TeamInstance, dst: TeamInstance | 'default'): void {
    for (const id of [...src.members]) {
      if (dst === 'default') this.leave(id);
      else this.join(dst, id);
    }
    this.removeInstance(src, true);
  }

  liveMembers(inst: TeamInstance): ObjectView[] {
    const out: ObjectView[] = [];
    for (const id of inst.members) {
      const o = this.ai.tv.mineById.get(id);
      if (o !== undefined) out.push(o);
    }
    return out;
  }
  /**
   * Own objects that belong to no team instance: the player's default team. In EA every object is on a team and a structure is on the default one (`Object::setTeam`), and
   * `AIGroup::add` takes any member with an AI update and any structure (AIGroup.cpp:170-195), so a script that names the default team reaches the Command Center, the
   * Strategy Center, the Airfield and the other buildings whose buttons it presses (85 stock scripts: the AI's upgrades and its special powers).
   */
  defaultMembers(): ObjectView[] {
    return this.ai.tv.mine.filter((o) => (isUnit(o) || (isStructure(o) && !isSold(o))) && !this.memberOf.has(o.id));
  }
  membersOf(team: TeamInstance | 'default'): ObjectView[] {
    return team === 'default' ? this.defaultMembers() : this.liveMembers(team);
  }
  hasAnyUnits(team: TeamInstance | 'default'): boolean {
    return this.membersOf(team).some((o) => !o.template.kinds.includes('structure') && isUnitTemplate(o.template));
  }
  hasAnyObjects(team: TeamInstance | 'default'): boolean {
    return this.membersOf(team).some((o) => !o.template.kinds.includes('projectile') && !o.template.kinds.includes('inert') && !o.template.kinds.includes('mine'));
  }
  /** `Team::isIdle` (members without an AI count as idle). A team ordered this tick is not idle yet: its members only react when the commands are applied. */
  isIdle(team: TeamInstance | 'default'): boolean {
    if (team !== 'default' && team.ordersTick === this.ai.tick) return false;
    for (const o of this.membersOf(team)) {
      const slot = o.slots.ai;
      if (slot !== undefined && !slot.isIdle() && !this.isStuck(o)) return false;
    }
    return true;
  }
  /** A member that has stood still for `STUCK_TICKS`. */
  isStuck(o: ObjectView): boolean {
    const m = this.motion.get(o.id);
    return m !== undefined && this.ai.tick - m.since >= STUCK_TICKS;
  }
  /** A loaded 2050 deployable carrier's time parked before its launch is not time stalled on the new route. */
  private awaitingCarrierPath(o: ObjectView): boolean {
    return o.slots.locomotion?.state() === 'waitingForPath' && (o.slots.contain?.passengers().length ?? 0) > 0 &&
      o.template.components.some((c) => c.type === 'unpack') && isV4Ruleset(this.ai.w.content) && this.ai.def.faction.startsWith('u2050.');
  }
  private trackMotion(): void {
    const seen = new Set<ObjectId>();
    for (const inst of this.instances) {
      for (const id of inst.members) {
        const o = this.ai.tv.mineById.get(id);
        if (o === undefined) continue;
        seen.add(id);
        const m = this.motion.get(id);
        if (m === undefined || this.awaitingCarrierPath(o) || Math.abs(o.pos.x - m.x) > 1 || Math.abs(o.pos.y - m.y) > 1) {
          this.motion.set(id, { x: o.pos.x, y: o.pos.y, since: this.ai.tick });
        }
      }
    }
    for (const id of [...this.motion.keys()]) if (!seen.has(id)) this.motion.delete(id);
  }
  /** Called by the behaviours when they give the team orders. */
  ordered(team: TeamInstance | 'default'): void {
    if (team !== 'default') team.ordersTick = this.ai.tick;
  }

  // ---- unit lines (the roster filter) --------------------------------------------------------------------------------------------------------

  /** The unit lines of a team template the AI may build: templates that exist and are in the roster (a team left with none is never chosen). */
  lines(proto: number): AiTeamDef['units'] {
    const def = this.ai.def.teams[proto] as AiTeamDef;
    const roster = def.units.filter((u) => this.ai.tpl(u.template) !== undefined && this.ai.w.queries.inRoster('object', u.template));
    const lines = this.ai.doctrine.has('composition') ? this.ai.doctrine.composeLines(proto, def, roster) : roster; // doctrine: gated, off for every plan without the feature
    const pct = this.ai.teamSizePct;
    // game setup (AiPlayerConfig.teamSizePct): teams with a generic hook (the attack waves) are built smaller; every other team and every AI without the setting is untouched
    if (pct === undefined || def.genericHooks.length === 0) return lines;
    return lines.map((u) => {
      const max = shrunkLine(u.max, pct);
      return { template: u.template, min: Math.min(shrunkLine(u.min, pct), max), max };
    });
  }

  // ---- the per-tick passes -------------------------------------------------------------------------------------------------------------------

  /**
   * Members that died leave their teams (each death runs the team's `teamOnUnitDestroyedScript`); an active team with nobody left is dropped; a new team's on-create script runs;
   * then `Team::updateState`'s three checks: enemy sighted / all clear, destroyed (the live count has fallen to the template's share), idle (two passes in a row).
   */
  updateStates(): void {
    this.trackMotion();
    const alive = this.ai.tv.mineById;
    for (const inst of this.instances) {
      for (const id of [...inst.members]) {
        if (alive.has(id)) continue;
        this.leave(id);
        const dead = this.def(inst).onUnitDestroyed;
        if (inst.active && this.has(dead)) this.ai.rules.runScriptFor(dead as string, inst);
      }
    }
    for (const inst of [...this.instances]) {
      if (!inst.active) continue;
      const def = this.def(inst);
      if (inst.created) {
        inst.created = false;
        const onCreate = def.onCreate;
        if (onCreate !== null && onCreate !== '') this.ai.rules.runScriptFor(onCreate, inst);
        if (this.has(def.onDestroyed)) {
          inst.curUnits = inst.members.length;
          const threshold = inst.curUnits - inst.curUnits * (def.destroyedThreshold ?? 0);
          inst.destroyThreshold = Math.max(0, Math.min(threshold, inst.curUnits - 1));
        }
      }
      if (this.has(def.enemySighted) || this.has(def.allClear)) this.checkEnemySighted(inst, def);
      if (this.has(def.onDestroyed)) {
        const prev = inst.curUnits;
        inst.curUnits = inst.members.length;
        if (inst.curUnits !== prev && inst.curUnits <= inst.destroyThreshold) {
          inst.destroyThreshold = -1; // do not trigger again
          this.ai.rules.runScriptFor(def.onDestroyed as string, inst);
        }
      }
      if (this.has(def.onIdle)) {
        const live = this.liveMembers(inst).filter((o) => o.slots.ai !== undefined);
        const idle = live.every((o) => (o.slots.ai as { isIdle(): boolean }).isIdle() || this.isStuck(o));
        if (live.length > 0 && idle && inst.wasIdle) this.ai.rules.runScriptFor(def.onIdle as string, inst);
        inst.wasIdle = idle;
      }
      if (inst.members.length === 0 && this.instances.includes(inst)) this.removeInstance(inst, true);
    }
  }

  private has(name: string | null | undefined): boolean {
    return name !== null && name !== undefined && name !== '';
  }

  /** `Team::updateState`'s enemy checks: does any live member see an enemy inside its vision range; the change from the last pass fires the sighted or all-clear script. */
  private checkEnemySighted(inst: TeamInstance, def: AiTeamDef): void {
    const prev = inst.seeEnemy;
    let sees = false;
    let any = false;
    const w = this.ai.w;
    for (const o of this.liveMembers(inst)) {
      any = true;
      const range = o.template.visionRange ?? 0;
      const found = w.queries.closest(o.pos, range, 'center2d', (e) => w.relationship(o.owner, e.owner) === 'enemies' && !e.template.kinds.includes('projectile') && !e.template.kinds.includes('inert'));
      if (found !== null) {
        sees = true;
        break;
      }
    }
    inst.seeEnemy = sees;
    if (any && prev !== sees) {
      const script = sees ? def.enemySighted : def.allClear;
      if (this.has(script)) this.ai.rules.runScriptFor(script as string, inst);
    }
  }

  /**
   * A reinforcement joins an active team whose one-shot attack hook is spent and which has no sequence running: the hook is armed again, so the next wave sends the new unit (open map only).
   * In EA the hook stays spent and the unit stands at home for good: the first members die on their attack, the team lives on with the replacements, and no later wave ever moves them. Zero Hour keeps EA's rule.
   */
  private rearmHooks(inst: TeamInstance): void {
    if (this.ai.w.content.gameData.vision.mode !== 'open' || !inst.active || inst.sequential.length > 0) return;
    inst.hookArmed.fill(true);
  }

  /**
   * 2050 plans (`skirmishRearmWave`, the plan's late global script): an active team that has been sent once and has nothing left to do is armed again, so the next wave sends it. "Nothing left to do" is
   * no sequence running and every live member idle, guarding the place its last order ended at, or moving out of the way: a member still marching, hunting or shooting keeps the team out.
   * Without it a team whose hunt ended or whose members stand where an attack-move left them keeps its slot (`maxInstances`) for the rest of the game: nothing new is built for it, the bank
   * grows and the side far ahead cannot finish (docs/plans/2050-ai-roster-d2.md, "Closing a won game").
   */
  rearmSettled(inst: TeamInstance): boolean {
    if (!inst.active || inst.sequential.length > 0 || inst.ordersTick === this.ai.tick || inst.hookArmed.every((b) => b)) return false;
    const live = this.liveMembers(inst).filter((o) => o.slots.ai !== undefined);
    if (live.length === 0) return false;
    for (const o of live) {
      const state = (o.slots.ai as { stateName(): string }).stateName();
      if (state !== 'idle' && state !== 'guard' && state !== 'moveOutOfTheWay' && state !== 'behaviour.guardArea') return false;
    }
    inst.hookArmed.fill(true);
    return true;
  }

  /**
   * `Team::updateGenericScripts`. EA runs the hooks of every instance, a team still being built included; a hook meant for a working team (send it on the attack) would then fire
   * at a half-built one and be spent. Only active teams run their hooks here (a recorded deviation, docs/components/ai-teams.md).
   */
  updateHooks(): void {
    for (const inst of [...this.instances]) {
      if (!inst.active) continue;
      const hooks = this.def(inst).genericHooks;
      for (let slot = 0; slot < hooks.length; slot++) {
        const name = hooks[slot];
        if (name === undefined || name === '' || !inst.hookArmed[slot]) continue;
        this.ai.rules.runGenericHook(inst, slot, name);
      }
    }
  }

  // ---- production conditions ----------------------------------------------------------------------------------------------------------------

  /** `TeamPrototype::evaluateProductionCondition`: the conditions of the named script, at that script's own delay. */
  private evaluateProductionCondition(proto: number): boolean {
    const pr = this.protos[proto] as ProtoRt;
    const def = this.ai.def.teams[proto] as AiTeamDef;
    const rules = this.ai.rules;
    if (pr.prodAlwaysFalse) return false;
    if (pr.prodScript !== null) {
      if (this.ai.tick < pr.prodFrame) return false;
      if (pr.prodScript.def.delayTicks > 0) pr.prodFrame = this.ai.tick + pr.prodScript.def.delayTicks;
      return rules.evaluateConditions(pr.prodScript.def, null);
    }
    if (def.productionCondition === null || def.productionCondition === '') {
      pr.prodAlwaysFalse = true;
      return false;
    }
    const rt = rules.scriptNamed(def.productionCondition);
    if (rt === undefined || !rt.def.difficulties.includes(this.ai.difficulty)) {
      pr.prodAlwaysFalse = true;
      return false;
    }
    pr.prodScript = rt;
    pr.prodFrame = rt.frameToEvaluate;
    return rules.evaluateConditions(rt.def, null);
  }

  private productionScript(proto: number): ScriptRt | undefined {
    const name = (this.ai.def.teams[proto] as AiTeamDef).productionCondition;
    return name === null || name === '' ? undefined : this.ai.rules.scriptNamed(name);
  }

  // ---- selection ----------------------------------------------------------------------------------------------------------------------------

  /** `isPossibleToBuildTeam`: a factory for every unit line, an idle one among them (when required), and money for a tenth of the average team. */
  private isPossibleToBuild(proto: number, requireIdle: boolean): { ok: boolean; needMoney: boolean } {
    const ai = this.ai;
    let anyIdle = false;
    let cost = 0;
    let scrapNeed = 0;
    for (const u of this.lines(proto)) {
      const thing = ai.tpl(u.template);
      if (thing === undefined) continue;
      const scrapPrice = scrapPriceOf(thing); // 2050 Fray: a scrap-priced unit (the Heap) is paid from the scrap bank and takes no money, so the team asks the bank for scrap
      const thingCost = scrapPrice === undefined ? ai.w.queries.calcCostToBuild(ai.player, thing) : 0;
      if (ai.econ.findFactory(u.template, true) === null) return { ok: false, needMoney: false };
      if (ai.econ.findFactory(u.template, false) !== null) anyIdle = true;
      cost = Math.trunc(cost + thingCost * ((u.max + u.min) / 2));
      if (scrapPrice !== undefined) scrapNeed += scrapPrice * Math.max(1, u.min); // the whole price of the least the team asks: a tenth of it would pick a team that then waits for scrap and holds the factory
    }
    cost = Math.trunc(cost * ai.gd.teamResourcesToStart);
    if ((ai.w.players[ai.player]?.money ?? 0) < cost) return { ok: false, needMoney: true };
    if (scrapNeed > 0 && (ai.w.players[ai.player]?.scrap ?? 0) < scrapNeed) return { ok: false, needMoney: true };
    if (anyIdle) return { ok: true, needMoney: false };
    if (!requireIdle) return { ok: true, needMoney: false };
    return { ok: false, needMoney: false };
  }

  /** `isAGoodIdeaToBuildTeam`: the production condition holds, under the instance limit, not already queued, buildable now. */
  private isAGoodIdea(proto: number): boolean {
    if (!this.evaluateProductionCondition(proto)) return false;
    const tdef = this.ai.def.teams[proto] as AiTeamDef;
    if (this.instancesOf(proto).length >= (tdef.singleton === true ? Math.min(1, tdef.maxInstances) : tdef.maxInstances)) return false;
    if (this.buildQueue.some((q) => q.team !== null && q.team.proto === proto)) return false;
    return this.isPossibleToBuild(proto, true).ok;
  }

  /** `selectTeamToBuild`: the highest-priority candidates, one drawn at random among equals; an auto-reinforced team of higher priority goes first. */
  selectTeamToBuild(): boolean {
    const ai = this.ai;
    const INVALID = -99999;
    let hi = INVALID;
    const candidates: number[] = [];
    for (let i = 0; i < ai.def.teams.length; i++) {
      if (this.isAGoodIdea(i)) {
        candidates.push(i);
        const pri = (this.protos[i] as ProtoRt).priority;
        if (pri > hi) hi = pri;
      }
    }
    if (this.selectTeamToReinforce(hi)) return true;
    if (hi === INVALID) return false;
    const top = candidates.filter((i) => (this.protos[i] as ProtoRt).priority === hi);
    const which = ai.rng.int(0, top.length - 1);
    const chosen = top[which];
    if (chosen === undefined) return false;
    this.buildSpecificTeam(chosen, false);
    this.readyToBuildTeam = false;
    let timer = ai.gd.teamTicks;
    const money = ai.w.players[ai.player]?.money ?? 0;
    if (money < ai.gd.poor) timer = Math.trunc(timer / ai.gd.teamsPoorRate);
    else if (money > ai.gd.wealthy) timer = Math.trunc(timer / ai.gd.teamsWealthyRate);
    this.teamTimer = timer;
    return true;
  }

  /** `selectTeamToReinforce`: an auto-reinforced team of higher priority than `minPriority` that lost a unit gets one queued (recruited if one is near, else trained). */
  private selectTeamToReinforce(minPriority: number): boolean {
    const ai = this.ai;
    let curTeam: TeamInstance | null = null;
    let curPriority = minPriority;
    let curThing: string | null = null;
    for (let idx = 0; idx < ai.def.teams.length; idx++) {
      const def = ai.def.teams[idx] as AiTeamDef;
      if (this.buildQueue.some((q) => q.team !== null && q.team.proto === idx)) continue;
      const pr = this.protos[idx] as ProtoRt;
      if (!def.autoReinforce || pr.priority <= curPriority) continue;
      for (const inst of this.instancesOf(idx)) {
        const members = this.liveMembers(inst);
        if (!members.some((o) => !o.template.kinds.includes('structure'))) continue;
        for (const u of this.lines(idx)) {
          if (u.max < 1) continue;
          const count = members.filter((o) => o.template.id === u.template).length;
          if (count < u.max && ai.econ.findFactory(u.template, false) !== null) {
            curTeam = inst;
            curPriority = pr.priority;
            curThing = u.template;
          }
        }
      }
    }
    if (curTeam === null || curThing === null) return false;
    const order: WorkOrder = { template: curThing, factory: 0, numCompleted: 0, numRequired: 1, required: true, gatherer: false, issuedTick: 0 };
    const q: QueuedTeam = { team: curTeam, orders: [order], frameStarted: ai.tick, priorityBuild: false, reinforcement: true, reinforcementId: 0, sentToStart: false };
    this.buildQueue.unshift(q);
    const members = this.liveMembers(curTeam);
    const origin: Vec2 = members[0] === undefined ? ai.base.center : { x: members[0].pos.x, y: members[0].pos.y };
    const unit = this.tryToRecruit(this.protos[curTeam.proto]?.priority ?? 0, curThing, origin, ai.gd.maxRecruitRadius);
    if (unit !== null) {
      order.numCompleted = 1;
      this.join(curTeam, unit.id);
      this.rearmHooks(curTeam);
      q.reinforcementId = unit.id;
      ai.issue({ type: 'stop', player: ai.player, objects: [unit.id] });
    } else {
      ai.econ.startTraining(order, false);
    }
    this.teamDelay = 0;
    return true;
  }

  // ---- building and recruiting -----------------------------------------------------------------------------------------------------------------

  /** `buildSpecificAITeam`: queue a team (the `BUILD_TEAM` action queues it first, the AI's own choice last). The units still wanted beyond the minimum come after the required ones. */
  buildSpecificTeam(proto: number, priorityBuild: boolean): TeamInstance | null {
    const ai = this.ai;
    if (!ai.canBuildUnits) return null;
    const lines = this.lines(proto);
    if (lines.length === 0) return null;
    const possible = this.isPossibleToBuild(proto, false);
    if (!possible.ok && !possible.needMoney) return null; // the tech tree does not allow it
    const orders: WorkOrder[] = [];
    // EA prepends each order, so the optional lines come out last and every group in reverse
    for (const u of lines) {
      const count = u.max - u.min;
      if (count > 0) orders.unshift({ template: u.template, factory: 0, numCompleted: 0, numRequired: count, required: false, gatherer: false, issuedTick: 0 });
    }
    for (const u of lines) {
      orders.unshift({ template: u.template, factory: 0, numCompleted: 0, numRequired: u.min, required: true, gatherer: false, issuedTick: 0 });
    }
    if (orders.length === 0) return null;
    const inst = this.createInstance(proto, false);
    const q: QueuedTeam = { team: inst, orders, frameStarted: ai.tick, priorityBuild, reinforcement: false, reinforcementId: 0, sentToStart: false };
    if (priorityBuild) this.buildQueue.unshift(q);
    else this.buildQueue.push(q);
    ai.emit({ type: 'aiTeamQueued', player: ai.player, team: this.nameOf(inst), instance: inst.id });
    this.teamDelay = 0;
    if ((ai.def.teams[proto] as AiTeamDef).executeActionsOnCreate) {
      const script = this.productionScript(proto);
      if (script !== undefined && script.def.then.length > 0) ai.rules.runActionsOn(script.def.then, inst);
    }
    return inst;
  }

  /** `Team::tryToRecruit`: the nearest unit of the template from the default team or from an active, recruitable team of lower priority. */
  tryToRecruit(myPriority: number, template: string, home: Vec2, maxDist: number): ObjectView | null {
    let recruit: ObjectView | null = null;
    let distSqr = maxDist * maxDist;
    for (const o of this.ai.tv.mine) {
      if (o.template.id !== template) continue;
      const team = this.memberOf.get(o.id) ?? null;
      const isDefault = team === null;
      let teamPriority = 0;
      let recruitable = true;
      if (team !== null) {
        if (!team.active) continue; // a team still being built keeps its members
        teamPriority = (this.protos[team.proto] as ProtoRt).priority;
        recruitable = team.recruitable ?? this.def(team).recruitable;
      }
      if (teamPriority >= myPriority) continue;
      if (!recruitable) continue;
      if (isDying(o)) continue;
      const dx = home.x - o.pos.x;
      const dy = home.y - o.pos.y;
      const d = dx * dx + dy * dy;
      if (isDefault && recruit === null) {
        recruit = o;
        distSqr = d; // EA lets the first default-team unit through whatever its distance
      }
      if (d > distSqr) continue;
      distSqr = d;
      recruit = o;
    }
    return recruit;
  }

  /** `recruitSpecificAITeam`: take the units from teams and the default team; a team with at least one recruit goes straight to the ready queue. */
  recruitSpecificTeam(proto: number, radius: number): void {
    const ai = this.ai;
    const r = radius < 1 ? 99999 : radius;
    const inst = this.createInstance(proto, false);
    let recruited = 0;
    const priority = (this.protos[proto] as ProtoRt).priority;
    for (const u of this.lines(proto)) {
      for (let n = u.max; n > 0; n--) {
        const unit = this.tryToRecruit(priority, u.template, ai.base.center, r);
        if (unit === null) break;
        this.join(inst, unit.id);
        recruited++;
        ai.issue({ type: 'move', player: ai.player, objects: [unit.id], to: { x: ai.base.center.x, y: ai.base.center.y } });
      }
    }
    if (recruited > 0) {
      this.readyQueue.unshift({ team: inst, orders: [], frameStarted: ai.tick, priorityBuild: false, reinforcement: false, reinforcementId: 0, sentToStart: false });
      ai.emit({ type: 'aiTeamQueued', player: ai.player, team: this.nameOf(inst), instance: inst.id });
    } else {
      this.removeInstance(inst, false);
    }
  }

  /** `queueUnits`: supply trucks first; then every work order of every queued team is filled by recruiting a nearby unit or training one. */
  queueUnits(): void {
    const ai = this.ai;
    ai.econ.queueSupplyTruck();
    for (const q of [...this.buildQueue]) {
      for (const order of q.orders) {
        while (waiting(order) && q.team !== null) {
          const unit = this.tryToRecruit((this.protos[q.team.proto] as ProtoRt).priority, order.template, ai.base.center, ai.gd.maxRecruitRadius);
          if (unit === null) break;
          order.numCompleted++;
          this.join(q.team, unit.id);
          if (q.reinforcement) this.rearmHooks(q.team);
          ai.issue({ type: 'move', player: ai.player, objects: [unit.id], to: { x: ai.base.center.x, y: ai.base.center.y } });
        }
        if (waiting(order)) ai.econ.startTraining(order, q.priorityBuild);
        else ai.econ.validateOrder(order);
      }
    }
  }

  /** A new unit of ours: it completes the work order that was waiting for it (`onUnitProduced`), joining that order's team. */
  onNewObject(o: ObjectView): void {
    const ai = this.ai;
    if (!isUnit(o)) return;
    this.teamDelay = 0;
    let completed = false;
    let gatherer = false;
    for (const q of this.buildQueue) {
      if (completed) break;
      for (const order of q.orders) {
        const fromFactory = order.factory !== 0 && order.factory === o.producer;
        if (order.numCompleted >= order.numRequired || order.template !== o.template.id) continue;
        if (!fromFactory) continue;
        order.numCompleted++;
        order.factory = 0;
        order.issuedTick = 0;
        gatherer = order.gatherer;
        if (q.team !== null) {
          this.join(q.team, o.id);
          if (q.reinforcement) {
            q.reinforcementId = o.id;
            this.rearmHooks(q.team);
          }
        }
        completed = true;
        break;
      }
    }
    // a new dozer wakes the planner (AIPlayer.cpp:1124: `if (!supplyTruck && unit->isKindOf(KINDOF_DOZER))`); a worker that was queued as a gatherer is not a dozer for this purpose, it is
    // sent to a supply centre that wants gatherers (AIPlayer.cpp:1089-1113: "force wanting" and dock)
    if (gatherer && o.slots.supplyTruck !== undefined) ai.econ.sendWorkerToGather(o);
    else if (isDozerTemplate(o.template)) {
      ai.base.buildDelay = 0;
      ai.base.structureTimer = 1;
    }
  }

  // ---- the queues -----------------------------------------------------------------------------------------------------------------------------

  private isAllBuilt(q: QueuedTeam): boolean {
    return q.orders.every((o) => o.numRequired <= o.numCompleted);
  }
  private isMinimumBuilt(q: QueuedTeam): boolean {
    for (const o of q.orders) {
      let count = o.numCompleted;
      if (o.factory !== 0) count++; // one is on its way
      if (o.numRequired > count && o.required) return false;
    }
    return true;
  }
  private areBuildsComplete(q: QueuedTeam): boolean {
    return q.orders.every((o) => o.factory === 0);
  }
  private isBuildTimeExpired(q: QueuedTeam): boolean {
    if (q.team === null) return false;
    const limit = this.def(q.team).initialIdleTicks;
    if (limit < 1) return false; // unlimited time
    return this.ai.tick > q.frameStarted + limit;
  }

  /** `checkQueuedTeams`: expired queued teams are disbanded (their minimum unbuilt) or sent on; complete ones move to the ready queue. */
  checkQueued(): void {
    const ai = this.ai;
    for (const q of [...this.buildQueue]) {
      if (!this.isBuildTimeExpired(q)) continue;
      if (this.isMinimumBuilt(q)) {
        if (!this.areBuildsComplete(q)) continue;
        this.moveToReady(q);
      } else {
        this.buildQueue = this.buildQueue.filter((x) => x !== q);
        if (q.team !== null && !q.reinforcement) this.merge(q.team, 'default');
        ai.rules.clearTeamBuildFlags();
      }
    }
    for (const q of [...this.buildQueue]) {
      if (this.isAllBuilt(q)) {
        this.moveToReady(q);
        continue;
      }
      const team = q.team;
      if (team === null) continue;
      const anyIdle = this.liveMembers(team).some((o) => o.slots.ai?.isIdle() === true);
      if (anyIdle && this.def(team).executeActionsOnCreate) {
        const script = this.productionScript(team.proto);
        if (script !== undefined) ai.rules.runActionsOn(script.def.then, team);
      }
    }
  }

  private moveToReady(q: QueuedTeam): void {
    this.buildQueue = this.buildQueue.filter((x) => x !== q);
    this.readyQueue.unshift(q);
  }

  /** `checkReadyTeams`: a team whose members have gathered (all idle), or that waited a minute, is activated. */
  checkReady(): void {
    const ai = this.ai;
    for (const q of [...this.readyQueue]) {
      const timeExpired = q.frameStarted + READY_TIMEOUT < ai.tick;
      let allIdle = true;
      let anyIdle = false;
      if (q.reinforcement) {
        const o = ai.tv.mineById.get(q.reinforcementId);
        const slot = o?.slots.ai;
        if (slot !== undefined) {
          allIdle = slot.isIdle();
          anyIdle = allIdle;
        }
      } else if (q.team !== null) {
        allIdle = this.isIdle(q.team);
        anyIdle = this.liveMembers(q.team).some((o) => o.slots.ai?.isIdle() === true);
        if (anyIdle && this.def(q.team).executeActionsOnCreate) {
          const script = this.productionScript(q.team.proto);
          if (script !== undefined && script.def.then.length > 0) allIdle = true; // a start action: the team may be guarding, so it need not be idle
        }
      }
      if (timeExpired) allIdle = true;
      if (!allIdle) continue;
      this.readyQueue = this.readyQueue.filter((x) => x !== q);
      if (q.reinforcement || q.team === null) continue;
      q.team.active = true;
      q.team.created = true;
      ai.rules.clearTeamBuildFlags();
      ai.emit({ type: 'aiTeamActivated', player: ai.player, team: this.nameOf(q.team), instance: q.team.id });
    }
  }

  /** `AISkirmishPlayer::doTeamBuilding`. */
  doTeamBuilding(): void {
    const ai = this.ai;
    if (!ai.canBuildUnits) return;
    if (!this.readyToBuildTeam) {
      this.teamTimer--;
      if (this.teamTimer <= 0) {
        this.readyToBuildTeam = true;
        this.teamDelay = 0;
      }
      if (this.teamTimer > MAX_TIMER) this.teamTimer = MAX_TIMER;
    }
    this.teamDelay--;
    if (this.teamDelay < 1) {
      this.queueUnits();
      if (this.readyToBuildTeam && this.selectTeamToBuild()) this.queueUnits();
      this.teamDelay = 2 * 30;
    }
  }

  // ---- priorities, sequential scripts -----------------------------------------------------------------------------------------------------------

  increasePriority(proto: number): void {
    const pr = this.protos[proto];
    const def = this.ai.def.teams[proto];
    if (pr !== undefined && def !== undefined) pr.priority += def.successIncrease;
  }
  decreasePriority(proto: number): void {
    const pr = this.protos[proto];
    const def = this.ai.def.teams[proto];
    if (pr !== undefined && def !== undefined) pr.priority -= def.failureDecrease;
  }
  priorityOf(proto: number): number {
    return this.protos[proto]?.priority ?? 0;
  }
  startSequential(team: TeamInstance, script: string, loops: number): void {
    const run: SequentialRun = { script, instruction: -1, loops, hold: false };
    team.sequential.push(run);
  }

  writeHash(h: HashWriter): void {
    h.bool(this.readyToBuildTeam);
    h.i32(this.teamTimer);
    h.i32(this.teamDelay);
    h.u32(this.motion.size);
    for (const id of [...this.motion.keys()].sort((a, b) => a - b)) {
      const m = this.motion.get(id) as { x: number; y: number; since: number };
      h.u32(id);
      h.f64(m.x);
      h.f64(m.y);
      h.f64(m.since);
    }
    h.u32(this.protos.length);
    for (const p of this.protos) {
      h.i32(p.priority);
      h.u32(p.counter);
      h.i32(p.prodScript === null ? -1 : p.prodScript.index);
      h.f64(p.prodFrame);
      h.bool(p.prodAlwaysFalse);
    }
    h.u32(this.instances.length);
    for (const i of this.instances) {
      h.u32(i.proto);
      h.u32(i.id);
      h.bool(i.active);
      h.bool(i.created);
      h.i32(i.recruitable === null ? -1 : i.recruitable ? 1 : 0);
      h.f64(i.ordersTick);
      h.u32(i.members.length);
      for (const m of i.members) h.u32(m);
      h.u32(i.hookArmed.length);
      for (const b of i.hookArmed) h.bool(b);
      const td = this.def(i);
      // written only for a team whose template uses the team events, so every other team hashes as before
      if (this.has(td.onDestroyed)) { h.i32(i.curUnits); h.f64(i.destroyThreshold); }
      if (this.has(td.onIdle)) h.bool(i.wasIdle);
      if (this.has(td.enemySighted) || this.has(td.allClear)) h.bool(i.seeEnemy);
      if (i.attitude !== undefined) h.i32(i.attitude);
      if (i.waveTarget !== undefined) h.i32(i.waveTarget);
      if (i.lane !== undefined) { h.u32(i.lane.target); h.str(i.lane.role); h.str(i.lane.label); h.f64(i.lane.tick); }
      if (i.wave !== undefined) {
        h.f64(i.wave.launch);
        h.bool(i.wave.switched);
        h.u32(i.wave.roster.length);
        for (const [id, cost] of i.wave.roster) { h.u32(id); h.f64(cost); }
        h.u32(i.wave.lost.length);
        for (const [p, cost, deaths] of i.wave.lost) { h.u32(p); h.f64(cost); h.u32(deaths); }
      }
      h.u32(i.sequential.length);
      for (const s of i.sequential) {
        h.str(s.script);
        h.i32(s.instruction);
        h.i32(s.loops);
        h.bool(s.hold);
      }
    }
    for (const queue of [this.buildQueue, this.readyQueue]) {
      h.u32(queue.length);
      for (const q of queue) {
        h.i32(q.team === null ? -1 : this.instances.indexOf(q.team));
        h.f64(q.frameStarted);
        h.bool(q.priorityBuild);
        h.bool(q.reinforcement);
        h.u32(q.reinforcementId);
        h.u32(q.orders.length);
        for (const o of q.orders) {
          h.str(o.template);
          h.u32(o.factory);
          h.i32(o.numCompleted);
          h.i32(o.numRequired);
          h.bool(o.required);
          h.bool(o.gatherer);
          h.f64(o.issuedTick);
        }
      }
    }
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Teams);

/** One unit line at `pct` percent of its size: rounded to nearest, a line of at least one unit never drops below one, and zero stays zero. */
export function shrunkLine(n: number, pct: number): number {
  return n < 1 ? n : Math.max(1, Math.trunc((n * pct + 50) / 100));
}
