// The control bar as data (plan 6.12 step 3, decision S2: our own layout after Zero Hour's). Pure: the sim's `commandButtons` and
// `queues` answers in, cells to draw out. Nothing here decides what is legal; a button is `active`, `restricted`, `hidden`,
// `cantAfford` or `queued` because the sim said so (decision M5-D1).
import type { ButtonState, CommandButtonView, CommandRejectReason, EnterCollideKind, MissingPrerequisite, ProductionEntryView, QueueView, WeaponSlot } from '@threat-command/sim';
import type { BattlePlanKind } from '@threat-command/sim';
import type { ImageRef } from './atlas';
import type { CameoBook, Label } from './cameoBook';
import { fallbackName, parseLabel } from './cameoBook';
import { ENTER_ACTIONS, toggleBadge } from './glaModel';
import { powerClickFor, targetSpecOf } from './powerModel';
import type { PowerButtonFacts } from './powerModel';

/** The bar shows slots 1 to 14 (a command set holds up to 18, `ControlBar.h:406`) as 2 rows of 7. */
export const BAR_COLUMNS = 7;
export const BAR_ROWS = 2;
export const BAR_SLOTS = BAR_COLUMNS * BAR_ROWS;
/**
 * A command set with a button past slot 14 (the 2050 headquarters: powers, the hack uplink, two firewalls and the hackers' bay, with Rally and Sell in slots 15 and 16) draws as 2 rows of 8 on the HTML bar.
 * Every other set, and the `.wnd` bar of Zero Hour (which only has 14 buttons), keeps 7 columns, so no other selection moves.
 */
export const WIDE_BAR_COLUMNS = 8;
export const WIDE_BAR_SLOTS = WIDE_BAR_COLUMNS * BAR_ROWS;

/** The columns the grid needs for these buttons: 8 when any shown button is past slot 14, else 7. */
export function barColumnsFor(buttons: readonly { slot: number; state: string }[]): number {
  return buttons.some((b) => b.slot > BAR_SLOTS && b.state !== 'hidden') ? WIDE_BAR_COLUMNS : BAR_COLUMNS;
}
/** The `.wnd` bar's queue window has nine slots (`MAX_BUILD_QUEUE_BUTTONS`); a longer queue (a game with a bigger "Build queue size") shows the rest as a badge on the last slot, the HTML bar lists them all. */
export const QUEUE_SLOTS = 9;

/** A command button as the sim worker posts it: the view plus what the sim knows about its target. */
export interface ButtonInfo extends CommandButtonView {
  /** Ruleset id of the object or upgrade the button builds, researches or constructs; null for the others. */
  object: string | null;
  upgrade: string | null;
  /** Money and seconds of that object or upgrade at the player's current rates; null when the button has none. */
  cost: number | null;
  timeSec: number | null;
  /** Milestone 6b: the facts of a special-power button (`specialPower`, `specialPowerFromShortcut`); absent for the other actions. */
  power?: PowerButtonFacts | null;
  /** Milestone 6b: the science a `purchaseScience` button buys, with its cost in purchase points and its prerequisites. */
  science?: ScienceFacts | null;
  // GLA milestone (WP-D)
  /** The weapon slot a `fireWeapon` / `switchWeapon` button names (its `WeaponSlot`), and the command options (`checkLike`, `needTargetEnemyObject` ...). */
  weaponSlot?: WeaponSlot | null;
  options?: string[];
  /** A toggle (`checkLike`) button whose mode the selected object is in now: drawn lit. The sim's answer (the weapon set's lock). */
  lit?: boolean;
  /** A battle-plan (doctrine) button whose plan is chosen but not yet active: drawn pending. The sim's answer (the `battlePlan` module). */
  pending?: boolean;
  // FI-5f UI: the field buttons (fieldOrders.ts) carry their own words
  /** The tooltip's last line, in place of the refusal reason's words ("Too far from your Chop Shop or War Rig ..."). */
  why?: string;
  /** Clickable, but the sim will refuse it where the unit stands now: drawn with the warning edge and `badge`. */
  warn?: boolean;
  /** A short word on the button ("NO ROOM", "TOO FAR"), in place of a toggle's badge. */
  badge?: string;
  /** The price in words when it is not money ("80 scrap"). */
  costText?: string;
}

/** `excludes` (2050 promotion cards, FI-7): the sciences that cannot be held with this one, its rival card; absent when none (every Zero Hour science). */
/** 2050 Fray: a template that carries `scrapPrice` is bought with scrap, so its button and tooltip say "500 scrap" in place of money; any other template gives nothing (Zero Hour's lines are unchanged). */
export function scrapCostText(template: { components: readonly { type: string; config: unknown }[] } | undefined): { costText?: string } {
  const price = template?.components.find((c) => c.type === 'scrapPrice');
  return price === undefined ? {} : { costText: `${(price.config as { scrap: number }).scrap} scrap` };
}

export interface ScienceFacts { id: string; cost: number; prerequisites: string[]; excludes?: string[] }

/** What a click on a button does. `none` buttons (special powers, sciences ...) are not ported in M5 and stay inert. */
export type ButtonClick =
  | { kind: 'train'; template: string }
  | { kind: 'construct'; template: string }
  | { kind: 'upgrade'; upgrade: string }
  | { kind: 'sell' }
  | { kind: 'rally' }
  | { kind: 'evacuate' }
  /** `passenger`: the one this button lets out (an occupied exit slot of a container; absent: the first). */
  | { kind: 'exit'; passenger?: number }
  | { kind: 'overcharge' }
  | { kind: 'cancelBuild' }
  | { kind: 'attackMove' }
  | { kind: 'guard'; mode: import('@threat-command/sim').GuardMode }
  | { kind: 'stop' }
  /** The 2050 Guard Area: drag a circle on the ground, the units patrol it. */
  | { kind: 'guardZone' }
  /** Milestone 6b. A power that takes a target starts the targeting mode (ring at `radius`); one that takes none fires at once. */
  | { kind: 'power'; power: string; target: import('./powerModel').TargetSpec; radius: number; shortcut: boolean; hack?: import('./powerModel').HackFacts }
  | { kind: 'battlePlan'; plan: BattlePlanKind }
  | { kind: 'science'; science: string }
  /** GLA milestone. A weapon-mode button (the Demo Trap's modes and Detonate, the Ranger's grenades) switches the locked slot; a fire button fires its slot, at a target when it needs one. */
  | { kind: 'switchWeapon'; slot: WeaponSlot }
  | { kind: 'fireWeapon'; slot: WeaponSlot; target: import('./powerModel').TargetSpec }
  /** Hijack, car bomb and sabotage: pick a target of the button's kind, the units walk in (`enterAndCollide`). */
  | { kind: 'enter'; enter: EnterCollideKind; target: import('./powerModel').TargetSpec }
  /** The Sneak Attack: place the ghost of `object`, the power fires at the spot (`specialPowerConstruct`). */
  | { kind: 'powerConstruct'; power: string; object: string; shortcut: boolean }
  /** The Hacker's Hack Internet: the selected hackers start hacking where they stand (no target). */
  | { kind: 'hackInternet' }
  /** The Combat Chinook's Combat Drop: a point or an object to fly to (`target`); with no target the drop is sent at once. */
  | { kind: 'combatDrop'; target: import('./powerModel').TargetSpec }
  /** FI-5f: Fray's Tow (pick a wreck), Set down (at once, where the wreck hangs) and a kit fitted where the units stand. */
  | { kind: 'towWreck' }
  | { kind: 'releaseWreck' }
  | { kind: 'fitKit'; kit: string }
  | { kind: 'none' };

/** EA `CommandButton::m_command` names (the importer's `action`) to what the client does about a click. */
export function clickFor(b: Pick<ButtonInfo, 'action' | 'object' | 'upgrade'> & Partial<Pick<ButtonInfo, 'power' | 'science' | 'weaponSlot' | 'options' | 'passenger'>>): ButtonClick {
  switch (b.action) {
    case 'unitBuild': return b.object === null ? { kind: 'none' } : { kind: 'train', template: b.object };
    case 'dozerConstruct': return b.object === null ? { kind: 'none' } : { kind: 'construct', template: b.object };
    case 'playerUpgrade':
    case 'objectUpgrade': return b.upgrade === null ? { kind: 'none' } : { kind: 'upgrade', upgrade: b.upgrade };
    case 'sell': return { kind: 'sell' };
    case 'setRallyPoint': return { kind: 'rally' };
    case 'evacuate': return { kind: 'evacuate' };
    case 'exitContainer': return b.passenger === undefined ? { kind: 'exit' } : { kind: 'exit', passenger: b.passenger };
    case 'toggleOvercharge': return { kind: 'overcharge' };
    case 'dozerConstructCancel': return { kind: 'cancelBuild' };
    case 'attackMove': return { kind: 'attackMove' };
    case 'guard': return { kind: 'guard', mode: 'normal' };
    case 'guardWithoutPursuit': return { kind: 'guard', mode: 'withoutPursuit' };
    case 'guardFlyingUnitsOnly': return { kind: 'guard', mode: 'flyingUnitsOnly' };
    case 'guardZone': return { kind: 'guardZone' };
    case 'stop': return { kind: 'stop' };
    case 'specialPower':
    case 'specialPowerFromShortcut': return powerClickFor(b.action, b.power ?? {}) ?? { kind: 'none' };
    case 'purchaseScience': return b.science == null ? { kind: 'none' } : { kind: 'science', science: b.science.id };
    case 'switchWeapon': return b.weaponSlot == null ? { kind: 'none' } : { kind: 'switchWeapon', slot: b.weaponSlot };
    case 'fireWeapon': return b.weaponSlot == null ? { kind: 'none' } : { kind: 'fireWeapon', slot: b.weaponSlot, target: targetSpecOf(b.options ?? []) };
    case 'hijackVehicle':
    case 'convertToCarBomb':
    case 'tapBuilding':
    case 'latchOnto':
    case 'sabotageBuilding': return { kind: 'enter', enter: ENTER_ACTIONS[b.action] as EnterCollideKind, target: targetSpecOf(b.options ?? []) };
    case 'specialPowerConstruct':
    case 'specialPowerConstructFromShortcut':
      return b.power?.power == null || b.object === null ? { kind: 'none' } : { kind: 'powerConstruct', power: b.power.power, object: b.object, shortcut: b.action === 'specialPowerConstructFromShortcut' };
    case 'hackInternet': return { kind: 'hackInternet' };
    case 'combatDrop': return { kind: 'combatDrop', target: targetSpecOf(b.options ?? []) };
    case 'towWreck': return { kind: 'towWreck' };
    case 'releaseWreck': return { kind: 'releaseWreck' };
    case 'fitKit': return b.upgrade === null ? { kind: 'none' } : { kind: 'fitKit', kit: b.upgrade };
    default: return { kind: 'none' };
  }
}

export interface BarCell {
  slot: number;
  /** 0-based, row 0 on top. */
  row: number;
  col: number;
  command: string;
  action: string;
  label: Label;
  /** Null: the install has no image (or no cameo) for this button; draw a placeholder tile with the label. */
  image: ImageRef | null;
  state: ButtonState;
  /** Clickable: `active` or `cantAfford` (the sim refuses the click with a reason, as the original does); a `restricted` or `queued` button and a `none` click are not. */
  enabled: boolean;
  reason: CommandRejectReason | null;
  /** 2050: with reason `needsUpgrade`, the id of the player upgrade the button waits for (the bar words it); null otherwise. */
  requires: string | null;
  /** With reason `prerequisites` or `needsUpgrade`: everything still unmet, for the tooltip to name; null when the sim listed none. */
  missing: MissingPrerequisite[] | null;
  /** 0..100 for a button whose upgrade or unit is in production. */
  progress: number | null;
  /** Units of this kind queued. */
  count: number;
  cost: number | null;
  timeSec: number | null;
  tooltip: string | null;
  click: ButtonClick;
  /** GLA milestone: a toggle in the mode the object is in (drawn lit) and the short badge a toggle wears (`FAKE`, `REAL`, `PROX`, `MAN`, `BOOM`). */
  lit: boolean;
  /** A doctrine chosen and still unpacking, or being switched to. */
  pending: boolean;
  badge: string | null;
  /** A special power the sim refuses for want of an upgrade (`needUpgrade`, refusal `prerequisites`: the 2050 hack before its uplink is bought): that upgrade's id, so the tooltip can name it. */
  needsUpgrade: string | null;
  /** FI-5f field buttons: the tooltip's own last line, the warning look (clickable; the sim refuses it here) and a price that is not money. */
  why: string | null;
  warn: boolean;
  costText: string | null;
}

/** 0-based (row, col) of a 1-based slot, or null beyond the bar (`columns` wide, 2 rows). */
export function slotPosition(slot: number, columns: number = BAR_COLUMNS): { row: number; col: number } | null {
  if (!Number.isInteger(slot) || slot < 1 || slot > columns * BAR_ROWS) return null;
  return { row: Math.floor((slot - 1) / columns), col: (slot - 1) % columns };
}

/** The bar's cells (14, or 16 when `columns` is wide), index = slot - 1, null where the command set has no button (or the sim hides it). */
export function buildGrid(buttons: readonly ButtonInfo[], book: CameoBook, columns: number = BAR_COLUMNS): (BarCell | null)[] {
  const out: (BarCell | null)[] = new Array<BarCell | null>(columns * BAR_ROWS).fill(null);
  for (const b of buttons) {
    const pos = slotPosition(b.slot, columns);
    if (pos === null || b.state === 'hidden') continue;
    const art = book.command(b.command);
    const click = clickFor(b);
    // an occupied exit slot of a container shows the passenger it lets out (ControlBar::populateInvDataCallback), not the evacuate icon
    const image = (b.passengerTemplate !== undefined ? book.object(b.passengerTemplate).button : null) ?? art.image ?? (b.object !== null ? book.object(b.object).button : b.upgrade !== null ? book.upgrade(b.upgrade) : null);
    out[b.slot - 1] = {
      slot: b.slot, row: pos.row, col: pos.col, command: b.command, action: b.action,
      label: art.label ?? parseLabel(fallbackName(b.command.replace(/^.*?Command_/, ''))),
      image, state: b.state, enabled: (b.state === 'active' || b.state === 'cantAfford') && click.kind !== 'none',
      reason: b.reason ?? null, requires: b.requires ?? null, missing: b.missing ?? null, progress: b.progress ?? null, count: b.count ?? 0, cost: b.cost, timeSec: b.timeSec, tooltip: art.tooltip, click,
      lit: b.lit === true, pending: b.pending === true, badge: b.badge ?? toggleBadge(b.command),
      needsUpgrade: b.reason === 'prerequisites' && b.action.startsWith('specialPower') ? b.requires ?? b.upgrade : null,
      why: b.why ?? null, warn: b.warn === true, costText: b.costText ?? null,
    };
  }
  return out;
}

export interface QueueCell {
  entry: number;
  kind: 'unit' | 'upgrade';
  ref: string;
  label: string;
  image: ImageRef | null;
  /** 0..100 of the front entry; waiting entries show 0. */
  percent: number;
  /** More than 1 for a batch (a China barracks Red Guard comes in pairs). */
  quantity: number;
  /** The entry in production is the first one. */
  front: boolean;
}

/** The queue row for one producer: one cell per entry, front first (every entry, whatever the producer's limit). `nameOf` is the display name of an object or upgrade id. */
export function buildQueue(queue: QueueView | undefined, book: CameoBook, nameOf: (ref: string) => string): QueueCell[] {
  if (queue === undefined) return [];
  return queue.entries.map((e: ProductionEntryView, i) => ({
    entry: e.id, kind: e.kind, ref: e.ref, label: nameOf(e.ref),
    image: e.kind === 'upgrade' ? book.upgrade(e.ref) : book.object(e.ref).button,
    percent: i === 0 ? Math.max(0, Math.min(100, e.percent)) : 0, quantity: e.quantity, front: i === 0,
  }));
}

/** The accessible name of a command button: its label and its hotkey spelled out, not the key badge's text glued on ("DepotJ"). Null when the button has no key (the name is then the label itself). */
export function buttonAriaLabel(label: { text: string; hotkey: string | null }): string | null {
  return label.hotkey === null ? null : `${label.text}, hotkey ${label.hotkey}`;
}
