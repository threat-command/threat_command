// guardArea: the M4 guard over the polygon of a map area instead of a circle (EA `AIGuardMachine` with `m_areaToGuard`, AIGuard.cpp:210-311, 510-760) and the `guardArea` command
// handler. idle -> inner -> outer -> return -> idle:
//   idle    every GuardEnemyScanRate look for the nearest enemy that stands inside the polygon (range = the polygon's radius, round its centre);
//   inner   engage it; leave when it is outside the guard range of the centre or gone;
//   outer   keep engaging while it is within the larger range of the centre (at least the polygon's radius); give up GuardChaseUnitsDuration after it was last inside the inner range;
//   return  walk back to the centre of the polygon, looking again every GuardEnemyReturnScanRate.
// Units of a computer player use the AI guard-range modifiers of the game data, a human's units the human ones.

import type { AiBehaviour, Command, HashWriter, SimObject, Vec2, World } from '../../contracts';
import { hasStatus } from '../../core/status';
import { pointInPolygon } from '../../map/areas';
import { polygonCenter, polygonNamed } from '../../aiplayer/world';
import { dist2dSq } from '../../math/vec';
import type { AiEnv } from '../machine';
import { CONTINUE, FAILURE, holdPosition } from '../machine';
import { Engagement } from './attack';
import type { ExitConditions } from './attack';
import { issueMove } from './moveTo';
import { recipe, withState } from '../../persist/registry';

type Phase = 'idle' | 'inner' | 'outer' | 'return';
const PHASES: readonly Phase[] = ['idle', 'inner', 'outer', 'return'];

const aliveObj = (o: SimObject): boolean => !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying');

function buildGuardAreaBehaviour(polygon: readonly Vec2[]): AiBehaviour {
  const { center } = polygonCenter(polygon);
  const areaRadius = (e: AiEnv): number => polygonCenter(polygon, e.world.gameData.symmetricFootprints).radius;
  const st = {
    engagement: new Engagement(),
    phase: 'idle' as Phase,
    nemesis: 0,
    nextScan: 0,
    exit: { center: null, radiusSq: 0, giveUpTick: null } as ExitConditions,
  };

  const modifiers = (env: AiEnv): { inner: number; outer: number } => {
    const gd = env.world.gameData;
    const computer = env.world.players[env.obj.owner]?.type === 'computer';
    return computer ? { inner: gd.guardInnerModifierAi, outer: gd.guardOuterModifierAi } : { inner: gd.guardInnerModifierHuman, outer: gd.guardOuterModifierHuman };
  };
  const innerRange = (env: AiEnv): number => env.vision() * modifiers(env).inner;
  const outerRange = (env: AiEnv): number => Math.max(env.vision() * modifiers(env).outer, areaRadius(env));

  const toIdle = (env: AiEnv): void => {
    st.phase = 'idle';
    holdPosition(env);
    st.nextScan = env.tick + env.world.rng.int(0, env.world.gameData.guardEnemyScanTicks);
  };

  /** `lookForInnerTarget` with the polygon filter: the nearest attackable enemy inside the area. */
  const look = (env: AiEnv): boolean => {
    const weapons = env.weapons();
    if (weapons === undefined) return false;
    const found = env.world.services.partition.closest({ x: center.x, y: center.y, z: 0 }, Math.max(areaRadius(env), innerRange(env)), 'center2d', (o) =>
      o !== env.obj && aliveObj(o) && env.world.relationship(env.obj.owner, o.owner) === 'enemies' && pointInPolygon(o.pos, polygon)
      && !o.template.kinds.includes('unattackable') && weapons.chooseFor({ kind: 'object', id: o.id }) !== null);
    if (found === null) return false;
    st.nemesis = found.id;
    return true;
  };

  const startInner = (env: AiEnv): void => {
    st.phase = 'inner';
    const r = innerRange(env);
    st.exit = { center: { x: center.x, y: center.y }, radiusSq: r * r, giveUpTick: null };
    if (st.nemesis === 0 || !st.engagement.start(env, { kind: 'object', id: st.nemesis }, { canPursue: true, exit: st.exit })) startOuter(env);
  };
  const startOuter = (env: AiEnv): void => {
    st.phase = 'outer';
    const r = outerRange(env);
    st.exit = { center: { x: center.x, y: center.y }, radiusSq: r * r, giveUpTick: env.tick + env.world.gameData.guardChaseTicks };
    const alive = st.nemesis !== 0 && (() => { const o = env.world.get(st.nemesis); return o !== undefined && aliveObj(o); })();
    if (!alive || !st.engagement.start(env, { kind: 'object', id: st.nemesis }, { canPursue: true, exit: st.exit })) startReturn(env);
  };
  const startReturn = (env: AiEnv): void => {
    st.phase = 'return';
    st.nemesis = 0;
    st.engagement.stop(env);
    st.nextScan = env.tick + env.world.rng.int(0, env.world.gameData.guardEnemyReturnScanTicks);
    issueMove(env, center);
  };

  return withState({
    name: 'guardArea',
    onEnter(env) {
      const e = env as AiEnv;
      st.nemesis = 0;
      // EA's machine passes through its return state before it first idles, so a unit ordered to guard from afar walks to the post (AIGuard.cpp:181-193)
      startReturn(e);
      return CONTINUE;
    },
    update(env) {
      const e = env as AiEnv;
      switch (st.phase) {
        case 'idle':
          if (e.tick < st.nextScan) return st.nextScan - e.tick;
          st.nextScan = e.tick + e.world.gameData.guardEnemyScanTicks;
          if (look(e)) {
            startInner(e);
            return CONTINUE;
          }
          return Math.max(1, st.nextScan - e.tick);
        case 'inner':
          if (st.engagement.update(e) === 'continue') return CONTINUE;
          startOuter(e);
          return CONTINUE;
        case 'outer': {
          const t = st.engagement.target;
          if (t !== null && t.kind === 'object') {
            const o = e.world.get(t.id);
            const r = innerRange(e);
            if (o !== undefined && dist2dSq(o.pos.x, o.pos.y, center.x, center.y) <= r * r) st.exit.giveUpTick = e.tick + e.world.gameData.guardChaseTicks;
          }
          if (st.engagement.update(e) === 'continue') return CONTINUE;
          startReturn(e);
          return CONTINUE;
        }
        case 'return': {
          if (e.tick >= st.nextScan) {
            st.nextScan = e.tick + e.world.gameData.guardEnemyReturnScanTicks;
            if (look(e)) {
              startInner(e);
              return CONTINUE;
            }
          }
          const loco = e.loco();
          if (loco === undefined) return FAILURE;
          const s = loco.state();
          if (s === 'arrived' || s === 'unreachable') {
            toIdle(e);
            return CONTINUE;
          }
          if (s === 'idle') issueMove(e, center);
          return CONTINUE;
        }
      }
    },
    onExit(env) {
      st.engagement.stop(env as AiEnv);
      holdPosition(env as AiEnv);
    },
    writeHash(h: HashWriter) {
      h.u8(PHASES.indexOf(st.phase));
      h.u32(st.nemesis);
      h.f64(st.nextScan);
      h.f64(st.exit.radiusSq);
      h.f64(st.exit.giveUpTick ?? -1);
      h.f64(center.x);
      h.f64(center.y);
      st.engagement.writeHash(h);
    },
  }, st);
}

/** Save/load stage 2: made through a recipe, so a load rebuilds it from its arguments (persist/registry.ts `recipe`). */
const guardAreaBehaviourRecipe = recipe('ai.guardArea', buildGuardAreaBehaviour);
export function guardAreaBehaviour(...args: Parameters<typeof buildGuardAreaBehaviour>): ReturnType<typeof buildGuardAreaBehaviour> {
  return guardAreaBehaviourRecipe(...args);
}

/** `guardArea` (EA `aiGuardArea`): the area is a map polygon by name; an unknown name is rejected. */
export function registerGuardArea(world: World): void {
  world.registerCommandHandler('guardArea', (w: World, c: Command) => {
    if (c.type !== 'guardArea') return;
    const poly = polygonNamed(w, c.area);
    if (poly === null) {
      w.emit({ type: 'commandRejected', player: c.player, commandType: c.type, objects: [...c.objects], reason: 'invalidTarget' });
      return;
    }
    for (const id of c.objects) {
      const o = w.get(id);
      if (o !== undefined && aliveObj(o)) o.slots.ai?.run(guardAreaBehaviour(poly), 'ai');
    }
  });
}
