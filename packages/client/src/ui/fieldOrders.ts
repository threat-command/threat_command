// Fray's field orders as the person sees them (FI-5f UI; docs/components/wreck-tow.md, docs/components/scrap.md): the Tinker's Tow and Set down buttons under the Defensive mode, the
// kit buttons of a unit that takes kits, the Tow cursor's words, the tags over wrecks in tow, and the words for a refused tow, set-down or kit fit. Pure: the sim worker's facts in
// (apps/game/src/sim/fieldFacts.ts), bar buttons and words out.
//
// None of these buttons is in a command set: the Tinker's set is its build list and the Rattler shares `Set_Military` with every armed vehicle, so the buttons are made here from what
// the selected units carry (`wreckTow`, `scrapKits`) and go into the free slots of the bar. The verdicts are the sim's (the worker reads them from the world); this file only words them.
import type { CommandRejectReason } from '@threat-command/sim';
import type { ButtonInfo } from './controlBarModel';

/** The tow order of the selected Tinkers (the worker's `fieldFacts`). Ids are the selected own units that carry `wreckTow`. */
export interface TowFacts {
  tinkers: number[];
  /** The owner holds the grant the tow needs (the Defensive mode). */
  granted: boolean;
  /** That grant's upgrade id. */
  mode: string;
  /** Of `tinkers`, the ones with a wreck on the hitch. */
  towing: number[];
  /** Of `towing`, the ones whose wreck could not be set down where it hangs now (the sim's own clear-ground test). */
  blocked: number[];
}

/** One kit the selected units take: its scrap price, who takes it, who has it, and who stands near a place that fits kits. */
export interface KitFacts {
  kit: string;
  price: number;
  takers: number[];
  fitted: number[];
  /** Of the takers without the kit, the ones within `fitRange` of a Chop Shop or War Rig of the owner's. */
  inReach: number[];
}

/** The field-order facts of the sim worker's `ui` message (apps/game/src/sim/protocol.ts `FieldFacts`); absent when the selection holds no own unit that tows or takes kits. */
export interface FieldFacts {
  /** The person's scrap. */
  scrap: number;
  tow: TowFacts | null;
  kits: KitFacts[];
  /** The templates that fit kits and how close a unit must stand (to the edge). */
  fitAt: string[];
  fitRange: number;
}

/** A wreck in tow by one of the person's Tinkers (any, selected or not), and whether it could be set down where it hangs now. */
export interface TowMark { tinker: number; wreck: number; clear: boolean }

/** The bar's actions for these buttons (no command set names them; `clickFor` maps them). */
export const TOW_ACTION = 'towWreck';
export const SET_DOWN_ACTION = 'releaseWreck';
export const FIT_KIT_ACTION = 'fitKit';

/** The command ids of the field buttons, in the content's namespace (`u2050.`): their art is keyed by them (iconIndex.json) and a kit's words are the strings' `cmd_upgrade<kit>` rows. */
export const towCommand = (ns: string): string => `${ns}.Cmd_TowWreck`;
export const setDownCommand = (ns: string): string => `${ns}.Cmd_SetDownWreck`;
/** `u2050.Upgrade_FlakKit` is fitted by `u2050.Cmd_UpgradeFlakKit`. */
export function kitCommand(kit: string): string {
  const dot = kit.indexOf('.');
  return `${kit.slice(0, dot)}.Cmd_Upgrade${kit.slice(dot + 1).replace(/^Upgrade_/, '')}`;
}

/** Where the buttons go when the slot is free: Tow and Set down bottom right, where a unit's orders sit (Guard and Guard Area on an armed unit); kits from the first free slot. */
export const TOW_SLOT = 13;
export const SET_DOWN_SLOT = 14;
const SLOTS = 14;

/** The commands the bar's art and words need for these buttons (the 2050 book adds them to the ruleset's), from the ruleset's objects and their components. */
export function fieldCommands(objects: readonly { id: string; components?: readonly { type: string; config?: unknown }[] }[]): { id: string; action: string; object: null; upgrade: string | null }[] {
  const out = new Map<string, { id: string; action: string; object: null; upgrade: string | null }>();
  for (const o of objects) {
    const ns = o.id.slice(0, o.id.indexOf('.'));
    for (const c of o.components ?? []) {
      if (c.type === 'wreckTow') {
        out.set(towCommand(ns), { id: towCommand(ns), action: TOW_ACTION, object: null, upgrade: null });
        out.set(setDownCommand(ns), { id: setDownCommand(ns), action: SET_DOWN_ACTION, object: null, upgrade: null });
      }
      if (c.type === 'scrapKits') for (const k of (c.config as { kits?: { upgrade: string }[] } | undefined)?.kits ?? []) out.set(kitCommand(k.upgrade), { id: kitCommand(k.upgrade), action: FIT_KIT_ACTION, object: null, upgrade: k.upgrade });
    }
  }
  return [...out.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** A field button: a bar button with its own words (`why`: the tooltip's last line; `warn`: drawn with the warning edge and `badge`, still clickable so the sim can refuse it). */
export type FieldButton = ButtonInfo;

/** "1 of 3". */
const ofWord = (n: number, total: number): string => `${n} of ${total}`;

/** The words of a place that fits kits, from the names of `fitAt` ("Chop Shop or War Rig"). */
export function fitPlaceWords(fitAt: readonly string[], nameOf: (id: string) => string): string {
  const names = fitAt.map(nameOf);
  return names.length <= 1 ? (names[0] ?? 'a fitting place') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

/**
 * The field buttons for the selection, each in a slot the command set leaves free (`taken`): Tow and Set down for Tinkers under the mode that tows, one button per kit the selected units
 * take. A Tinker without the mode has no Tow button (the mode is chosen at the start and never comes later); Set down shows only while a selected Tinker has a wreck on the hitch.
 */
export function fieldButtons(f: FieldFacts | undefined, ns: string, taken: ReadonlySet<number>, nameOf: (id: string) => string): FieldButton[] {
  if (f === undefined) return [];
  const used = new Set(taken);
  const out: FieldButton[] = [];
  const slotFor = (want: number | null): number | null => {
    if (want !== null && !used.has(want)) { used.add(want); return want; }
    for (let s = 1; s <= SLOTS; s++) if (!used.has(s)) { used.add(s); return s; }
    return null;
  };
  const base = (slot: number, command: string, action: string, upgrade: string | null): FieldButton => ({ slot, command, action, state: 'active', object: null, upgrade, cost: null, timeSec: null });
  const tow = f.tow;
  if (tow !== null && tow.granted && tow.tinkers.length > 0) {
    const free = tow.tinkers.length - tow.towing.length;
    const slot = slotFor(TOW_SLOT);
    if (slot !== null) {
      const b = base(slot, towCommand(ns), TOW_ACTION, null);
      if (free === 0) out.push({ ...b, state: 'restricted', reason: 'busy', why: tow.towing.length === 1 ? 'Already towing a wreck. Set it down first.' : 'Every selected Tinker is towing. Set the wrecks down first.' });
      else out.push(tow.towing.length > 0 ? { ...b, why: `${ofWord(free, tow.tinkers.length)} selected Tinkers are free to tow.` } : b);
    }
    if (tow.towing.length > 0) {
      const down = slotFor(SET_DOWN_SLOT);
      if (down !== null) {
        const b = base(down, setDownCommand(ns), SET_DOWN_ACTION, null);
        const blocked = tow.blocked.length;
        if (blocked === 0) out.push({ ...b, lit: true });
        else if (blocked === tow.towing.length) out.push({ ...b, warn: true, badge: 'NO ROOM', why: 'No room here: something is in the way. Move to open ground to set it down.' });
        else out.push({ ...b, lit: true, warn: true, badge: 'NO ROOM', why: `${ofWord(blocked, tow.towing.length)} wrecks have no room here and stay in tow.` });
      }
    }
  }
  const place = fitPlaceWords(f.fitAt, nameOf);
  for (const k of f.kits) {
    const slot = slotFor(null);
    if (slot === null) break;
    const b: FieldButton = { ...base(slot, kitCommand(k.kit), FIT_KIT_ACTION, k.kit), costText: `${k.price} scrap` };
    const unfitted = k.takers.length - k.fitted.length;
    if (unfitted <= 0) { out.push({ ...b, state: 'restricted', reason: 'alreadyOwned', why: k.takers.length === 1 ? 'Already fitted.' : 'Every selected unit that takes it has it.' }); continue; }
    if (f.scrap < k.price) { out.push({ ...b, state: 'cantAfford', reason: 'cannotAfford', why: `Needs ${k.price} scrap. You have ${f.scrap}.` }); continue; }
    if (k.inReach.length === 0) { out.push({ ...b, warn: true, badge: 'TOO FAR', why: `Too far from your ${place}. Kits are fitted within ${f.fitRange} of one.` }); continue; }
    const each = unfitted > 1 ? `${k.price} scrap each. ` : '';
    if (k.inReach.length < unfitted) { out.push({ ...b, why: `${each}${ofWord(k.inReach.length, unfitted)} are near enough to your ${place}; the rest are too far.` }); continue; }
    out.push(each === '' ? b : { ...b, why: each.trim() });
  }
  return out;
}

/** The tag over a wreck in tow: the person's faction light while it could be set down there, the warning red where it could not. (`TapUi` draws it: `mine` / `marked`.) */
export function towTags(marks: readonly TowMark[] | undefined): { building: number; kind: 'mine' | 'marked'; label: string; title: string }[] {
  return (marks ?? []).map((m) => (m.clear
    ? { building: m.wreck, kind: 'mine' as const, label: 'In tow', title: 'Wreck in tow. Set down puts it here.' }
    : { building: m.wreck, kind: 'marked' as const, label: 'No room', title: 'Something is in the way: the wreck cannot be set down here.' }));
}

/** The Tow cursor's words over an object, from the worker's verdict (null: a free wreck this Tinker can take). */
export function towCursorText(verdict: string | null): string {
  switch (verdict) {
    case null: return 'Tow wreck';
    case 'prerequisites': return 'Tow: needs Defensive mode';
    case 'busy': return 'Tow: set the one in tow down first';
    default: return 'Tow: pick a wreck not in tow';
  }
}

/** The notice for a refused tow, set-down or kit fit (the sim's `commandRejected`), or null for any other command. `place` is the fitting places in words ("Chop Shop or War Rig"). */
export function fieldRefusal(commandType: string, reason: CommandRejectReason, place: string): string | null {
  switch (commandType) {
    case 'releaseWreck':
      return reason === 'illegalLocation' ? 'No room to set the wreck down here. Move the Tinker to open ground and try again.' : null;
    case 'fitKit':
      return reason === 'invalidTarget' ? `Too far to fit a kit. Move within range of your ${place}.` : null;
    case 'towWreck':
      if (reason === 'prerequisites') return 'Towing wrecks needs the Defensive mode.';
      if (reason === 'busy') return 'That Tinker already has a wreck in tow. Set it down first.';
      if (reason === 'invalidTarget') return 'That wreck is gone or already in tow.';
      return null;
    default:
      return null;
  }
}
