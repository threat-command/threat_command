// Owner: WP-C (Milestone 6b). `commandButtonHunt` (EA `CommandButtonHuntUpdate`, CommandButtonHuntUpdate.cpp:84-397): "hunt with this command button", the skirmish AI's `TEAM_HUNT_WITH_COMMAND_BUTTON`
// (WP-D calls `setCommandButton`). The unit stops, then, while its last order is still its own:
//   - for a special-power button (Burton's charges, the Black Lotus' hacks and capture, the Hacker's disable): every `ScanRate` (30) ticks, if idle and the ability is not running, it
//     scans the whole map (`ScanRange` 9999) for the closest target the button's power could be used on and gives itself the `specialPower` command at it;
//   - for a switch-weapon or fire-weapon button (the ECM, Burton's laser): it hunts, with that weapon slot locked until the clip is spent.
// An order from anyone else (a player, a script) ends the hunt. The enter buttons (hijack, car bomb, sabotage; EA `huntEnter`, CommandButtonHuntUpdate.cpp:230-246, 371-393, GLA milestone WP-C): while
// idle, every `ScanRate` ticks the unit takes the NEAREST object that is alive, is not hidden by stealth (a disguiser counts as stealthed only when it is disguised as a friend), has the relation
// the button wants (an enemy for hijack and sabotage, a neutral for the car bomb) and that the button's own verdict accepts (`enterCollideVerdict`, the same as the control bar's cursor), and
// gives itself the `enterAndCollide` command at it. Spec: docs/components/command-button-hunt.md.
// Deviations: the AI's attack-priority sets are not consulted (the closest valid target wins; EA's default priority is the same ranking); `canDoSpecialPowerAtObject` is the
// command's own availability check (`powerTargetVerdict` and the module's readiness), the same verdict the control bar draws.

import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { powerTargetVerdict } from '../commands/availability';
import { huntBehaviour } from './states/hunt';
import { moduleKey, weaponsOf } from '../combat/slots';
import { hasStatus } from '../core/status';
import { effectivelyDead, idleAi } from '../specialAbility/busy';
import { ENTER_COLLIDE_ACTIONS, ENTER_COLLIDE_KINDS } from '../contracts';
import type { EnterCollideKind } from '../contracts';
import { enterCollideVerdict } from '../contain/enterCollide';
import { stealthPreventsAttack } from '../vision/disguise';
import { captureAllowed } from '../specialAbility/captureTarget';
import { persistClasses } from '../persist/registry';

/** EA defaults of `CommandButtonHuntUpdateModuleData` (the descriptor has no fields). */
const SCAN_FRAMES = 30;
const SCAN_RANGE = 9999;
const CAPTURE_MODES = ['infantryCaptureBuilding'];
/** The modes whose `canDoSpecialPowerAtObject` is `canCaptureBuilding` (ActionManager.cpp:1564-1567). */
const CAPTURE_CHECK_MODES = ['infantryCaptureBuilding', 'blackLotusCaptureBuilding'];

class CommandButtonHunt implements Component {
  readonly type = 'commandButtonHunt';
  private button = '';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly world: World) {}

  /** The id of the button being hunted with, or '' when idle. */
  current(): string {
    return this.button;
  }

  /** EA `setCommandButton`: finds the button in the object's command set, stops, and starts hunting. False when the unit has no such button or no AI. */
  setCommandButton(buttonId: string): boolean {
    const { obj, world } = this;
    const set = obj.commandSet === null ? undefined : world.content.commandSets.get(obj.commandSet);
    const found = set?.slots.some((s) => s.command === buttonId) === true && world.content.commands.has(buttonId);
    if (!found || obj.slots.ai === undefined) {
      this.button = '';
      return false;
    }
    this.button = buttonId;
    idleAi(obj); // "Stop whatever we're doing."
    world.wake(obj, this);
    return true;
  }

  update(_ctx: UpdateContext): Sleep {
    const { obj, world } = this;
    const ai = obj.slots.ai;
    const cmd = this.button === '' ? undefined : world.content.commands.get(this.button);
    if (ai === undefined || cmd === undefined) return Number.POSITIVE_INFINITY;
    if (ai.lastCommandSource() !== 'ai') {
      // "If a script or the player we quit hunting."
      this.button = '';
      return Number.POSITIVE_INFINITY;
    }
    switch (cmd.action) {
      case 'specialPower':
        return this.huntSpecialPower(cmd.specialPower, cmd);
      case 'switchWeapon':
      case 'fireWeapon': {
        if (ai.isIdle()) ai.run(huntBehaviour(), 'ai');
        // "lock it just till the weapon is empty or the attack is done"
        if (cmd.weaponSlot !== null) weaponsOf(obj)?.lockWeapon(cmd.weaponSlot, 'temporary');
        return 1;
      }
      default: {
        const kind = ENTER_COLLIDE_KINDS.find((k) => ENTER_COLLIDE_ACTIONS[k] === cmd.action);
        return kind === undefined ? Number.POSITIVE_INFINITY : this.huntEnter(kind);
      }
    }
  }

  /** EA `huntEnter`: idle, scan, and walk into the nearest valid target. A unit without the module (a pack that predates it) has nothing to hunt with. */
  private huntEnter(kind: EnterCollideKind): Sleep {
    const { obj, world } = this;
    const ai = obj.slots.ai;
    if (ai === undefined || obj.slots.infiltrate?.supports(kind) !== true) return Number.POSITIVE_INFINITY;
    if (!ai.isIdle()) return SCAN_FRAMES;
    const wanted = kind === 'carBomb' ? 'neutral' : 'enemies';
    for (const other of world.services.partition.inRange(obj.pos, SCAN_RANGE, 'center2d')) {
      if (other === obj || effectivelyDead(other)) continue;
      if (world.relationship(obj.owner, other.owner) !== wanted) continue;
      if (stealthPreventsAttack(world, obj, other)) continue; // PartitionFilterStealthedAndUndetected( me, FALSE )
      if (enterCollideVerdict(world, obj.owner, obj, other, kind) !== null) continue;
      world.enqueue({ type: 'enterAndCollide', player: obj.owner, objects: [obj.id], target: other.id, kind }, 'ai', true); // silent, as the special-power hunt: the log holds the commandButtonHunt order
      break;
    }
    return SCAN_FRAMES;
  }

  private huntSpecialPower(power: string | null, cmd: Parameters<typeof powerTargetVerdict>[2]): Sleep {
    const { obj, world } = this;
    const ai = obj.slots.ai;
    if (ai === undefined || power === null) return Number.POSITIVE_INFINITY;
    if (!ai.isIdle()) return SCAN_FRAMES;
    const slot = world.powers.slotsOf(obj).find((s) => s.def.id === power);
    if (slot === undefined) return Number.POSITIVE_INFINITY;
    if (obj.slots.specialPowerUpdate !== undefined && abilityActive(obj, power)) return SCAN_FRAMES; // "if (spUpdate->isActive())"
    if (slot.isReady()) {
      const victim = this.scanClosestTarget(power, cmd);
      if (victim !== null) world.enqueue({ type: 'specialPower', player: obj.owner, objects: [obj.id], power, target: victim.id }, 'ai', true); // silent: the log holds the commandButtonHunt order, whose state issues this one again on replay
    }
    return SCAN_FRAMES;
  }

  /** EA `scanClosestTarget` (:249) for a special power: enemies (any non-allied for a capture), alive, not hiding, that the power can be used on; the closest wins. */
  private scanClosestTarget(power: string, cmd: Parameters<typeof powerTargetVerdict>[2]): SimObject | null {
    const { obj, world } = this;
    const mode = world.content.specialPowers.get(power)?.power ?? '';
    const capture = CAPTURE_MODES.includes(mode);
    const captureCheck = CAPTURE_CHECK_MODES.includes(mode);
    const vehicleHack = mode === 'blackLotusDisableVehicleHack';
    let best: SimObject | null = null;
    let bestD = Infinity;
    for (const other of world.services.partition.inRange(obj.pos, SCAN_RANGE, 'center2d')) {
      if (other === obj || effectivelyDead(other)) continue;
      const rel = world.relationship(obj.owner, other.owner);
      if (capture ? rel === 'allies' || other.owner === obj.owner : rel !== 'enemies') continue; // "no need to capture our own buildings", "not polite to capture allies"
      if (hasStatus(other.status, 'stealthed') && !hasStatus(other.status, 'detected')) continue;
      if (vehicleHack && (other.disabled[0] ?? 0) !== 0) continue; // "The hack disables the vehicle, so we don't want to do it again."
      // EA `canDoSpecialPowerAtObject` -> `canCaptureBuilding`: a structure that is not immune, not dead/building/sold/hidden/garrisoned, an enemy's or a `capturable` neutral
      if (captureCheck && !captureAllowed(obj.owner, rel, other, (other.slots.garrison?.count() ?? 0) > 0)) continue;
      if (powerTargetVerdict(world, obj.owner, cmd, { obj: other.id }) !== null) continue;
      const dx = other.pos.x - obj.pos.x;
      const dy = other.pos.y - obj.pos.y;
      const d = dx * dx + dy * dy;
      if (d < bestD || (d === bestD && best !== null && other.id < best.id)) {
        bestD = d;
        best = other;
      }
    }
    return best;
  }

  writeHash(h: HashWriter): void {
    h.str(this.button);
  }
}

/** Whether a special-ability update of the object that serves `power` is running (EA `SpecialAbilityUpdate::isActive`). */
function abilityActive(obj: SimObject, power: string): boolean {
  return obj.components.some((c) => c.type === 'specialAbility' && (c as { serves?(p: string): boolean; active?: boolean }).serves?.(power) === true && (c as { active?: boolean }).active === true);
}

/** The hunt module of an object, or undefined (WP-D's `TEAM_HUNT_WITH_COMMAND_BUTTON` calls `setCommandButton` on it). */
export function commandButtonHuntOf(o: SimObject): CommandButtonHunt | undefined {
  return o.components.find((c): c is CommandButtonHunt => c instanceof CommandButtonHunt);
}

export const commandButtonHuntFactory: ComponentFactory = {
  type: 'commandButtonHunt',
  phase: 'normal',
  status: 'partial',
  create(obj, _config, ctx): Component {
    // asleep until a button is set (EA `setWakeFrame(UPDATE_SLEEP_FOREVER)`): with no button the first update returns SLEEP_FOREVER
    return new CommandButtonHunt(moduleKey(obj, ctx, 'commandButtonHunt'), obj, ctx.world);
  },
};

/** The `commandButtonHunt` command (WP-D's AI action `TEAM_HUNT_WITH_COMMAND_BUTTON`): each owned unit that has the module and the button starts hunting with it. */
export function registerCommandButtonHunt(world: World): void {
  world.registerCommandHandler('commandButtonHunt', (w, command) => {
    if (command.type !== 'commandButtonHunt') return;
    for (const id of command.objects) {
      const o = w.get(id);
      if (o !== undefined && o.owner === command.player) commandButtonHuntOf(o)?.setCommandButton(command.button);
    }
  });
}

export const commandButtonHuntFactories: readonly ComponentFactory[] = [commandButtonHuntFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(CommandButtonHunt);
