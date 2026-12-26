// UI queries (plan 5.7, decision M5-D1): pure functions of the world, called by the sim worker after each step for the
// current selection and posted to the client only when they changed. Owner: WP-A (the availability rules are shared with the
// command handlers: docs/components/command-availability.md). Queues and inspection read the slots that exist; placement asks
// the build assistant.

import type {
  BuildCheck, CommandButtonView, CommandDef, DisabledType, InspectView, LegalBuildCode, MissingPrerequisite, ObjectId, PlacementExplanation, PlayerIndex, QueueView, SimObject, Vec2, World,
  InspectAmmoView,
} from '../contracts';
import { visionRangeOf } from '../vision/lookRange';
import { explainPlacement } from '../construction/placement';
import { DISABLED_NAMES } from '@threat-command/packs/sim';
import { buttonStatus, commandSetOf, exchangeOf, missingPrerequisiteChain, missingUpgradePrerequisite } from '../commands/availability';
import { hasStatus } from '../core/status';
import { weaponsOf } from '../combat/slots';
import { productionOf } from '../production/runtime';
import { poweredWeaponModeOf } from '../upkeep/poweredWeaponMode';
import { weaponModeOf } from '../combat/weaponMode';
export { subObjectVisibility } from '../upgrades';

const owned = (world: World, player: PlayerIndex, ids: readonly ObjectId[]): SimObject[] =>
  ids.map((id) => world.get(id)).filter((o): o is SimObject => o !== undefined && o.owner === player);

/** A missing science with the general's rank it needs: the `Science_RankN` among its own prerequisites (the promotions Argent/Vigil sit behind Rank 1). */
function withRank(world: World, m: Extract<MissingPrerequisite, { kind: 'science' }>): MissingPrerequisite {
  for (const p of world.content.sciences.get(m.id)?.prerequisites ?? []) {
    const rank = /Science_Rank(\d+)$/i.exec(p);
    if (rank !== null) return { ...m, rank: Number(rank[1]) };
  }
  return m;
}

/** The slot the single Cancel Construction button takes on the 14-slot bar. */
export const CANCEL_CONSTRUCTION_SLOT = 14;

/**
 * The control bar's buttons for the selection (the first owned object's command set decides the layout). The state of each is the
 * same verdict the command handlers use (`commands/availability.ts`): a button is `active` exactly when its command would be accepted.
 * `hidden` buttons stay in the list so slots keep their place; a refused button carries the reason. `progress` (0..100) and `count`
 * describe the producer's queue: the percent of the front entry when it is this button's, and how many entries of it are queued.
 */
export function commandButtons(world: World, player: PlayerIndex, ids: readonly ObjectId[]): CommandButtonView[] {
  const [first, ...others] = owned(world, player, ids);
  // `ControlBar::evaluateContextUI` (ControlBar.cpp:1863): "under construction is more important than anything". The structure shows the one Cancel
  // Construction button (`populateUnderConstruction` finds `Command_CancelConstruction` by name, ControlBarUnderConstruction.cpp:82), whatever its own command set says.
  if (first !== undefined && hasStatus(first.status, 'underConstruction')) {
    const cancel = [...world.content.commands.values()].find((c) => c.action === 'dozerConstructCancel');
    return cancel === undefined ? [] : [{ slot: CANCEL_CONSTRUCTION_SLOT, command: cancel.id, action: cancel.action, state: 'active' }];
  }
  const set = first === undefined ? undefined : commandSetOf(world, first);
  if (first === undefined || set === undefined) return [];
  const entries = first.slots.production?.entries() ?? [];
  const out: CommandButtonView[] = [];
  const contain = first.slots.contain;
  let exitRank = 0;
  for (const { slot, command } of set.slots) {
    const def = world.content.commands.get(command);
    if (def === undefined) continue;
    let status = buttonStatus(world, first, def);
    // EA `updateContextMultiSelect`: with several selected, a button is on while any of them can press it. A unit ability asks the others (Override with one Jack recharging
    // and another ready): the press goes to the whole selection and only the ready ones fire (`commands/powers.ts`).
    if (status.state !== 'active' && def.action === 'specialPower') status = readyAmong(world, others, command, def) ?? status;
    const view: CommandButtonView = { slot, command, action: def.action, state: status.state };
    if (def.specialPower !== null && world.content.specialPowers.get(def.specialPower)?.power === 'poweredWeaponMode') {
      const mode = poweredWeaponModeOf(first);
      if (mode?.serves(def.specialPower) === true && mode.active()) view.lit = true;
    }
    if (def.specialPower !== null && world.content.specialPowers.get(def.specialPower)?.power === 'weaponMode') {
      const mode = weaponModeOf(first);
      if (mode?.serves(def.specialPower) === true && mode.active()) view.lit = true;
    }
    if (def.action === 'exitContainer') {
      // `ControlBar::doTransportInventoryUI` (ControlBarCommand.cpp:181-266): the exit buttons of a container are its inventory, one per passenger, each drawn with that
      // passenger's own button image; one past the container's capacity is hidden. EA draws the empty ones disabled with the evacuate icon, which reads as a row of
      // Evacuate buttons (solar.io, 2026-10-21): an empty one is hidden here, so the bar shows one Evacuate (`COMMAND_RESTRICTED` while empty, :1388) and one button per passenger.
      const passenger = contain === undefined ? undefined : contain.passengers()[exitRank];
      exitRank++;
      const rider = passenger === undefined ? undefined : world.get(passenger);
      if (rider === undefined || contain === undefined || exitRank > contain.capacity()) { view.state = 'hidden'; view.reason = 'invalidTarget'; }
      else { view.passenger = rider.id; view.passengerTemplate = rider.template.id; }
    }
    if (status.state !== 'active' && status.reason !== undefined) view.reason = status.reason;
    // a toggle locked behind an upgrade of its own config (Lease Power): name it, as a button with `needUpgrade` names its own
    if (view.reason === 'prerequisites' && def.specialPower !== null) {
      const need = exchangeOf(first, def.specialPower)?.cfg.requiresUpgrade;
      if (need != null && need !== '') view.requires = need;
    }
    if (view.reason === 'needsUpgrade' && def.object !== null) {
      const t = world.content.template(def.object);
      const need = t === undefined ? null : missingUpgradePrerequisite(world, first.owner, t);
      if (need !== null) view.requires = need;
    }
    if ((view.reason === 'prerequisites' || view.reason === 'needsUpgrade') && def.object !== null) {
      const t = world.content.template(def.object);
      const missing = t === undefined ? [] : missingPrerequisiteChain(world, first.owner, t).map((m) => (m.kind === 'science' ? withRank(world, m) : m));
      if (missing.length > 0) view.missing = missing;
    }
    const ref = def.action === 'unitBuild' ? def.object : def.action === 'playerUpgrade' || def.action === 'objectUpgrade' ? def.upgrade : null;
    if (ref !== null) {
      const matching = entries.filter((e) => e.ref === ref);
      if (matching.length > 0) {
        view.count = matching.length;
        if (entries[0]?.ref === ref) view.progress = entries[0].percent;
      }
    }
    out.push(view);
  }
  return out;
}

/** The status of the first of `others` whose own command set has this button and can press it now, or null. */
function readyAmong(world: World, others: readonly SimObject[], command: string, def: CommandDef): ReturnType<typeof buttonStatus> | null {
  for (const o of others) {
    if (hasStatus(o.status, 'underConstruction') || commandSetOf(world, o)?.slots.some((s) => s.command === command) !== true) continue;
    const s = buttonStatus(world, o, def);
    if (s.state === 'active') return s;
  }
  return null;
}

/** Production queues of the selected producers. */
export function queues(world: World, player: PlayerIndex, ids: readonly ObjectId[]): QueueView[] {
  return owned(world, player, ids).flatMap((o) => {
    const production = o.slots.production;
    return production === undefined ? [] : [{ producer: o.id, entries: production.entries(), rally: o.slots.exit?.rally() ?? null, maxEntries: productionOf(o)?.maxQueue ?? production.entries().length }];
  });
}

/**
 * The load an aircraft shows (Zero Hour's ammo pips): of its weapons with a clip, the one that sends it home to refill, else the first. Null for anything that is not an aircraft or
 * never runs dry.
 */
function ammoView(o: SimObject): InspectAmmoView | null {
  const weapons = weaponsOf(o);
  if (weapons === undefined || !o.template.kinds.includes('aircraft')) return null;
  const limited = (['primary', 'secondary', 'tertiary'] as const).filter((s) => weapons.ammoOf(s).clipSize > 0);
  const slot = limited.find((s) => weapons.reloadRule(s) === 'returnToBase') ?? limited[0];
  if (slot === undefined) return null;
  const { remaining, clipSize } = weapons.ammoOf(slot);
  return { remaining, clipSize, rearming: remaining < clipSize && !hasStatus(o.status, 'airborneTarget') };
}

export function inspect(world: World, id: ObjectId): InspectView | null {
  const o = world.get(id);
  if (o === undefined) return null;
  const body = o.slots.body;
  const disabled = DISABLED_NAMES.filter((_, bit) => ((o.disabled[0] ?? 0) & (1 << bit)) !== 0) as DisabledType[];
  const goal = o.slots.ai?.goal();
  const pointGuardRadius = o.slots.ai === undefined ? 0 : visionRangeOf(o) * world.gameData.guardInnerModifierHuman;
  // the queued path: where each pending Shift-order heads (an attack on an object follows its target, as it stands now)
  const queue = (o.slots.ai?.queuedGoals?.() ?? []).flatMap((g): Vec2[] => {
    if (g.kind === 'attackObject') { const t = world.get(g.target); return t === undefined ? [] : [{ x: t.pos.x, y: t.pos.y }]; }
    return [{ x: g.to.x, y: g.to.y }];
  });
  const patrol = o.slots.ai?.patrolPoints?.() ?? null;
  // 2050 refill station: its aircraft count and who waits for a pad, for the info panel (absent at a Zero Hour airfield)
  const parking = o.slots.parking as { parkingReport?: () => InspectView['parking'] } | undefined;
  const parkingView = parking?.parkingReport?.() ?? null;
  // a waiting aircraft's own line: read from its field's saved line, so the panel and the service order are one thing
  const home = o.producer === null || o.producer === 0 ? undefined : world.get(o.producer);
  const homeParking = home?.slots.parking as { waitingStatus?: (id: ObjectId) => InspectView['waiting'] } | undefined;
  const waiting = homeParking?.waitingStatus?.(o.id) ?? null;
  const ammo = ammoView(o);
  return {
    id,
    health: body?.health ?? 0,
    maxHealth: body?.maxHealth ?? 0,
    construction: o.constructionPercent,
    boxes: o.slots.supplyTruck?.boxes() ?? 0,
    passengers: o.slots.contain?.passengers() ?? [],
    rally: o.slots.exit?.rally() ?? null,
    disabled,
    // the circle a guard covers: the drawn one (Guard Area), or for a plain point guard the radius the guard state scans (vision x the human inner modifier)
    ...(goal !== undefined && goal.kind === 'guardPosition' && (goal.radius ?? pointGuardRadius) > 0 ? { zone: { x: goal.at.x, y: goal.at.y, radius: goal.radius ?? pointGuardRadius } } : {}),
    ...(pointGuardRadius > 0 ? { guardRadius: pointGuardRadius } : {}),
    ...(queue.length > 0 ? { queue } : {}),
    ...(patrol !== null ? { patrol: patrol.map((p) => ({ x: p.x, y: p.y })) } : {}),
    ...(parkingView !== null && parkingView !== undefined ? { parking: parkingView } : {}),
    ...(waiting !== null && waiting !== undefined ? { waiting } : {}),
    ...(ammo !== null ? { ammo } : {}),
  };
}

const PLACEMENT_CHECKS: readonly BuildCheck[] = ['terrain', 'clearPath', 'noOverlap', 'shroud'];

/** Placement ghost colour: the build assistant's answer for a dozer, a template, a position and a yaw. */
export function checkPlacement(world: World, player: PlayerIndex, dozer: ObjectId, template: string, pos: Vec2, yaw: number): LegalBuildCode {
  const builder = owned(world, player, [dozer])[0];
  if (builder === undefined) return 'genericFailure';
  return world.services.buildAssistant.isLegalToBuild(builder, template, pos, yaw, PLACEMENT_CHECKS);
}

/** `checkPlacement` with the reasons (who is in the way, the ghost's own exit lane): the same verdict, for the ghost's explanation. */
export function explainPlacementAt(world: World, player: PlayerIndex, dozer: ObjectId, template: string, pos: Vec2, yaw: number): PlacementExplanation {
  const builder = owned(world, player, [dozer])[0];
  if (builder === undefined) return { code: 'genericFailure', blockers: [], ownLane: null };
  // the verdict is the world's build assistant's (as `checkPlacement`); the reasons are read from the stock rules only when it refused for something that has an owner
  const code = world.services.buildAssistant.isLegalToBuild(builder, template, pos, yaw, PLACEMENT_CHECKS);
  const why = explainPlacement(world, builder, template, pos, yaw, PLACEMENT_CHECKS);
  return { code, blockers: code === 'objectsInTheWay' || code === 'tooCloseToSupplies' ? why.blockers : [], ownLane: why.ownLane };
}
