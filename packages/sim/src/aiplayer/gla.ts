// The GLA additions of the skirmish AI (GLA milestone WP-C, docs/components/skirmish-ai.md "GLA"): the script kinds the three generals' lists use that the Milestone 6b vocabulary lacked,
// and the controller state they need. All of it acts through commands and reads only the read-only view (decisions M6-D1, M6-D2); the one new fact is `ControllerCtx.events`.
//
//   aiBuildTypeNearestTeam      `AIPlayer::buildSpecificBuildingNearestTeam`: a priority build of a template next to the team (base/index.ts `buildNearestTeam`)
//   setRandomTimer              (registered since Milestone 6) from `ctx.rng`, the controller's own stream
//   setRandomMsecTimer          the same draw, the importer having converted the range to ticks
//   teamGuardInTunnelNetwork    `AIUpdateInterface::aiGuardTunnelNetwork`: the team enters the nearest own tunnel and guards the network from inside (`TunnelGuard`)
//   teamIncreasePriority        (registered since Milestone 6)
//   playerTriggeredSpecialPower / playerCompletedSpecialPower   `ScriptEngine::isSpecialPowerTriggered` / `isSpecialPowerComplete`: a per-player queue, the first match consumed
//   teamEnteredAreaEntirely     `Team::didAllEnter`: some member entered the area within the last two ticks and no considered member is outside (`AreaWatch`)
//   teamSomeHaveObjectStatus    `evaluateTeamHasObjectStatus( all = false )`

import type { AiArg, AreaToken, BitWords, HashWriter, ObjectId, ObjectView, SimEvent, Vec2 } from '../contracts';
import { firstArea, firstPlayer, firstTeam, nthNumber, nthString } from './args';
import { hasStatus } from '../core/status';
import { pointInPolygon } from '../map/areas';
import type { ActionFn } from './actions';
import type { ConditionFn } from './conditions';
import { isAlive } from './objects';
import type { AiPlayer } from './player';
import type { TeamInstance } from './state';
import { areaPolygon, resolvePlayerToken } from './world';
import { persistClasses } from '../persist/registry';

// ---- special-power notes ------------------------------------------------------------------------------------------------------------------------

interface PowerNote { power: string; source: ObjectId }
/** A note nobody reads must not grow without end; EA's queue does, but a stock script reads every note it asks for. */
const MAX_NOTES = 256;

/** `m_triggeredSpecialPowers` and `m_finishedSpecialPowers`: per player, the powers that fired and completed, until a condition consumes them. */
export class PowerNotes {
  private readonly triggered = new Map<number, PowerNote[]>();
  private readonly completed = new Map<number, PowerNote[]>();
  /** Whether the plan asks about powers at all: a plan that does not keeps no notes (they would never be read, and would change its hash). */
  private wanted = false;

  init(def: { readonly scripts: readonly { readonly when: readonly (readonly { readonly kind: string }[])[] }[] }): void {
    this.wanted = def.scripts.some((s) => s.when.some((and) => and.some((c) => c.kind === 'playerTriggeredSpecialPower' || c.kind === 'playerCompletedSpecialPower')));
  }

  note(events: readonly SimEvent[]): void {
    if (!this.wanted) return;
    for (const e of events) {
      if (e.type === 'specialPowerFired') this.push(this.triggered, e.player, { power: e.power, source: e.source });
      else if (e.type === 'specialPowerCompleted') this.push(this.completed, e.player, { power: e.power, source: e.creator });
    }
  }

  private push(into: Map<number, PowerNote[]>, player: number, note: PowerNote): void {
    let list = into.get(player);
    if (list === undefined) {
      list = [];
      into.set(player, list);
    }
    if (list.length >= MAX_NOTES) list.shift();
    list.push(note);
  }

  /** EA `isSpecialPowerTriggered( player, power, removeFromList = TRUE, source )`. */
  takeTriggered(player: number, power: string, source?: ObjectId): boolean {
    return this.take(this.triggered, player, power, source);
  }
  takeCompleted(player: number, power: string, source?: ObjectId): boolean {
    return this.take(this.completed, player, power, source);
  }
  private take(from: Map<number, PowerNote[]>, player: number, power: string, source?: ObjectId): boolean {
    const list = from.get(player);
    if (list === undefined) return false;
    const i = list.findIndex((n) => n.power === power && (source === undefined || n.source === source));
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  }

  size(): number {
    let n = 0;
    for (const l of this.triggered.values()) n += l.length;
    for (const l of this.completed.values()) n += l.length;
    return n;
  }

  /** Written only while a note is waiting, so an AI that never meets one hashes as before. */
  writeHash(h: HashWriter): void {
    if (this.size() === 0) return;
    for (const [tag, map] of [[1, this.triggered], [2, this.completed]] as const) {
      h.u8(tag);
      for (const player of [...map.keys()].sort((a, b) => a - b)) {
        const list = map.get(player) as PowerNote[];
        h.u32(player);
        h.u32(list.length);
        for (const n of list) {
          h.str(n.power);
          h.u32(n.source);
        }
      }
    }
  }
}

// ---- areas entered ------------------------------------------------------------------------------------------------------------------------------

/** EA `LocomotorSurfaceType`: the surfaces a unit can use, as the `whichToConsider` bits of the area conditions. */
const SURFACE_GROUND = 1;
const SURFACE_WATER = 2;
const SURFACE_AIR = 8;

/** The surfaces an object is judged by (`locoSetMatches`): aircraft fly, boats swim, amphibious hovers do both, everything else walks. */
function surfacesOf(o: ObjectView): number {
  const k = o.template.kinds;
  if (k.includes('aircraft')) return SURFACE_AIR;
  if (k.includes('boat')) return SURFACE_WATER;
  if (k.includes('hover') || k.includes('amphibious')) return SURFACE_GROUND | SURFACE_WATER;
  return SURFACE_GROUND;
}

interface Presence { inside: boolean; enteredTick: number }

/**
 * `Object::didEnter` for the areas the AI's scripts watch. EA flags an object that crossed into a trigger area in the frame it did so; `didEnterOrExit` stays true for that frame and the next
 * (Object.cpp:2491-2504: "enter/exits detected in ObjectUpdate on frame N won't be noticed by the ScriptEngine till frame N+1"). The watch records, every tick, which of our objects are inside
 * each watched area and when each last came in.
 */
export class AreaWatch {
  private readonly watched = new Map<string, AreaToken>();
  private readonly presence = new Map<string, Map<ObjectId, Presence>>();

  constructor(private readonly ai: AiPlayer) {}

  /** The areas named by `teamEnteredAreaEntirely` conditions of the plan, found once. */
  init(): void {
    for (const script of this.ai.def.scripts) {
      for (const and of script.when) {
        for (const c of and) {
          if (c.kind !== 'teamEnteredAreaEntirely') continue;
          const area = firstArea(c.args);
          if (area !== undefined) this.watched.set(JSON.stringify(area), area);
        }
      }
    }
  }

  update(): void {
    if (this.watched.size === 0) return;
    const ai = this.ai;
    for (const [key, token] of this.watched) {
      const poly = areaPolygon(ai, token);
      if (poly === null) continue;
      let seen = this.presence.get(key);
      if (seen === undefined) {
        seen = new Map();
        this.presence.set(key, seen);
      }
      const live = new Set<ObjectId>();
      for (const o of ai.tv.mine) {
        if (o.template.kinds.includes('inert') || o.template.kinds.includes('structure')) continue;
        live.add(o.id);
        const inside = pointInPolygon(o.pos, poly);
        const was = seen.get(o.id);
        if (was === undefined) seen.set(o.id, { inside, enteredTick: -1 }); // the first look is not an entry
        else {
          if (inside && !was.inside) was.enteredTick = ai.tick;
          was.inside = inside;
        }
      }
      for (const id of [...seen.keys()]) if (!live.has(id)) seen.delete(id);
    }
  }

  /** `Team::didAllEnter( trigger, whichToConsider )`. */
  didAllEnter(members: readonly ObjectView[], token: AreaToken, surfaces: number): boolean {
    const seen = this.presence.get(JSON.stringify(token));
    if (seen === undefined) return false;
    let entered = false;
    let outside = false;
    for (const o of members) {
      if (!isAlive(o) || o.template.kinds.includes('inert')) continue;
      if ((surfacesOf(o) & surfaces) === 0) continue;
      const p = seen.get(o.id);
      if (p === undefined) { outside = true; continue; }
      if (p.enteredTick >= 0 && this.ai.tick - p.enteredTick <= 1) entered = true;
      else if (!p.inside) outside = true;
    }
    return entered && !outside;
  }

  writeHash(h: HashWriter): void {
    if (this.presence.size === 0) return;
    for (const key of [...this.presence.keys()].sort()) {
      const seen = this.presence.get(key) as Map<ObjectId, Presence>;
      h.str(key);
      h.u32(seen.size);
      for (const id of [...seen.keys()].sort((a, b) => a - b)) {
        const p = seen.get(id) as Presence;
        h.u32(id);
        h.bool(p.inside);
        h.i32(p.enteredTick);
      }
    }
  }
}

// ---- guarding the tunnel network ---------------------------------------------------------------------------------------------------------------

/** What a team that guards the network remembers (`AITNGuardMachine`'s nemesis and scan clock), per member in EA, per team here. */
export interface TunnelGuardState {
  nemesis: ObjectId;
  nextScan: number;
}

const bits = (o: ObjectView): BitWords => o.status as unknown as BitWords;
const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/**
 * `AITNGuardMachine` (AITNGuard.cpp), as the controller can drive it with commands: a member that is not inside the network walks into the nearest tunnel (`AITNGuardReturnState`); every
 * `GuardEnemyScanRate` ticks the team looks for an enemy within the guard range of any tunnel (`TunnelNetworkScan`: the closest enemy that can be attacked, in the member's vision range times
 * the AI inner modifier); with one, the members inside leave through the tunnel and attack it (`AITNGuardInnerState`); when it is gone they go back in. Deviation: EA also reacts to damage
 * the tunnels took (`TunnelTracker::getCurNemesis`); here the proximity scan alone raises the alarm.
 */
export class TunnelGuard {
  constructor(private readonly ai: AiPlayer) {}

  start(team: TeamInstance): void {
    if (team.tunnelGuard !== undefined) return;
    team.tunnelGuard = { nemesis: 0, nextScan: this.ai.tick + this.ai.rng.int(0, Math.max(0, this.ai.w.gameData.guardEnemyScanTicks)) }; // "so that everyone doesn't scan on the same frame"
  }

  private tunnels(): ObjectView[] {
    const ids = this.ai.w.players[this.ai.player]?.tunnels?.tunnelIds() ?? [];
    const out: ObjectView[] = [];
    for (const id of ids) {
      const t = this.ai.tv.mineById.get(id);
      if (t !== undefined) out.push(t);
    }
    return out;
  }

  /** Called every tick for every team that guards the network. */
  update(): void {
    const ai = this.ai;
    for (const team of ai.teams.instances) {
      const g = team.tunnelGuard;
      if (g === undefined) continue;
      const members = ai.teams.liveMembers(team).filter((o) => o.slots.ai !== undefined);
      if (members.length === 0) { delete team.tunnelGuard; continue; }
      const tunnels = this.tunnels();
      if (tunnels.length === 0) continue; // "findBestTunnel" found none: nothing to enter or guard
      const tunnelIds = new Set(tunnels.map((t) => t.id));
      const nemesis = g.nemesis === 0 ? undefined : ai.w.get(g.nemesis);
      if (nemesis !== undefined && (!isAlive(nemesis) || ai.w.relationship(ai.player, nemesis.owner) !== 'enemies')) g.nemesis = 0;
      if (ai.tick < g.nextScan) continue;
      g.nextScan = ai.tick + ai.w.gameData.guardEnemyScanTicks;
      if (g.nemesis === 0) g.nemesis = this.scan(members, tunnels);
      const target = g.nemesis === 0 ? undefined : ai.w.get(g.nemesis);
      if (target !== undefined) {
        // the alarm: members inside come out, members outside attack
        const inside = members.filter((m) => m.containedBy !== null && tunnelIds.has(m.containedBy));
        for (const m of inside) ai.issue({ type: 'exit', player: ai.player, objects: [m.containedBy as ObjectId], passenger: m.id });
        const outside = members.filter((m) => !inside.includes(m));
        if (outside.length > 0) ai.issue({ type: 'attackObject', player: ai.player, objects: outside.map((m) => m.id), target: target.id });
        continue;
      }
      // quiet: members outside and idle go in at the nearest tunnel
      for (const m of members) {
        if (m.containedBy !== null || m.slots.ai?.isIdle() !== true) continue;
        const best = tunnels.reduce((a, b) => (dist2(a.pos, m.pos) <= dist2(b.pos, m.pos) ? a : b));
        ai.issue({ type: 'enter', player: ai.player, objects: [m.id], target: best.id });
      }
    }
  }

  /** `TunnelNetworkScan`: the closest enemy that can be attacked within the guard range of one of the tunnels. */
  private scan(members: readonly ObjectView[], tunnels: readonly ObjectView[]): ObjectId {
    const ai = this.ai;
    const lead = members[0] as ObjectView;
    const range = (lead.template.visionRange ?? 0) * ai.w.gameData.guardInnerModifierAi;
    let best: ObjectView | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const t of tunnels) {
      const found = ai.w.queries.closest(t.pos, range, 'center2d', (o) =>
        isAlive(o) && ai.w.relationship(ai.player, o.owner) === 'enemies' && !o.template.kinds.includes('projectile') && !o.template.kinds.includes('inert')
        && !(hasStatus(bits(o), 'stealthed') && !hasStatus(bits(o), 'detected')) && members.some((m) => attackable(m, o)));
      if (found === null) continue;
      const d = dist2(found.pos, t.pos);
      if (d < bestD) { bestD = d; best = found; }
    }
    return best === null ? 0 : best.id;
  }

  writeHash(h: HashWriter): void {
    for (const team of this.ai.teams.instances) {
      const g = team.tunnelGuard;
      if (g === undefined) continue;
      h.u32(team.id);
      h.u32(g.nemesis);
      h.i32(g.nextScan);
    }
  }
}

/** Whether `me` has a weapon that can hit `o` at all (the view carries the weapons slot). */
function attackable(me: ObjectView, o: ObjectView): boolean {
  const w = me.slots.weapons;
  if (w === undefined) return false;
  if (me.containedBy !== null) return true; // inside the network it fires after coming out: it only needs a weapon
  return w.chooseFor({ kind: 'object', id: o.id }) !== null;
}

// ---- registration ---------------------------------------------------------------------------------------------------------------------------

export function registerGlaActions(reg: (kinds: readonly string[], fn: ActionFn) => void, teamAt: (ai: AiPlayer, args: readonly AiArg[], n: number) => TeamInstance | 'default' | null): void {
  /** `AI_PLAYER_BUILD_TYPE_NEAREST_TEAM`: (player, object type, team). */
  reg(['aiBuildTypeNearestTeam'], (ai, args) => {
    const template = nthString(args, 0);
    const team = teamAt(ai, args, 0);
    const who = resolvePlayerToken(ai, firstPlayer(args));
    if (template === undefined || team === null || who !== ai.player) return; // a player AI builds for itself only
    ai.base.buildNearestTeam(template, ai.teams.membersOf(team));
  });
  /** `SET_RANDOM_MSEC_TIMER`: the importer hands the range over in ticks; the draw is the controller's. */
  reg(['setRandomMsecTimer'], (ai, args) => {
    const name = nthString(args, 0);
    const lo = nthNumber(args, 0);
    const hi = nthNumber(args, 1);
    if (name !== undefined && lo !== undefined && hi !== undefined) ai.rules.setTimer(name, ai.rng.int(Math.min(lo, hi), Math.max(lo, hi)));
  });
  /** `TEAM_GUARD_IN_TUNNEL_NETWORK`. */
  reg(['teamGuardInTunnelNetwork'], (ai, args) => {
    const team = teamAt(ai, args, 0);
    if (team !== null && team !== 'default') ai.tunnelGuard.start(team);
  });
}

export function registerGlaConditions(reg: (kinds: readonly string[], fn: ConditionFn) => void): void {
  reg(['playerTriggeredSpecialPower'], (ai, args) => {
    const power = nthString(args, 0);
    const player = resolvePlayerToken(ai, firstPlayer(args));
    return power !== undefined && player !== null && ai.powerNotes.takeTriggered(player, power);
  });
  reg(['playerCompletedSpecialPower'], (ai, args) => {
    const power = nthString(args, 0);
    const player = resolvePlayerToken(ai, firstPlayer(args));
    return power !== undefined && player !== null && ai.powerNotes.takeCompleted(player, power);
  });
  reg(['teamEnteredAreaEntirely'], (ai, args) => {
    const team = ai.rules.resolveTeam(firstTeam(args));
    const area = firstArea(args);
    if (team === null || area === undefined) return false;
    return ai.areaWatch.didAllEnter(ai.teams.membersOf(team), area, nthNumber(args, 0) ?? SURFACE_GROUND);
  });
  reg(['teamSomeHaveObjectStatus'], (ai, args) => {
    const team = ai.rules.resolveTeam(firstTeam(args));
    const status = nthString(args, 0);
    if (team === null || status === undefined) return false;
    return ai.teams.membersOf(team).some((o) => isAlive(o) && hasStatus(bits(o), status));
  });
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(PowerNotes, AreaWatch, TunnelGuard);
