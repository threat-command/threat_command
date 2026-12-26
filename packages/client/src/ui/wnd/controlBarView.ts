// Owner: WP-D (The original UI and shell). The `ControlBar.wnd` bar as view data: what each command, queue and upgrade window shows, the power meter and the general's
// experience bar, read from the existing models (`controlBarModel`, `hudModel`, `promotionModel`) and EA's draw rules. Pure: nothing here decides a game rule (decision M5-D1).
//
// EA rules [verified]:
//   * command availability (ControlBarCommand.cpp:856-875): RESTRICTED draws the cameo grey and disabled; NOT_READY in colour with the clock; CANT_AFFORD in colour multiplied by
//     0x90 (`ALWAYS_COLOR`, W3DPushButton.cpp:396); a check-like command that is on draws pushed (`Cameo_push`); a hovered enabled one `Cameo_hilited`;
//   * the build-up clock is the inverse rect clock in the scheme's `BuildUpClockColor` over the part not yet done (`GadgetButtonDrawInverseClock`, :804);
//   * the border is one pixel outside the button in the scheme colour of the command's `ButtonBorderType` (`ControlBar::setCommandBarBorder`, ControlBar.cpp:2385);
//   * the production queue replaces the portrait while the producer has anything queued (`updateContextCommand`, :737-767), the first entry carries the clock;
//   * the power meter `W3DPowerDraw` (W3DControlBar.cpp:70): a log-base-7 scale over 3 intervals (GlobalData `PowerBarBase 7`, `PowerBarIntervals 3`, `PowerBarYellowRange 5`),
//     `PowerPointG/Y/R` tiled to the production, the `PowerBarSlider` needle at the consumption;
//   * the general's bar `W3DCommandBarGenExpDraw` (:492): grows bottom-up with the skill points between the rank's floor and the next rank.
import type { UiRgbaV0, UiSchemeV0 } from '@threat-command/packs';
import type { BarCell, QueueCell } from '../controlBarModel';
import { BAR_SLOTS, QUEUE_SLOTS } from '../controlBarModel';
import { cellForKey, hotkeyOf } from '../hotkeys';
import { formatMoney } from '../hudModel';
import { readoutOf } from '../powerModel';
import type { PowerView } from '@threat-command/sim';
import { schemeColor } from './scheme';

export type BorderKind = 'build' | 'action' | 'upgrade' | 'system' | 'none';

/**
 * The border type of a command by what it does. The ruleset does not carry EA's `ButtonBorderType`; this split agrees with it for 757 of the 774 stock CommandButton.ini buttons
 * that set one [verified by count; the 17 others are 12 upgrades drawn as build, 3 powers drawn as upgrade, 1 upgrade as action, 1 weapon as build].
 */
export function borderKindOf(action: string): BorderKind {
  switch (action) {
    case 'unitBuild': case 'dozerConstruct': case 'dozerConstructCancel': return 'build';
    case 'playerUpgrade': case 'objectUpgrade': case 'purchaseScience': return 'upgrade';
    case 'sell': case 'setRallyPoint': case 'evacuate': case 'exitContainer': case 'stop': case 'guard': case 'guardWithoutPursuit': case 'guardFlyingUnitsOnly': case 'guardZone':
    case 'attackMove': case 'combatDrop': case 'executeRailedTransport': return 'system';
    case 'cancelUpgrade': case '': return 'none';
    default: return 'action';
  }
}

export function borderColor(scheme: UiSchemeV0 | null, kind: BorderKind): UiRgbaV0 | null {
  switch (kind) {
    case 'build': return schemeColor(scheme, 'buttonBorderBuild');
    case 'action': return schemeColor(scheme, 'buttonBorderAction');
    case 'upgrade': return schemeColor(scheme, 'buttonBorderUpgrade');
    case 'system': return schemeColor(scheme, 'buttonBorderSystem');
    case 'none': return null;
  }
}

/** How a cameo is drawn: in colour, grey (restricted), or dimmed to 0x90 (can't afford). */
export type CameoTone = 'color' | 'grey' | 'dim';

export interface CommandButtonView {
  /** Null: the slot is empty (EA hides the window). */
  cell: BarCell | null;
  image: string | null;
  /** The label for a placeholder tile when the install has no cameo. */
  label: string;
  tone: CameoTone;
  /** Clickable and hover-lit (EA `winEnable`). */
  enabled: boolean;
  /** Drawn pushed: a check-like command in its mode (`Cameo_push`). */
  pushed: boolean;
  /** 0..100 done, for the inverse clock; null for none. */
  clock: number | null;
  border: BorderKind;
  /** The queued count and the GLA toggle badge the HTML bar shows too. */
  count: number;
  badge: string | null;
  hotkey: string | null;
}

/** The view of command slot `index` (0-based) of the grid. */
export function commandButtonView(cell: BarCell | null | undefined): CommandButtonView {
  if (cell === null || cell === undefined) {
    return { cell: null, image: null, label: '', tone: 'color', enabled: false, pushed: false, clock: null, border: 'none', count: 0, badge: null, hotkey: null };
  }
  const tone: CameoTone = cell.state === 'restricted' ? 'grey' : cell.state === 'cantAfford' ? 'dim' : 'color';
  return {
    cell, image: null, label: cell.label.text, tone, enabled: cell.enabled, pushed: cell.lit, clock: cell.progress, border: borderKindOf(cell.action),
    count: cell.count, badge: cell.badge, hotkey: hotkeyOf(cell),
  };
}

/** What a grid power button reads its recharge from: the local player's power modules, the object the bar is showing, and the tick. */
export interface GridPowerContext { powers: readonly PowerView[]; source: number | null; tick: number }

/**
 * The 14 command windows' views, slot order. A special-power button recharging on the grid draws the inverse clock like the shortcut button does
 * (ControlBarCommand.cpp:1415-1435: `mod->isReady() == FALSE` draws `GadgetButtonDrawInverseClock` at `getPercentReady` and returns COMMAND_NOT_READY);
 * the module is the selected object's own, else the player's most advanced one.
 */
export function commandGridView(cells: readonly (BarCell | null)[], power?: GridPowerContext): CommandButtonView[] {
  return Array.from({ length: BAR_SLOTS }, (_, i) => {
    const view = commandButtonView(cells[i] ?? null);
    const click = view.cell?.click;
    if (power === undefined || click === undefined || (click.kind !== 'power' && click.kind !== 'powerConstruct')) return view;
    const mine = power.powers.filter((p) => p.power === click.power);
    const module = mine.find((p) => p.source === power.source) ?? [...mine].sort((a, b) => a.readyTick - b.readyTick)[0];
    const readout = readoutOf(module, power.tick);
    return module === undefined || readout.ready ? view : { ...view, clock: readout.percent };
  });
}

/**
 * The cell a key press clicks on this bar: the same rule as the app's dispatch (`cellForKey`, the enabled cell whose underlined letter is the key), so a disabled button never
 * answers (mutation D-3).
 */
export function hotkeyTarget(views: readonly CommandButtonView[], key: string): BarCell | null {
  return cellForKey(views.map((v) => v.cell), key);
}

export interface QueueButtonView {
  cell: QueueCell | null;
  clock: number | null;
  quantity: number;
  /** Entries queued beyond the nine windows; only the last window carries it (the badge reads `+N`). */
  overflow: number;
}

/** The nine queue windows: front first; the front one carries the clock, and the last one the count of entries that do not fit (a queue longer than nine). */
export function queueView(cells: readonly QueueCell[]): QueueButtonView[] {
  const overflow = Math.max(0, cells.length - QUEUE_SLOTS);
  return Array.from({ length: QUEUE_SLOTS }, (_, i) => {
    const c = cells[i];
    return c === undefined
      ? { cell: null, clock: null, quantity: 0, overflow: 0 }
      : { cell: c, clock: c.front ? c.percent : null, quantity: c.quantity, overflow: i === QUEUE_SLOTS - 1 ? overflow : 0 };
  });
}

/**
 * What a queue window adds to its tooltip while the player is browned out. The entry in production builds slowly then (EA `ThingTemplate::calcTimeToBuild`: the low-energy penalty), and nothing else on
 * screen says the queue is the thing that suffers; the entries waiting behind it are not being built, so they carry no note.
 */
export const LOW_POWER_QUEUE_NOTE = 'Low power: building slowly';
export function lowPowerNote(cell: Pick<QueueCell, 'front'>, brownOut: boolean | undefined): string {
  return brownOut === true && cell.front ? LOW_POWER_QUEUE_NOTE : '';
}

/** The corner badge of a queue window: `+N` for the overflow, else the batch size of a pair (a China barracks Red Guard), else none. */
export function queueBadge(v: QueueButtonView): string | null {
  return v.overflow > 0 ? `+${v.overflow}` : v.quantity > 1 ? String(v.quantity) : null;
}

/** What the right HUD shows: the production queue while anything is queued, the selection's portrait, or the scheme's logo when nothing is selected. */
export type RightHud = 'queue' | 'portrait' | 'logo';
export function rightHudOf(selected: number, queued: number): RightHud {
  if (selected === 0) return 'logo';
  return queued > 0 ? 'queue' : 'portrait';
}

/** `GUI:ControlBarMoneyDisplay` is "$ %d" in the stock CSF; `format` substitutes the number. */
export function moneyText(money: number, format: string | null = null): string {
  const n = Math.max(0, Math.trunc(money));
  return format !== null && format.includes('%d') ? format.replace('%d', String(n)) : `$ ${n}`;
}
/** The HTML HUD's money readout, kept for the tooltip. */
export const moneyTooltip = (money: number): string => formatMoney(money);

export const POWER_BAR_BASE = 7;
export const POWER_BAR_INTERVALS = 3;
export const POWER_BAR_YELLOW_RANGE = 5;

export interface PowerBarView {
  /** Pixels of the meter filled with the colour tile (the production on the log scale). */
  fill: number;
  color: 'green' | 'yellow' | 'red';
  /** Left edge of the needle, pixels from the meter's left; null when nothing is drawn (no production and no consumption). */
  needle: number | null;
}

const logN = (v: number, base: number): number => Math.log10(v) / Math.log10(base);

/** EA `W3DPowerDraw` for a meter `width` pixels wide with a needle `needleWidth` wide. */
export function powerBarView(width: number, production: number, consumption: number, needleWidth: number): PowerBarView {
  const per = width / POWER_BAR_INTERVALS;
  const color = consumption > production - POWER_BAR_YELLOW_RANGE && consumption <= production ? 'yellow' : consumption > production ? 'red' : 'green';
  const fill = production > 0 ? Math.max(0, Math.min(width, Math.trunc(logN(production, POWER_BAR_BASE) * per))) : 0;
  const forNeedle = consumption === 1 ? 1.5 : consumption;
  const range = forNeedle > 0 ? Math.trunc(logN(forNeedle, POWER_BAR_BASE) * per) : 0;
  if (fill <= 0 && range <= 0) return { fill, color, needle: null };
  let start = range >= width ? width - needleWidth : range - Math.trunc(needleWidth / 2);
  if (start <= 0) start = 0;
  return { fill, color, needle: start };
}

/**
 * The colour tiles of the power meter in its own window (`W3DPowerDraw`, W3DControlBar.cpp:201-245): as many whole tiles as fit in the filled width, then one more clipped at
 * the meter's end (EA sets the clip region to the window). Nothing is drawn outside [0, width): the meter stays in its slot on the rail.
 */
export function powerTiles(fill: number, tile: number, width: number): { x: number; width: number }[] {
  const t = Math.max(1, Math.round(tile));
  const w = Math.max(0, Math.round(width));
  const f = Math.max(0, Math.min(w, Math.trunc(fill)));
  if (f <= 0) return [];
  const pieces = Math.floor(f / t);
  const out = Array.from({ length: pieces }, (_, i) => ({ x: i * t, width: t }));
  const rest = Math.min(t, w - pieces * t);
  if (rest > 0) out.push({ x: pieces * t, width: rest });
  return out;
}

/** EA `W3DCommandBarGenExpDraw`: the filled height of the experience bar for a fraction 0..1 of the way to the next rank (none at 0). */
export function expBarHeight(height: number, fraction: number): number {
  const progress = Math.max(0, Math.min(100, Math.trunc(fraction * 100)));
  return progress <= 0 ? 0 : Math.trunc((height * progress) / 100);
}

/** The general's star: lit while purchase points wait to be spent (`BarButtonGenStarON`), else off (`ControlBar::updateGeneralStar`). */
export const generalStarOn = (purchasePoints: number): boolean => purchasePoints > 0;
