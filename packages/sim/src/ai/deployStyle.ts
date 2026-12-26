// Owner: WP-C (Milestone 6b). `ai.deployStyle` (EA `DeployStyleAIUpdate`, DeployStyleAIUpdate.cpp:60-420): the ordinary AI plus a deploy state machine for units that cannot move
// and fire at once (the Nuke Cannon, the Sentry Drone's cousins). READY_TO_MOVE -> DEPLOY (unpack) -> READY_TO_ATTACK -> UNDEPLOY (pack, after centring the turrets when
// `TurretsMustCenterBeforePacking`) -> READY_TO_MOVE. A unit deploys when its target is in range or when it guards and is idle; it packs when it must move. While deploying or packing
// the AI is held busy (EA `setTemporaryState(AI_BUSY)`): the pending order is kept and given again when the state ends. Reversing a half-done deploy takes the time already spent.
// Spec: docs/components/deploy-style.md. Deviations: the turrets' enable switch (`TurretsFunctionOnlyWhenDeployed`) is presentation here (the held AI cannot fire anyway); the
// "idle guard" test is a guard order with no engagement and no movement; the pack/unpack animation frames are skin.

import type { AiDeployStyleConfig } from '@threat-command/packs/sim';
import type { AiGoal, Component, ComponentFactory, HashWriter, SimObject, Sleep, Target, UpdateContext, World } from '../contracts';
import { hasStatus, setCondition, setStatus } from '../core/status';
import { weaponsOf, turretsOf } from '../combat/slots';
import { BUSY } from '../specialAbility/busy';
import { buildAi } from './basic';
import { persistClasses } from '../persist/registry';

const postDistSq = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

export type DeployStyleRuntimeConfig = Omit<AiDeployStyleConfig, 'packTimeMs' | 'unpackTimeMs'> & { packTimeTicks: number; unpackTimeTicks: number };

// EA `DeployStateTypes`.
const POST_TOLERANCE = 24; // world units: how close to its post a guarding unit counts as standing on it
const READY_TO_MOVE = 0;
const DEPLOY = 1;
const READY_TO_ATTACK = 2;
const UNDEPLOY = 3;
const ALIGNING_TURRETS = 4;

class DeployStyle {
  state = READY_TO_MOVE;
  frameToWait = 0;
  /** The order that was pending when the unit was held (EA keeps the state machine's own state; the sim keeps the goal and gives it again). */
  private saved: AiGoal | null = null;
  private parked = false;

  constructor(private readonly obj: SimObject, private readonly cfg: DeployStyleRuntimeConfig, private readonly world: World) {}

  /** EA `update` (:100). Runs before the ordinary AI update every tick. */
  step(): void {
    const { obj, cfg, world } = this;
    const slot = obj.slots.ai;
    if (slot === undefined) return;
    const now = world.tick;
    const goal = slot.goal();
    let stateName = slot.stateName();
    // 2050 (`holdGuardPost`; Zero Hour keeps EA's behaviour): a dug-in unit is not pushed aside by a unit that needs its spot (`moveOutOfTheWay` is only laid over an idle unit): it would
    // pack up and wander off its post (a Crucible holding the base).
    const holdPost = this.cfg.holdGuardPost === true;
    if (holdPost && this.state === READY_TO_ATTACK && stateName === 'moveOutOfTheWay') { slot.stop(); stateName = slot.stateName(); }

    // A new order while held: keep it for later and hold the AI again ("any new commands need to be caught and sent into busy state").
    if (this.parked && stateName !== 'behaviour.busy') this.parked = false;

    const loco = obj.slots.locomotion;
    const locoState = loco?.state();
    // A guard that is standing on its post is not trying to move: the guard machine re-walks to the post (a zero-length path) each time `release()` gives the order again, and
    // that walk must not pack a dug-in unit (Ironclad's Crucibles stay dug in at the choke). A guard that is chasing leaves the post and packs as before.
    const onPost = holdPost && (goal.kind === 'guardPosition' && postDistSq(obj.pos, goal.at) <= (goal.radius ?? POST_TOLERANCE) * (goal.radius ?? POST_TOLERANCE)) && this.state !== READY_TO_MOVE;
    const tryingToMove = (locoState === 'waitingForPath' || locoState === 'moving' || goal.kind === 'move') && !onPost;
    const tryingToAttack = stateName.startsWith('attack') && !this.parked;
    let inRange = false;
    if (tryingToAttack) {
      const weapons = weaponsOf(obj);
      let target: Target | null = null;
      if (goal.kind === 'attackObject') target = { kind: 'object', id: goal.target };
      else if (goal.kind === 'attackPosition') target = { kind: 'position', pos: { x: goal.to.x, y: goal.to.y, z: 0 } };
      if (weapons !== undefined && target !== null) inRange = weapons.chooseFor(target) !== null;
    }
    // The skirmish AI's team guard is the map-polygon `behaviour.guardArea`, whose goal reads `idle`: it counts as a guard too (Ironclad's Crucible Line digs in this way).
    const guardIdle = (goal.kind === 'guardPosition' || goal.kind === 'guardObject' || (holdPost && stateName === 'behaviour.guardArea')) && locoState !== 'moving' && locoState !== 'waitingForPath' && !hasStatus(obj.status, 'isAttacking');

    if (this.frameToWait !== 0 && now >= this.frameToWait) {
      if (this.state === DEPLOY) this.setState(READY_TO_ATTACK);
      else if (this.state === UNDEPLOY) this.setState(READY_TO_MOVE);
    }

    if (inRange || guardIdle) {
      switch (this.state) {
        case READY_TO_MOVE:
          this.setState(DEPLOY); // "We need to deploy before we can attack."
          break;
        case UNDEPLOY:
          if (this.frameToWait !== 0) this.setState(DEPLOY, true); // "Reverse the undeploy at its current frame!"
          break;
        case ALIGNING_TURRETS:
          this.setState(READY_TO_ATTACK); // "If turrets are aligning, we are able to attack right now."
          break;
        default:
          break;
      }
    } else if (tryingToMove) {
      switch (this.state) {
        case READY_TO_ATTACK:
          if (cfg.turretsMustCenterBeforePacking && obj.slots.turrets !== undefined) this.setState(ALIGNING_TURRETS);
          else this.setState(UNDEPLOY);
          break;
        case DEPLOY:
          if (this.frameToWait !== 0) this.setState(UNDEPLOY, true);
          break;
        case ALIGNING_TURRETS:
          if (this.turretCentered()) this.setState(UNDEPLOY);
          break;
        default:
          break;
      }
    }

    if (this.state === DEPLOY || this.state === UNDEPLOY || this.state === ALIGNING_TURRETS) this.hold();
    else if (this.parked) this.release();
  }

  private turretCentered(): boolean {
    const t = turretsOf(this.obj);
    return t === undefined || (Math.abs(t.yaw[0]) < 1e-6 && Math.abs(t.yaw[1]) < 1e-6);
  }

  /** EA `setTemporaryState(AI_BUSY)` + `setLocomotorGoalNone`: the order that is pending is remembered and the AI parks. */
  private hold(): void {
    const slot = this.obj.slots.ai;
    if (slot === undefined || this.parked) return;
    const g = slot.goal();
    if (g.kind !== 'idle') this.saved = g;
    slot.run(BUSY, 'ai');
    this.parked = true;
  }

  /** The deploy state ended: the held order goes on. */
  private release(): void {
    const slot = this.obj.slots.ai;
    this.parked = false;
    if (slot === undefined) return;
    const g = this.saved;
    this.saved = null;
    if (g === null) {
      slot.stop();
      return;
    }
    switch (g.kind) {
      case 'move': slot.moveTo(g.to); break;
      case 'attackMove': slot.attackMove(g.to); break;
      case 'attackObject': slot.attackObject(g.target); break;
      case 'attackPosition': slot.attackPosition(g.to); break;
      case 'guardPosition': if (g.radius !== undefined) slot.guardZone?.(g.at, g.radius); else slot.guardPosition(g.at); break;
      case 'guardObject': slot.guardObject(g.target); break;
      default: slot.stop(); break;
    }
  }

  /** EA `setMyState` (:280). `reverse` takes the time already spent when a deploy and an undeploy cross. */
  private setState(next: number, reverse = false): void {
    const { obj, cfg, world } = this;
    const now = world.tick;
    this.state = next;
    switch (next) {
      case DEPLOY:
        setCondition(obj.conditions, 'packing', false);
        setCondition(obj.conditions, 'unpacking', true);
        this.frameToWait = reverse ? now + cfg.unpackTimeTicks - (this.frameToWait - now) : now + cfg.unpackTimeTicks;
        break;
      case UNDEPLOY:
        setStatus(obj.status, 'deployed', false); // "tells the approach state to succeed automatically ... Make sure we clear it now"
        setCondition(obj.conditions, 'unpacking', false);
        setCondition(obj.conditions, 'deployed', false);
        setCondition(obj.conditions, 'packing', true);
        this.frameToWait = reverse ? now + cfg.unpackTimeTicks - (this.frameToWait - now) : now + cfg.packTimeTicks;
        break;
      case READY_TO_MOVE:
        this.frameToWait = 0;
        setCondition(obj.conditions, 'packing', false);
        break;
      case READY_TO_ATTACK:
        setStatus(obj.status, 'deployed', true);
        this.frameToWait = 0;
        setCondition(obj.conditions, 'unpacking', false);
        setCondition(obj.conditions, 'deployed', true);
        break;
      case ALIGNING_TURRETS:
        this.frameToWait = 0;
        break;
      default:
        break;
    }
  }

  writeHash(h: HashWriter): void {
    h.u8(this.state);
    h.u32(this.frameToWait);
    h.bool(this.parked);
    h.bool(this.saved !== null);
    if (this.saved !== null) {
      h.str(this.saved.kind);
      if ('target' in this.saved) h.u32(this.saved.target);
      if ('to' in this.saved) { h.f64(this.saved.to.x); h.f64(this.saved.to.y); }
      if ('at' in this.saved) { h.f64(this.saved.at.x); h.f64(this.saved.at.y); }
    }
  }
}

/** The deploy state of an object (0 ready to move .. 2 ready to attack), or undefined for an object with no `ai.deployStyle`. Tests and the client read it. */
export function deployStateOf(o: SimObject): number | undefined {
  return (o.components.find((c) => c.type === 'ai.deployStyle') as (Component & { deploy?: DeployStyle }) | undefined)?.deploy?.state;
}

export const deployStyleFactory: ComponentFactory = {
  type: 'ai.deployStyle',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    const { component } = buildAi('ai.deployStyle', obj, config, ctx.world, false);
    const deploy = new DeployStyle(obj, config as DeployStyleRuntimeConfig, ctx.world);
    return {
      ...component,
      deploy,
      update(c: UpdateContext): Sleep {
        deploy.step();
        component.update?.(c);
        return 1; // "We can't sleep the deploy AI because any new commands need to be caught and sent into busy state during the update."
      },
      writeHash(h: HashWriter): void {
        component.writeHash(h);
        deploy.writeHash(h);
      },
    } as Component;
  },
};

export const deployStyleFactories: readonly ComponentFactory[] = [deployStyleFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(DeployStyle);
