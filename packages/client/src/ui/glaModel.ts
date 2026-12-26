// The GLA client as data (GLA milestone plan section 7, WP-D): what the control bar, the tunnel panel, the unit layer and the cursor need to know about the GLA mechanisms. Pure; every
// answer comes from the sim (the snapshot's player block and flags, the events, `availability`), none of it decides a rule. A stub sim keeps it honest: each function takes plain
// facts and returns plain data.
import type { Command, EnterCollideKind, ObjectId, PlayerBlock, SimContent, SimEvent, WeaponSlot } from '@threat-command/sim';

// ── the power meter ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Whether a side has any object that produces or consumes energy, from the ruleset: the starting building and units of the faction, the objects their command sets build or train
 * (and the command sets an upgrade swaps in), transitively. GLA has none, so its bar has no power meter. A side with a power plant in reach is true, even before it builds one.
 */
export function sideEnergyObjects(
  content: Pick<SimContent, 'template' | 'commandSets' | 'commands' | 'factions'>, faction: string,
): boolean {
  const f = content.factions.get(faction);
  if (f === undefined) return true; // an unknown side keeps the meter: nothing is hidden on a guess
  const seen = new Set<string>();
  const queue: string[] = [...(f.startingBuilding === null ? [] : [f.startingBuilding]), ...f.startingUnits];
  while (queue.length > 0) {
    const id = queue.pop() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    const t = content.template(id);
    if (t === undefined) continue;
    if (t.energy.production !== 0 || t.energy.bonus !== 0) return true;
    const sets: string[] = t.commandSet === null ? [] : [t.commandSet];
    for (const c of t.components) {
      if (c.type === 'upgrade.commandSet') {
        const set = (c.config as { commandSet?: string | null }).commandSet;
        if (typeof set === 'string') sets.push(set);
      }
    }
    for (const setId of sets) {
      for (const slot of content.commandSets.get(setId)?.slots ?? []) {
        const cmd = content.commands.get(slot.command);
        if (cmd?.object != null) queue.push(cmd.object);
      }
    }
  }
  return false;
}

/** The power meter is drawn unless the side has no energy object AND its block shows no energy at all (a captured plant would still show). `usesPower` undefined (not known) draws it. */
export function powerMeterVisible(usesPower: boolean | undefined, p: Pick<PlayerBlock, 'energyProduction' | 'energyConsumption'> | undefined): boolean {
  if (usesPower !== false) return true;
  return p !== undefined && (p.energyProduction !== 0 || p.energyConsumption !== 0);
}

// ── the tunnel panel ────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface TunnelOccupant { id: ObjectId; template: string; name: string; health: number }

export interface TunnelPanel {
  visible: boolean;
  count: number;
  max: number;
  full: boolean;
  /** Every occupant of the player's whole network, in entry order, whichever tunnel it entered by (EA `TunnelTracker`: one shared list). */
  occupants: TunnelOccupant[];
  canEvacuate: boolean;
}

export const HIDDEN_TUNNEL_PANEL: TunnelPanel = { visible: false, count: 0, max: 0, full: false, occupants: [], canEvacuate: false };

/**
 * The panel of a selected tunnel: the viewer's own network block (the shared occupant list and capacity from the snapshot), a row per occupant with its portrait template and health.
 * It does NOT use the selected tunnel's own passenger list: a unit that entered any tunnel appears in every tunnel's panel (plan section 7; mutation 25 shows only the selected one's).
 * Visible when the selection is one or more of the viewer's own tunnels.
 */
export function tunnelPanel(
  selection: readonly { id: ObjectId; owner: number; tunnel: boolean }[], viewer: number, block: Pick<PlayerBlock, 'tunnel'> | undefined,
  poseOf: (id: ObjectId) => { template: string; health: number } | undefined, nameOf: (template: string) => string,
): TunnelPanel {
  if (block === undefined || selection.length === 0 || !selection.every((s) => s.tunnel && s.owner === viewer)) return HIDDEN_TUNNEL_PANEL;
  const { count, max, ids } = block.tunnel;
  const occupants = ids.map((id): TunnelOccupant => {
    const p = poseOf(id);
    return { id, template: p?.template ?? '', name: p === undefined || p.template === '' ? `Unit ${id}` : nameOf(p.template), health: p?.health ?? 1 };
  });
  return { visible: true, count, max, full: max > 0 && count >= max, occupants, canEvacuate: occupants.length > 0 };
}

/** The exit button of one occupant: the passenger leaves by the selected tunnel (any exit of the network is as good as another). */
export const tunnelExitCommand = (player: number, tunnel: ObjectId, passenger: ObjectId): Command => ({ type: 'exit', player, objects: [tunnel], passenger });
/** Evacuate: every selected tunnel empties the network. */
export const tunnelEvacuateCommand = (player: number, tunnels: readonly ObjectId[]): Command => ({ type: 'evacuate', player, objects: [...tunnels] });

// ── disguise ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What a pose is drawn as. The model of a disguised object is the disguise for everyone; its colour is `disguisePlayer` (the disguised player for an enemy, the true owner for the owner and allies). */
export function drawnAs<P extends { template: string; owner: number; disguise?: { template: string; player: number } | null }>(p: P): { template: string; owner: number; disguised: boolean } {
  return p.disguise == null ? { template: p.template, owner: p.owner, disguised: false } : { template: p.disguise.template, owner: p.disguise.player, disguised: true };
}

/** The cross-fade of a disguise swap: the old picture fades out and the new one in over this many milliseconds (the snapshot reports the swap, the sim's transition is 1 s). */
export const DISGUISE_FADE_MS = 500;

/** Opacity of the new picture `elapsedMs` after the swap, 0..1 (linear). */
export const fadeIn = (elapsedMs: number, durationMs = DISGUISE_FADE_MS): number => Math.max(0, Math.min(1, durationMs <= 0 ? 1 : elapsedMs / durationMs));

// ── masked holes ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A masked object (a hole while its worker rebuilds the building) is not drawn and cannot be selected or picked. */
export const isMasked = (p: { masked: boolean }): boolean => p.masked;

// ── the rebuild timer of a hole ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * What a hole shows: the seconds until its worker is made (`rebuildHole.workerRespawnDelayMs`, counted from the `holeCreated` event), then `Rebuilding` once `rebuildStarted` came.
 * EA shows no bar for it (the site's own construction progress is the bar); this is a label over the hole, not a sim fact, so a hole the viewer met late counts from first sight.
 */
export class HoleTimers {
  private readonly since = new Map<ObjectId, number>();
  private readonly started = new Set<ObjectId>();

  onEvent(e: SimEvent): void {
    if (e.type === 'holeCreated') this.since.set(e.hole, e.tick);
    else if (e.type === 'rebuildStarted') this.started.add(e.hole);
    else if (e.type === 'objectDied') { this.since.delete(e.victim); this.started.delete(e.victim); }
  }

  /** The label of `hole` at `tick` (`delayMs` is its worker respawn delay), or null for an object that is not a hole. */
  label(hole: ObjectId, tick: number, delayMs: number): { text: string; secondsLeft: number | null } {
    if (this.started.has(hole)) return { text: 'Rebuilding', secondsLeft: null };
    const since = this.since.get(hole) ?? tick;
    if (!this.since.has(hole)) this.since.set(hole, tick);
    const left = Math.max(0, Math.ceil(delayMs / 1000 - (tick - since) / 30));
    return { text: left > 0 ? `Rebuild in ${left} s` : 'Worker coming', secondsLeft: left };
  }

  forget(hole: ObjectId): void { this.since.delete(hole); this.started.delete(hole); }
}

// ── enter-type cursors ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** `shield` (2050 open map): the pointer is on a shape under an enemy base shield, which no order can name; its label says why. */
export type EnterCursorKind = 'hijack' | 'carBomb' | 'sabotage' | 'recrew' | 'boobyTrap' | 'capture' | 'tap' | 'latch' | 'tow' | 'shield' | 'wreck';

export const ENTER_CURSOR_LABEL: Readonly<Record<EnterCursorKind, string>> = {
  hijack: 'Hijack', carBomb: 'Car bomb', sabotage: 'Sabotage', recrew: 'Re-crew', boobyTrap: 'Booby trap', capture: 'Capture', tap: 'Tap', latch: 'Latch', tow: 'Tow wreck', shield: 'Hidden by a base shield', wreck: 'Wreck: Ctrl-click to destroy',
};

/** The cursor an enter-type button shows over a target: its kind and the sim's verdict (`null`: the target fits). Red when invalid. */
export interface EnterCursor { kind: EnterCursorKind; label: string; valid: boolean; reason: string | null }

export const enterCursor = (kind: EnterCursorKind, verdict: string | null | undefined): EnterCursor => ({
  kind, label: ENTER_CURSOR_LABEL[kind], valid: verdict === null || verdict === undefined ? true : false, reason: verdict ?? null,
});

/** The label over a shape under an enemy base shield (2050 open map): not a target, and a right-click there is a move to that point (the sim refuses it as a target: `targetNotVisible`). */
export const SHIELD_CURSOR: EnterCursor = { kind: 'shield', label: ENTER_CURSOR_LABEL.shield, valid: false, reason: 'targetNotVisible' };

/** The label over a wreck with armed units selected (2050): nothing fires on a wreck by itself and a plain order moves there, so it says how to shoot it down. */
export const WRECK_CURSOR: EnterCursor = { kind: 'wreck', label: ENTER_CURSOR_LABEL.wreck, valid: true, reason: null };

/** Whether that label shows: an armed unit of the player's is selected, none that salvages (its own cursor says what a click does), and Ctrl is not already down (the attack cursor is up). */
export function showsWreckHint(selection: readonly { armed: boolean; salvages: boolean }[], ctrl: boolean): boolean {
  return !ctrl && selection.some((u) => u.armed) && !selection.some((u) => u.salvages);
}

/** EA command action names of the enter-type buttons to the `enterAndCollide` kind (`ENTER_COLLIDE_ACTIONS` of the sim, written out). */
export const ENTER_ACTIONS: Readonly<Record<string, EnterCollideKind>> = { hijackVehicle: 'hijack', convertToCarBomb: 'carBomb', sabotageBuilding: 'sabotage', tapBuilding: 'tap', latchOnto: 'latch' };

/** The cursor kind of a command button: the enter actions, and the special powers that are an enter by another name (the Rebel's booby trap and capture). */
export function enterCursorKindOf(action: string, command: string, power: string | null): EnterCursorKind | null {
  const enter = ENTER_ACTIONS[action];
  if (enter !== undefined) return enter;
  const name = `${command} ${power ?? ''}`;
  if (/BoobyTrap/i.test(name)) return 'boobyTrap';
  if (/Capture/i.test(name)) return 'capture';
  return null;
}

/**
 * The re-crew cursor: infantry over an unmanned vehicle (the sim's `unmanned` disabled bit, shown on the snapshot as a neutral vehicle). `unmanned` is the sim's answer for the
 * hover; the cursor is valid exactly then. Null when the selection has no infantry or the hover is not a vehicle.
 */
export function recrewCursor(selectionHasInfantry: boolean, hoverIsVehicle: boolean, hoverUnmanned: boolean): EnterCursor | null {
  if (!selectionHasInfantry || !hoverIsVehicle) return null;
  return enterCursor('recrew', hoverUnmanned ? null : 'notUnmanned');
}

/**
 * Whether a ruleset can leave a vehicle unmanned, so infantry could re-crew one: a weapon that kills the pilot (Zero Hour's snipers). 2050 has none, and there every vehicle under the pointer read
 * "Re-crew: not possible". No ruleset (the fixture sandbox) answers yes.
 */
export function rulesRecrew(rules: { [file: string]: { entries: unknown[] } | undefined } | null): boolean {
  const weapons = rules?.['weapons']?.entries as { damage?: { type?: string } }[] | undefined;
  return weapons === undefined || weapons.some((w) => w.damage?.type === 'killPilot');
}

/** The command a confirmed enter click becomes (the sim walks the units in and runs the module on contact). */
export const enterCommand = (player: number, objects: readonly ObjectId[], target: ObjectId, kind: EnterCollideKind): Command => ({ type: 'enterAndCollide', player, objects: [...objects], target, kind });

// ── toggles on the bar ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A `checkLike` weapon-switch button is lit when the object's locked slot is its slot (no lock: the primary slot's button). `lock` is the weapon set's `lockState().slot`. */
export function weaponSwitchLit(buttonSlot: WeaponSlot | null, options: readonly string[], lock: WeaponSlot | null): boolean {
  if (buttonSlot === null || !options.includes('checkLike')) return false;
  return (lock ?? 'primary') === buttonSlot;
}

/** The badge a toggle shows on the bar. The worker's fake / real command-set swap and the Demo Trap's two detonation modes. */
export function toggleBadge(command: string): string | null {
  if (/UpgradeGLAWorkerFakeCommandSet$/.test(command)) return 'FAKE';
  if (/UpgradeGLAWorkerRealCommandSet$/.test(command)) return 'REAL';
  if (/SetDemoTrapProximityDetonation$/.test(command)) return 'PROX';
  if (/SetDemoTrapManualDetonation$/.test(command)) return 'MAN';
  if (/DetonateDemoTrap$/.test(command)) return 'BOOM';
  return null;
}

// ── the Combat Bike and the Battle Bus ─────────────────────────────────────────────────────────────────────────────────────

/** The line a Combat Bike's facts show: its rider, or the toppling empty bike. `rider` is the template name of the unit riding (null: empty). */
export const riderLine = (rider: string | null): string => (rider === null ? 'Empty: it topples' : `Rider: ${rider}`);

/** The toast of a rider swap, `riderChanged` event: the new rider's name, or the bike emptied. */
export const riderToast = (rider: string | null): string => (rider === null ? 'The bike is empty' : `Rider: ${rider}`);

export type BusState = 'normal' | 'secondLife';

/** A Battle Bus (a template with an undead body) in its second life is the immobile bunker: its model condition `secondLife` is on. */
export const busState = (undeadBody: boolean, secondLifeBit: boolean): BusState => (undeadBody && secondLifeBit ? 'secondLife' : 'normal');

/** The health-bar fill of a bus in its second life (the bunker): a steel blue, not the green of a healthy unit. */
export const SECOND_LIFE_BAR: [number, number, number] = [0.45, 0.62, 0.95];

// ── salvage ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The text of a salvage pickup: what the crate gave. */
export function salvageText(kind: 'armor' | 'weapon' | 'level' | 'money', amount: number): string {
  switch (kind) {
    case 'armor': return 'Salvage: armour plating';
    case 'weapon': return 'Salvage: weapon upgrade';
    case 'level': return 'Salvage: promoted';
    case 'money': return `Salvage: +$${amount}`;
  }
}

/** The colour of the pickup flash by kind (money gold, the upgrades steel, a promotion white). */
export const SALVAGE_FLASH: Readonly<Record<'armor' | 'weapon' | 'level' | 'money', string>> = { armor: '#7fb2e5', weapon: '#e59a4f', level: '#f4f4f4', money: '#f0c53a' };
