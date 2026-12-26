// The skirmish AI player of one slot (EA `AISkirmishPlayer` plus the script engine's share for that player), as a controller (decisions M6-D1, M6-D2; docs/components/skirmish-ai.md).
// It reads the world through a read-only view and acts only by issuing ordinary commands; its own state (counters, flags, timers, build list, team queues, enemy)
// is private and hashed in `writeHash`. Randomness comes from `ctx.rng`, never from the logic stream.
//
// One update per tick, in EA's order (script engine, then the player AI):
//   1 script timers count down                         (ScriptEngine::update)
//   2 new objects are recognised (produced units join their team, finished structures wake the planner)
//   3 scripts run, each at its own delay               (executeScripts)
//   4 teams: on-create scripts, sequential scripts     (updateTeamStates, evaluateAndProgressAllSequentialScripts)
//   5 the player AI: base building, ready and queued teams, team selection, upgrades   (AIPlayer::update)
//   6 generic team hooks                               (Team::updateGenericScripts)
//   7 the enemy is re-acquired every five seconds

import type {
  AiEventInput, AiGameData, Command, Controller, ControllerCtx, Difficulty, HashWriter, ObjectId, ObjectView, PlayerIndex, ReadonlyWorldView, Rng, SimEvent, SkirmishAiDef, TemplateDef,
} from '../contracts';
import { isAlive, isUnit } from './objects';
import { BaseBuilder } from './base';
import { BridgeRepair } from './bridges';
import { Economy } from './economy';
import { EnemyTracker } from './enemy';
import { RuleEngine } from './ruleEngine';
import { Teams } from './teams';
import type { TeamRef } from './behaviours';
import { AreaWatch, PowerNotes, TunnelGuard } from './gla';
import { NoRush } from './noRush';
import { Doctrine } from './doctrine';
import { persistClasses, persistTransient } from '../persist/registry';

/** What one tick's scan of the world yields; every module reads these instead of walking the object list again. */
export interface TickView {
  tick: number;
  /** Own objects that are neither destroyed nor dying, ascending id. */
  mine: ObjectView[];
  mineById: Map<ObjectId, ObjectView>;
  /** Own live objects per template id, structures under construction included (EA `countObjectsByThingTemplate` with `ignoreDead` false). */
  count: Map<string, number>;
  /** Other players' live objects, filled on first use by `objectsOfPlayer`. */
  byPlayer: Map<PlayerIndex, ObjectView[]>;
}

export class AiPlayer implements Controller {
  readonly player: PlayerIndex;
  readonly difficulty: Difficulty;
  readonly def: SkirmishAiDef;
  readonly rules: RuleEngine;
  readonly base: BaseBuilder;
  readonly econ: Economy;
  readonly bridges: BridgeRepair;
  readonly teams: Teams;
  readonly enemy: EnemyTracker;
  /** GLA milestone (aiplayer/gla.ts): the notes of fired and completed powers, the areas teams entered, the teams guarding the tunnel network. */
  readonly powerNotes = new PowerNotes();
  /**
   * The units this player holds that an enemy built: ids noted from `ownerChanged` events (reason `capture` or `override`, from an enemy to this player), dropped when the unit changes owner again.
   * Read by the `stolenUnits` condition (the Ghost Cell attack). Saved, but not hashed: it is a log of events whose effect is already in the world's hash, and a plan that never reads it must hash as before.
   */
  readonly stolen = new Set<ObjectId>();
  readonly areaWatch: AreaWatch;
  readonly tunnelGuard: TunnelGuard;
  /** The game setup's no-rush window: the one gate every command this AI gives passes (aiplayer/noRush.ts). */
  readonly noRush: NoRush;
  /** The 2050 doctrine layer (doctrine/index.ts): on only for a plan whose `doctrine` block lists a feature; off it does nothing and is not hashed. */
  readonly doctrine: Doctrine;
  /** See `update`: read only by a plan with `scriptOffsets: "derived"`, at init. Not saved: it is recomputed at init and a load never runs init. */
  offsetBase = 0;

  /** Set at the start of every update. */
  ctx!: ControllerCtx;
  w!: ReadonlyWorldView;
  tv!: TickView;
  private inited = false;
  /** Ids of own objects already recognised (a new id is a unit or structure to hand to the teams or the planner). */
  private readonly seen = new Set<ObjectId>();
  private readonly unsupportedSeen = new Set<string>();
  /** `Player::setCanBuildUnits` / `setCanBuildBase`, switched by the `enable*Construction` actions. */
  canBuildUnits = true;
  canBuildBase = true;
  /** The AI's object lists (the data's, plus what `objectListAdd` actions append). */
  readonly lists = new Map<string, string[]>();

  /** Game setup (`AiPlayerConfig.teamSizePct`): the share of a generic-hook team's listed size it is built at. Undefined: full size, and nothing is hashed. */
  readonly teamSizePct: number | undefined;

  constructor(player: PlayerIndex, difficulty: Difficulty, def: SkirmishAiDef, teamSizePct?: number) {
    this.player = player;
    this.difficulty = difficulty;
    this.teamSizePct = teamSizePct;
    this.def = def;
    for (const l of def.objectLists) this.lists.set(l.name, [...l.templates]);
    this.rules = new RuleEngine(this);
    this.base = new BaseBuilder(this);
    this.econ = new Economy(this);
    this.bridges = new BridgeRepair(this);
    this.teams = new Teams(this);
    this.enemy = new EnemyTracker(this);
    this.areaWatch = new AreaWatch(this);
    this.tunnelGuard = new TunnelGuard(this);
    this.noRush = new NoRush(this);
    this.doctrine = new Doctrine(this);
  }

  get tick(): number {
    return this.ctx.tick;
  }
  get rng(): Rng {
    return this.ctx.rng;
  }
  get gd(): AiGameData {
    return this.w.gameData.ai;
  }
  /** The compiled template with this ruleset id, or undefined. */
  tpl(id: string): TemplateDef | undefined {
    return this.w.content.template(id);
  }

  issue(command: Command, team: TeamRef = 'default'): void {
    if (this.doctrine.has('abilities')) {
      // A unit reserved by the doctrine takes no order from its team.
      const free = this.doctrine.abilities.screen(command);
      if (free === null) {
        if (team !== 'default') this.doctrine.abilities.noteScreenedTeamOrder(team, command);
        return;
      }
      command = free;
    }
    if (!this.noRush.screen(command)) return;
    if (this.doctrine.has('abilities')) this.doctrine.abilities.noteOrder(command); // doctrine: a team's order is its current order (abilities.ts)
    this.ctx.issue(command);
  }
  emit(event: AiEventInput): void {
    this.ctx.emit(event);
  }

  /** A condition or action the engine does not interpret: inert, reported once per kind (plan 7.1). */
  unsupported(kind: string): void {
    if (this.unsupportedSeen.has(kind)) return;
    this.unsupportedSeen.add(kind);
    this.emit({ type: 'aiUnsupported', player: this.player, kind });
  }
  unsupportedKinds(): string[] {
    return [...this.unsupportedSeen];
  }

  update(ctx: ControllerCtx): void {
    this.ctx = ctx;
    this.w = ctx.world;
    this.scan();
    if (!this.inited) {
      this.inited = true;
      // the seed word of a derived plan's script offsets (`scriptOffsets: "derived"`): the stream's state before anything draws, so it is a function of the world seed and the player alone
      const st = ctx.rng.getState();
      this.offsetBase = (Math.imul(st[0], 0x9e3779b1) ^ Math.imul(st[1], 0x85ebca6b) ^ Math.imul(st[2], 0xc2b2ae35) ^ st[3]) | 0;
      // the 2050 factions pick the card ladder here, from the seed and the slot alone: the controller's stream is shared with team picks, enemy rolls and script timers, so a draw made
      // at the first purchase chance moved with every change to the build or hold behaviour before it, and re-dealt the Hardline / Stand Fast ladders (Zero Hour keeps the draw, EA parity)
      if (this.def.faction.startsWith('u2050.') && this.econ.skillsetSelector < 0) {
        const sets = this.def.sideInfo.skillSets;
        let limit = 0;
        for (let i = 1; i < 5 && (sets[i]?.length ?? 0) > 0; i++) limit = i; // the rule of `doUpgrades`
        let word = Math.imul(st[0], 0x27d4eb2f) ^ Math.imul(st[1], 0x165667b1) ^ Math.imul(st[2], 0x9e3779b9) ^ Math.imul(st[3], 0x85ebca77);
        word = Math.imul(word ^ (word >>> 16), 0x85ebca6b);
        word = Math.imul(word ^ (word >>> 13), 0xc2b2ae35);
        word = (word ^ (word >>> 16)) >>> 0;
        this.econ.skillsetSelector = word % (limit + 1);
      }
      this.areaWatch.init();
      this.powerNotes.init(this.def);
      this.rules.init();
      this.base.init();
      for (const o of this.tv.mine) this.seen.add(o.id);
      this.teams.init();
    }
    this.noRush.release();
    for (const e of ctx.events ?? []) if (e.type === 'objectReplaced') this.teams.forget(e.from); // before the dead leave their teams: a replaced member is not a dead one
    this.powerNotes.note(ctx.events ?? []);
    this.noteStolen(ctx.events ?? []);
    this.enemy.noteEvents(ctx.events ?? []); // before the dead leave their teams, as above
    this.areaWatch.update();
    this.rules.tickTimers();
    this.recogniseNewObjects();
    this.rules.runScripts();
    this.teams.updateStates();
    this.rules.progressSequential();
    this.base.doBaseBuilding();
    this.doctrine.update(); // gated: returns at once without a doctrine feature
    this.teams.checkReady();
    this.teams.checkQueued();
    this.teams.doTeamBuilding();
    this.econ.doUpgrades();
    this.bridges.update();
    this.teams.updateHooks();
    this.tunnelGuard.update();
    this.enemy.update();
  }

  private noteStolen(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type !== 'ownerChanged') continue;
      if (e.from === this.player) this.stolen.delete(e.id);
      else if (e.to === this.player && e.from !== 0 && ((e.reason as string) === 'override' || e.reason === 'capture') && this.w.relationship(this.player, e.from) === 'enemies') {
        const o = this.w.get(e.id);
        if (o !== undefined && isUnit(o)) this.stolen.add(e.id);
      }
    }
  }

  private scan(): void {
    const mine: ObjectView[] = [];
    const mineById = new Map<ObjectId, ObjectView>();
    const count = new Map<string, number>();
    for (const o of this.w.objects()) {
      if (o.owner !== this.player || !isAlive(o)) continue;
      mine.push(o);
      mineById.set(o.id, o);
      count.set(o.template.id, (count.get(o.template.id) ?? 0) + 1);
    }
    this.tv = { tick: this.ctx.tick, mine, mineById, count, byPlayer: new Map() };
  }

  private recogniseNewObjects(): void {
    for (const o of this.tv.mine) {
      if (this.seen.has(o.id)) continue;
      this.seen.add(o.id);
      this.teams.onNewObject(o);
    }
    this.base.recogniseStructures();
  }

  writeHash(h: HashWriter): void {
    h.u8(this.inited ? 1 : 0);
    h.u8(this.canBuildUnits ? 1 : 0);
    h.u8(this.canBuildBase ? 1 : 0);
    h.u32(this.seen.size);
    h.u32(this.lists.size);
    for (const name of [...this.lists.keys()].sort()) {
      h.str(name);
      const l = this.lists.get(name) as string[];
      h.u32(l.length);
      for (const t of l) h.str(t);
    }
    this.rules.writeHash(h);
    this.base.writeHash(h);
    this.econ.writeHash(h);
    this.bridges.writeHash(h);
    this.teams.writeHash(h);
    this.enemy.writeHash(h);
    // GLA milestone state: each part writes nothing while it is empty, so a plan that never uses it hashes as before
    this.powerNotes.writeHash(h);
    this.areaWatch.writeHash(h);
    this.tunnelGuard.writeHash(h);
    this.noRush.writeHash(h);
    this.doctrine.writeHash(h); // writes nothing while no doctrine feature is on
    if (this.teamSizePct !== undefined) { h.u8(0x7a); h.u32(this.teamSizePct); } // game setup: written only when set, so every other AI hashes as before
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(AiPlayer);
// `ctx`, `w` and `tv` are this tick's controller context, view and object lists, made again at the start of every `update` (before anything reads them):
// never saved (the lists may name objects removed later in the tick), and a load leaves the fresh controller's
persistTransient(AiPlayer, ['ctx', 'w', 'tv', 'offsetBase']);
