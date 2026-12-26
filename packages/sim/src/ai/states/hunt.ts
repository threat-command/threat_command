// hunt and attackArea (EA `AIHuntState` and `AIAttackAreaState`, AIStates.cpp:7107-7385) and the `hunt` / `attackArea` command handlers.
//
// Hunt is seek and destroy: once a second the unit looks for the nearest enemy it can attack anywhere on the map (EA hunts without a line-of-sight or fog test, "we want to
// find everything"; a human player's units do not hunt structures unless they can shoot, a computer player's do), preferring by the unit's attack priority set when it has one, and attacks it until it is dead. With no victim
// left it is done and goes idle. attackArea is the same restricted to the polygon of a map area, and ends as soon as a look finds nobody in it.
// Both run as the unit's `behaviour` state, so they are interrupted by any new order like every other state.

import type { AiBehaviour, AiBehaviourEnv, Command, HashWriter, ObjectId, SimObject, Vec2, World } from '../../contracts';
import { hasStatus } from '../../core/status';
import { pointInPolygon } from '../../map/areas';
import { distanceSquared } from '../../spatial/distance';
import { chooseVictim, priorityOf, prioritySetName } from '../../aiplayer/priority';
import { polygonNamed } from '../../aiplayer/world';
import type { AiEnv } from '../machine';
import { CONTINUE, SUCCESS } from '../machine';
import { Engagement, NO_EXIT, repickOn } from './attack';
import { recipe, withState } from '../../persist/registry';

/** `ENEMY_SCAN_RATE`: one second. */
export const ENEMY_SCAN_RATE = 30;
const HUGE_RANGE = 9999.9;

const isAliveObj = (o: SimObject): boolean => !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying');

/** A hunter that finds only what a base shield hides walks to within this distance of the nearest such object; its own look then opens a hole round it (open map, below). */
const SCOUT_ARRIVE = 120;

/**
 * The enemies `unit` could attack, nearest first with their distance (bounding circle to bounding circle); nothing is hidden by fog.
 * Open map (2050 base shield, docs/plans/base-shield.md): an enemy that a shield hides from the hunter's side is not a victim, as no order of a person could name it; with `hidden` given it
 * collects those objects instead. Nothing else is read from vision, and a ruleset that is not an open map never reads it at all.
 */
export function findVictims(env: AiBehaviourEnv, polygon: readonly Vec2[] | null, hidden?: SimObject[]): { obj: SimObject; distance: number }[] {
  const weapons = env.weapons();
  if (weapons === undefined) return [];
  const world = env.world;
  const part = world.services.partition;
  const me = env.obj;
  const computer = world.players[me.owner]?.type === 'computer';
  const open = world.gameData.vision.mode === 'open';
  // Only enemies of the hunter's owner are ever victims, so only their objects are looked at (the whole-map range query this replaces measured every object of the map first). The result is
  // the same: what that query returned, sorted by (squared distance from the hunter's centre to the object's bounding circle, id), a total order, so the order the lists are walked in does not show.
  const found: { o: SimObject; d: number }[] = [];
  const maxSq = HUGE_RANGE * HUGE_RANGE;
  for (let p = 0; p < world.players.length; p++) {
    if (world.relationship(me.owner, p) !== 'enemies') continue;
    for (const o of world.objectsOf(p)) {
      if (o === me || !isAliveObj(o)) continue;
      if (o.template.kinds.includes('unattackable') || o.template.kinds.includes('projectile') || o.template.kinds.includes('inert')) continue;
      // EA `PartitionFilterRejectBuildings`: a human player's units hunt buildings only when they can shoot back, a computer player's hunt every enemy building (`m_acquireEnemies`)
      if (!computer && o.template.kinds.includes('structure') && !o.template.kinds.includes('canAttack')) continue;
      if (polygon !== null && !pointInPolygon(o.pos, polygon)) continue;
      // the range query saw only what the partition holds (not a rider in a container) and within its range, and it looked before the filter. That has to stay ahead of `chooseFor`:
      // choosing a weapon binds or ends the hunter's temporary weapon lock, so it may be asked only about the objects the query asked it about (the checks above it change nothing)
      if (!part.tracks(o)) continue;
      const d = distanceSquared(me.pos, null, o.pos, o.geometry, 'boundingCircle2d');
      if (!(d < maxSq)) continue;
      if (weapons.chooseFor({ kind: 'object', id: o.id }) === null) continue;
      if (open && world.vision.sightOf(me.owner, o) === 'obscured') { hidden?.push(o); continue; }
      found.push({ o, d });
    }
  }
  found.sort((a, b) => a.d - b.d || a.o.id - b.o.id);
  return found.map(({ o }) => ({ obj: o, distance: part.distance(me, o, 'boundingCircle2d') }));
}

function asAiEnv(env: AiBehaviourEnv): AiEnv {
  return env as AiEnv;
}

/** The victim a team shares while `teamAttackCommonTarget` is set (EA `Team::getTeamTargetObject`): one cell per order, held by every unit that order went to. */
export interface TeamTarget { victim: ObjectId }

/**
 * A behaviour that repeatedly picks a victim and attacks it. `polygon` restricts the victims; `endsWhenNoVictim` is attackArea's rule. `team` is set when the order came from a
 * team with `attackCommonTarget`: a unit without an attack priority set attacks the shared victim while it lives; with one, the shared victim wins unless the unit's own pick
 * has a higher priority (AIStates.cpp:7175-7215).
 */
function buildSeekBehaviour(name: string, polygon: readonly Vec2[] | null, endsWhenNoVictim: boolean, team: TeamTarget | null = null): AiBehaviour {
  // the shared target is the team's (one object for every member): held in the record, so a load keeps it shared
  const st = {
    team,
    engagement: new Engagement(),
    engaging: false,
    nextScan: 0,
    victim: 0 as ObjectId,
  };
  return withState({
    name,
    onEnter(env) {
      st.engaging = false;
      st.victim = 0;
      st.nextScan = env.tick + env.world.rng.int(0, ENEMY_SCAN_RATE); // a random first look, so a group does not scan on the same frame
      return CONTINUE;
    },
    update(env) {
      if (env.tick >= st.nextScan) {
        st.nextScan = env.tick + ENEMY_SCAN_RATE;
        const hidden: SimObject[] = [];
        let found = chooseVictim(env.world, env.obj, findVictims(env, polygon, hidden));
        if (st.team !== null) found = commonVictim(env, st.team, found, polygon);
        st.victim = found === null ? 0 : found.id;
        // open map: only what a base shield hides is left, so there is nothing to attack yet: go to the nearest such object, where the hunter's own look opens a hole, and look again
        if (found === null && !st.engaging && hidden.length > 0 && scoutTo(env, hidden)) return CONTINUE;
        if (found === null && (endsWhenNoVictim || !st.engaging)) return SUCCESS;
        if (found !== null && !st.engaging) st.engaging = st.engagement.start(asAiEnv(env), { kind: 'object', id: found.id }, { canPursue: true, exit: NO_EXIT, ...(repickOn(asAiEnv(env)) ? { repick: true } : {}) });
      }
      if (st.engaging && st.engagement.update(asAiEnv(env)) === 'done') st.engaging = false;
      return CONTINUE;
    },
    onExit(env) {
      st.engagement.stop(asAiEnv(env));
    },
    writeHash(h: HashWriter) {
      h.bool(st.engaging);
      h.f64(st.nextScan);
      h.u32(st.victim);
      if (st.team !== null) h.u32(st.team.victim); // only for an order with a shared target, so every other hunt hashes as before
      h.str(polygon === null ? '' : `${polygon.length}`);
      st.engagement.writeHash(h);
    },
  }, st);
}

/** Save/load stage 2: made through a recipe, so a load rebuilds it from its arguments (persist/registry.ts `recipe`). */
const seekBehaviourRecipe = recipe('ai.seek', buildSeekBehaviour);
export function seekBehaviour(...args: Parameters<typeof buildSeekBehaviour>): ReturnType<typeof buildSeekBehaviour> {
  return seekBehaviourRecipe(...args);
}

/** Sends the unit toward the nearest of `hidden` unless it is already on its way; false when it cannot move (a jet keeps flying at what it aims at, so it does not scout). */
function scoutTo(env: AiBehaviourEnv, hidden: readonly SimObject[]): boolean {
  const e = asAiEnv(env);
  const loco = e.loco();
  if (loco === undefined || e.cfg.jet) return false;
  const me = e.obj;
  let best: SimObject | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of hidden) {
    const d = (o.pos.x - me.pos.x) * (o.pos.x - me.pos.x) + (o.pos.y - me.pos.y) * (o.pos.y - me.pos.y);
    if (d < bestD || (d === bestD && best !== null && o.id < best.id)) { best = o; bestD = d; }
  }
  if (best === null) return false;
  const state = loco.state();
  if (state === 'unreachable') return false;
  if (state === 'moving' || state === 'waitingForPath') return true;
  loco.setGoal({ pos: { x: best.pos.x, y: best.pos.y }, mode: e.cfg.heli || me.layer === 'air' ? 'direct' : 'path', arriveWithin: SCOUT_ARRIVE });
  return true;
}

/** The shared-target rule of one scan: the team's victim if it lives, in range of a polygon when there is one, and the unit has no priority set (or none that beats it). */
function commonVictim(env: AiBehaviourEnv, team: TeamTarget, own: SimObject | null, polygon: readonly Vec2[] | null): SimObject | null {
  const shared = team.victim === 0 ? undefined : env.world.get(team.victim);
  const hiddenFromUs = shared !== undefined && env.world.gameData.vision.mode === 'open' && env.world.vision.sightOf(env.obj.owner, shared) === 'obscured'; // open map: not a victim a person could name
  const teamVictim = shared !== undefined && isAliveObj(shared) && !hiddenFromUs && (polygon === null || pointInPolygon(shared.pos, polygon)) ? shared : null;
  let victim = own;
  if (teamVictim !== null) {
    if (prioritySetName(env.world, env.obj.id) === null) victim = teamVictim;
    else {
      if (victim === null) victim = teamVictim;
      const teamP = priorityOf(env.world, env.obj, teamVictim.template.id) ?? 0;
      const ownP = priorityOf(env.world, env.obj, victim.template.id) ?? 0;
      if (teamP >= ownP) victim = teamVictim;
    }
  }
  team.victim = victim === null ? 0 : victim.id;
  return victim;
}

export function huntBehaviour(team: TeamTarget | null = null): AiBehaviour {
  return seekBehaviour('hunt', null, false, team);
}

export function attackAreaBehaviour(polygon: readonly Vec2[], team: TeamTarget | null = null): AiBehaviour {
  return seekBehaviour('attackArea', polygon, true, team);
}

const owned = (world: World, ids: readonly ObjectId[]): SimObject[] => ids.map((id) => world.get(id)).filter((o): o is SimObject => o !== undefined && isAliveObj(o));

/** `hunt` (EA `aiHunt`) and `attackArea` (`aiAttackArea`, an area of the map by name). */
export function registerHunt(world: World): void {
  world.registerCommandHandler('hunt', (w: World, c: Command) => {
    if (c.type !== 'hunt') return;
    const team: TeamTarget | null = c.commonTarget === true ? { victim: 0 } : null;
    for (const o of owned(w, c.objects)) o.slots.ai?.run(huntBehaviour(team), 'ai');
  });
  world.registerCommandHandler('attackArea', (w: World, c: Command) => {
    if (c.type !== 'attackArea') return;
    const poly = polygonNamed(w, c.area);
    if (poly === null) {
      w.emit({ type: 'commandRejected', player: c.player, commandType: c.type, objects: [...c.objects], reason: 'invalidTarget' });
      return;
    }
    const team: TeamTarget | null = c.commonTarget === true ? { victim: 0 } : null;
    for (const o of owned(w, c.objects)) o.slots.ai?.run(attackAreaBehaviour(poly, team), 'ai');
  });
}

