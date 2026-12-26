// The control bar (plan 6.12 step 3, decision S2: our own layout after Zero Hour's, with its real cameos). Plain DOM over the canvas.
// Left to right: power bar and radar panel, the portrait and facts of the selection, and the command area: the production queue
// row (up to 9 entries, click to cancel) above the 7 x 2 button grid. Everything shown comes from the sim's answers (`UiState`) and the
// snapshot's player block; the bar decides nothing (decision M5-D1).
import { ammoLine, type AmmoFacts } from '@threat-command/client/ui/ammoModel';
import { healthText } from './healthText';
import { barColumnsFor, buttonAriaLabel, buildGrid, buildQueue, BAR_COLUMNS, BAR_ROWS, QUEUE_SLOTS } from '@threat-command/client/ui/controlBarModel';
import { assignCardKeys } from '@threat-command/client/ui/cardKeys';
import { LOW_POWER_QUEUE_NOTE } from '@threat-command/client/ui/wnd/controlBarView';
import type { BarCell, ButtonClick, QueueCell } from '@threat-command/client/ui/controlBarModel';
import type { CameoBook } from '@threat-command/client/ui/cameoBook';
import type { ImageRef } from '@threat-command/client/ui/atlas';
import { powerReadout, radarLabel, radarPanelState } from '@threat-command/client/ui/hudModel';
import type { CommandRejectReason, MissingPrerequisite, PlayerBlock } from '@threat-command/sim';
import type { UiState } from '../sim/protocol';
import type { HeatReadout } from '@threat-command/client/ui/heatModel';
import type { StealthLine } from '@threat-command/client/ui/stealthModel';
import type { CameoImages } from './cameoImages';
import { delegateClick } from './delegatedClick';
import { activeContentSet, hasActiveContentSet } from '@threat-command/client/content/contentSet';

export interface ControlBarHandlers {
  onButton(cell: BarCell): void;
  onCancelQueue(producer: number, entry: number): void;
  /** A click on a dimmed button: the app says why it cannot be used (`refusalText`), as it does for the button's hotkey. */
  onRefused?(cell: BarCell): void;
}

/** What the portrait panel shows besides the sim's inspection: names and the object's template. */
export interface SelectionFacts {
  count: number;
  /** Template id of the first selected object, its display name, and how many of each template are selected. */
  template: string | null;
  name: string;
  breakdown: [string, number][];
  /** GLA milestone: extra lines of the selected object's facts (a Combat Bike's rider, a Battle Bus in its second life). */
  extra?: string[];
  /** The selected object is not the player's (a click picked it to be looked at): how it stands to the player, for a line under its name. */
  stance?: 'Enemy' | 'Ally' | 'Neutral';
  /** 2050 Argent: whether the Mesh reaches the selection (`meshLine`), for a line with a lamp under the health. */
  mesh?: { text: string; on: boolean };
  /**
   * 2050 map structures (objectives O11, `objectiveInfoLines`): who holds it, with a swatch in the holder's colour (null: nobody, an open swatch), and what it does. A structure that
   * cannot be destroyed shows no health.
   */
  objective?: { holder: string; color: string | null; does: string; claim?: { text: string; color: string; fraction: number } };
}

export const REASON_TEXT: Readonly<Partial<Record<CommandRejectReason, string>>> = {
  cannotAfford: 'Not enough money',
  prerequisites: 'A required building or upgrade is missing',
  queueFull: 'The queue is full',
  maxSimultaneous: 'You have as many as you may',
  alreadyOwned: 'Already researched',
  alreadyQueued: 'Already being researched',
  underpowered: 'Needs power',
  illegalLocation: 'Cannot be placed there',
  notInCommandSet: 'Not available here',
  notBuildable: 'Cannot be built',
  busy: 'Busy',
  invalidTarget: 'Invalid target',
  targetNotVisible: 'Hidden by a base shield',
  notReady: 'Recharging',
  full: 'Full',
  noParking: 'The airfield is full',
  tunnelFull: 'Every tunnel is full',
  notUnmanned: 'That vehicle still has its pilot',
  needsUpgrade: 'Requires an upgrade',
  excluded: 'You took the other card',
};

/** The text for a refused command. A full queue names the limit that applied (the game's build queue size or the producer's own), not a fixed nine. A refusal for prerequisites names each one still unmet (`missingText`). */
export function reasonText(reason: CommandRejectReason, queueLimit?: number, requires?: string | null, missing?: readonly MissingPrerequisite[] | null, nameOf?: (ref: string) => string): string | undefined {
  if ((reason === 'prerequisites' || reason === 'needsUpgrade') && missing != null && missing.length > 0) return missingText(missing, nameOf);
  if (reason === 'needsUpgrade' && requires != null) return `Requires ${upgradeName(requires)}`;
  return reason === 'queueFull' && queueLimit !== undefined ? `The queue is full (${queueLimit} entries)` : REASON_TEXT[reason];
}

/** The words for a refusal the bar has none of its own for (the same fallback as a promotion card's, `powerUi.ts`). */
export const NOT_AVAILABLE_TEXT = 'Not available now';

/**
 * Why a dimmed button cannot be used, in one short line: the reason its tooltip ends with, and what a press of it (the mouse or its hotkey) says on the HUD's message
 * line. A field button's own line; the upgrade a power waits for ("Needs Mesh Uplink"); an empty building's Evacuate; else the sim's refusal in `reasonText`'s words
 * ("The queue is full (9 entries)", "Already researched", "Requires Ops Center", "Not enough money"); a refusal with no words of its own reads `NOT_AVAILABLE_TEXT`.
 */
export function refusalText(c: BarCell, queueLimit: number | undefined, nameOf: (ref: string) => string): string {
  if (c.why !== null) return c.why;
  if (c.needsUpgrade !== null) return `Needs ${nameOf(c.needsUpgrade)}`;
  if (c.click.kind === 'evacuate' && c.reason === 'invalidTarget') return 'No one is inside';
  if (c.reason !== null) return reasonText(c.reason, queueLimit, c.requires, c.missing, nameOf) ?? NOT_AVAILABLE_TEXT;
  return c.click.kind === 'none' ? 'Not in this milestone' : NOT_AVAILABLE_TEXT;
}

/**
 * What a locked button waits for, "Requires Vigil promotion (Rank 1) · Ops Center": a science is a general's promotion (with the rank it needs when the sim knew it), an object group its
 * building or unit names joined by "or", an upgrade as `upgradeName` words it. Only what is unmet is listed. `nameOf` is the display name of an object or science id.
 */
export function missingText(missing: readonly MissingPrerequisite[], nameOf: (ref: string) => string = (ref) => ref.replace(/^[a-z0-9]+\./i, '')): string {
  const science = (id: string): string => nameOf(id).replace(/^Science[_ ]/i, '').replace(/_/g, ' ');
  const parts = missing.map((m) => (m.kind === 'science' ? `${science(m.id)} promotion${m.rank !== undefined ? ` (Rank ${m.rank})` : ''}` : m.kind === 'objects' ? m.ids.map(nameOf).join(' or ') : upgradeName(m.id)));
  return `Requires ${parts.join(' · ')}`;
}

/** How the bar names the player upgrade a unit waits for: a skirmish mode by its setup label ("Aggressive mode"), any other upgrade by its id's last word group ("Upgrade_FooBar" -> "Foo Bar"). */
export function upgradeName(id: string): string {
  if (hasActiveContentSet()) {
    const mode = activeContentSet().modes.find((m) => m.upgrade === id);
    if (mode !== undefined) return `${mode.label} mode`;
  }
  return id.replace(/^.*\./, '').replace(/^Upgrade_/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  e.append(...kids);
  return e;
}

export class ControlBar {
  readonly root: HTMLElement;
  private readonly powerFill = el('div', 'cb-power-fill');
  private readonly powerMark = el('div', 'cb-power-mark');
  private readonly powerText = el('div', 'cb-power-text', '0/0');
  private readonly radarCanvas = el('canvas', 'cb-radar-canvas');
  private readonly radarLabel = el('div', 'cb-radar-label', 'RADAR OFFLINE');
  private readonly radar = el('div', 'cb-radar');
  private readonly portrait = el('div', 'cb-portrait');
  private readonly facts = el('div', 'cb-facts');
  private readonly queueRow = el('div', 'cb-queue');
  private readonly grid = el('div', 'cb-grid');
  /** The guided first game's marks (ui/theme2050/firstGame): the commands whose buttons wear `cb-btn--coach`. Empty in every other game. */
  private coachCommands: ReadonlySet<string> = new Set();
  private readonly tip = el('div', 'cb-tip');
  /** Kiln's heat (2050): the block under a single selection's health, and the overheat count of a group. Kept across `setUi` and painted every frame by `setHeat`. */
  private readonly heat = el('div', 'cb-heat');
  private readonly heatValue = el('b', 'cb-heat-value');
  private readonly heatNote = el('span', 'cb-heat-note');
  private readonly heatTag = el('span', 'cb-heat-tag', 'Coolant');
  private readonly heatFill = el('i', 'cb-heat-fill');
  private readonly heatTicks = el('span', 'cb-heat-ticks');
  private readonly heatResume = el('s', 'cb-heat-resume');
  private readonly heatGroup = el('div', 'cb-line cb-warn cb-heat-group');
  private heatKey = '';
  /** 2050: whether the selected stealth units are hidden from the enemy right now (an outline tag and a sentence). Kept across `setUi` and painted every frame by `setStealth`. */
  private readonly stealth = el('div', 'cb-line cb-stealth');
  private readonly stealthTag = el('span', 'cb-stealth-tag');
  private readonly stealthText = el('span', 'cb-stealth-text');
  private stealthKey = '';
  private book: CameoBook | null = null;
  private images: CameoImages | null = null;
  private nameOf: (ref: string) => string = (ref) => ref;
  /** The cells last drawn, for tests and QA hooks. */
  cells: (BarCell | null)[] = [];
  queueCells: QueueCell[] = [];
  /** The local player is browned out: the queue's front entry builds slowly and its tooltip says so. */
  private lowPower = false;
  private queueProducer = -1;
  /** The selected producer's queue limit (`QueueView.maxEntries`), for the "queue is full" tip. */
  private queueMax: number | undefined;
  /** WP-4F: each command button also carries its name and its key letter (the 2050 theme prints them on the tile); off for the other UIs, which draw neither. */
  showNames = false;
  /** WP-4F: a line under a single selection's name (the 2050 theme's role line, "Main battle tank"); null draws none. */
  subtitleOf: ((template: string) => string | null) | null = null;
  /** WP-4F: what a theme adds to a button's tooltip: the role line and what it is strong and weak against (the 2050 strings); null adds nothing. */
  tipFacts: ((cell: BarCell) => { role: string | null; strong: string | null; weak: string | null } | null) | null = null;
  /** 2050 (K2): every command set gets automatic button hotkeys, and the tooltip names them. `reserved` is the keys the keymap answers; null keeps the labels' own `&` hotkeys. */
  cardKeys: { reserved: () => ReadonlySet<string> } | null = null;

  constructor(parent: HTMLElement, private readonly h: ControlBarHandlers) {
    this.radarCanvas.width = 150;
    this.radarCanvas.height = 150;
    this.radarCanvas.id = 'minimap';
    this.radar.append(this.radarCanvas, this.radarLabel);
    const power = el('div', 'cb-power', el('div', 'cb-power-track', this.powerFill, this.powerMark), this.powerText);
    const left = el('div', 'cb-left', power, this.radar);
    const mid = el('div', 'cb-mid', this.portrait, this.facts);
    const right = el('div', 'cb-right', this.queueRow, this.grid);
    this.grid.style.setProperty('--cols', String(BAR_COLUMNS));
    this.root = el('footer', 'controlbar', left, mid, right, this.tip);
    this.root.id = 'controlbar';
    this.queueRow.id = 'cb-queue';
    this.grid.id = 'cb-grid';
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    // Clicks are taken on the containers, not on the buttons: the buttons are rebuilt on every answer of the sim (see delegatedClick.ts).
    const keyed = (attr: 'slot' | 'entry') => (t: unknown): string | null => (t instanceof Element ? (t.closest<HTMLElement>(`[data-${attr}]`)?.dataset[attr] ?? null) : null);
    delegateClick(this.grid, keyed('slot'), (slot) => this.press(slot));
    delegateClick(this.queueRow, keyed('entry'), (entry) => { if (this.queueProducer >= 0) this.h.onCancelQueue(this.queueProducer, Number(entry)); });
    this.heat.append(el('div', 'cb-heat-head', el('span', 'cb-heat-label', 'Heat'), this.heatValue, this.heatNote, this.heatTag), el('div', 'cb-heat-bar', this.heatFill, this.heatTicks, this.heatResume));
    this.heat.hidden = true;
    this.heatGroup.hidden = true;
    this.stealth.append(this.stealthTag, this.stealthText);
    this.stealth.hidden = true;
    parent.append(this.root);
    this.setUi(null, { count: 0, template: null, name: '', breakdown: [] });
  }

  /** A click on the button in `slot` (the grid's delegated click): an enabled button does its command; a dimmed one pins its tooltip and is refused with its reason. */
  press(slot: string): void {
    const c = this.cells.find((x) => x !== null && String(x.slot) === slot) ?? null;
    if (c === null) return;
    if (c.enabled) { this.h.onButton(c); return; }
    this.showTip(c, this.grid.querySelector<HTMLElement>(`[data-slot="${slot}"]`) ?? this.grid, true);
    this.h.onRefused?.(c);
  }

  /** Why a dimmed button cannot be used, with this bar's queue limit and names (`refusalText`). */
  refusal(c: BarCell): string { return refusalText(c, this.queueMax, this.nameOf); }

  setArt(book: CameoBook | null, images: CameoImages | null, nameOf: (ref: string) => string): void {
    this.book = book;
    this.images = images;
    this.nameOf = nameOf;
  }

  /** The tile for an image: its cameo, or a placeholder with the label when the install has none (the pack rule). */
  private tile(ref: ImageRef | null, label: string, cls: string): HTMLElement {
    const box = el('div', cls);
    if (ref !== null && this.images !== null) box.append(this.images.canvas(ref));
    else box.append(el('div', 'cb-ph', label));
    return box;
  }

  // ── readouts ───────────────────────────────────────────────────────────────────────────────────────────────────────────

  setPlayer(p: PlayerBlock | undefined): void {
    if (p === undefined) return;
    const r = powerReadout(p);
    this.lowPower = r.state === 'brownOut';
    this.powerFill.style.height = `${Math.round(r.fill * 100)}%`;
    this.powerMark.style.bottom = `${Math.round(r.productionMark * 100)}%`;
    this.powerText.textContent = r.text;
    const power = this.powerText.parentElement; // a tiered brown-out (the Null Directive) names its tier on the gauge's tooltip
    if (power !== null) { power.title = r.tierNote; power.dataset.tier = String(r.tier); }
    this.root.classList.toggle('brownout', r.state === 'brownOut');
    const on = radarPanelState(p) === 'on';
    this.radar.classList.toggle('on', on);
    this.radarLabel.textContent = radarLabel(p);
  }

  /** GLA milestone: a side with no energy object has no power meter (the bar keeps its radar panel). */
  setPowerMeter(visible: boolean): void {
    this.root.classList.toggle('no-power', !visible);
  }

  /** The canvas the minimap paints on, and whether the radar is on (Milestone 6: the minimap replaces the dot panel). */
  get radarCanvasEl(): HTMLCanvasElement { return this.radarCanvas; }
  get radarOn(): boolean { return this.radar.classList.contains('on'); }

  /** The old dot panel (Milestone 5), kept for tests: one dot per object, drawn only while the radar is on. */
  drawRadar(dots: readonly { x: number; y: number; kind: 'own' | 'enemy' | 'neutral' }[], world: { width: number; height: number }): void {
    const ctx = this.radarCanvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 150, 150);
    if (!this.radar.classList.contains('on') || world.width <= 0 || world.height <= 0) return;
    const s = Math.min(150 / world.width, 150 / world.height);
    for (const d of dots) {
      ctx.fillStyle = d.kind === 'own' ? '#58a8ff' : d.kind === 'enemy' ? '#ff5a4a' : '#9aa49a';
      ctx.fillRect(d.x * s - 1, 150 - d.y * s - 1, d.kind === 'neutral' ? 2 : 3, d.kind === 'neutral' ? 2 : 3);
    }
  }

  // ── selection, portrait, buttons, queue ─────────────────────────────────────────────────────────────────────────────

  /** The commands the guided first game marks. The grid is rebuilt on every `setUi`, which marks its buttons as it draws them; setting this also marks (or clears) the buttons already drawn. */
  get coach(): ReadonlySet<string> { return this.coachCommands; }
  set coach(commands: ReadonlySet<string>) {
    this.coachCommands = commands;
    for (const b of this.grid.children) { const c = (b as HTMLElement).dataset.command; if (c !== undefined) b.classList.toggle('cb-btn--coach', commands.has(c)); }
  }

  setUi(ui: UiState | null, facts: SelectionFacts): void {
    this.renderPortrait(ui?.inspect[0] ?? null, facts, ui?.inspect.flatMap((v) => (v.ammo === undefined ? [] : [v.ammo])) ?? []);
    const buttons = ui?.buttons ?? [];
    // a headquarters (a button past slot 14) is 8 wide; every other selection keeps the 7 x 2 grid
    const columns = barColumnsFor(buttons);
    this.grid.style.setProperty('--cols', String(columns));
    this.grid.dataset.cols = String(columns);
    const grid = this.book ? buildGrid(buttons, this.book, columns) : new Array<BarCell | null>(columns * BAR_ROWS).fill(null);
    this.cells = this.cardKeys === null ? grid : assignCardKeys(grid, this.cardKeys.reserved());
    this.grid.replaceChildren(...this.cells.map((c, i) => (c === null ? el('div', 'cb-btn empty') : this.button(c, i))));
    const queue = ui?.queues[0];
    this.queueMax = queue?.maxEntries;
    this.queueCells = this.book ? buildQueue(queue, this.book, this.nameOf) : [];
    this.renderQueue(queue?.producer ?? -1);
    this.hideTip();
  }

  /** A match starts or ends: nothing is selected, so no card, buttons, queue, heat or stealth line of the last match stays (the sim's `ready` drops its UiState without telling the bar). */
  clear(): void {
    this.setUi(null, { count: 0, template: null, name: '', breakdown: [] });
    this.setHeat(null, null);
    this.setStealth(null);
  }

  private renderPortrait(info: UiState['inspect'][number] | null, f: SelectionFacts, loads: AmmoFacts[]): void {
    const art = f.template !== null && this.book !== null ? this.book.object(f.template).portrait : null;
    this.portrait.replaceChildren(f.count === 0 ? el('div', 'cb-portrait-empty') : this.tile(art, f.name, 'cb-portrait-img'));
    const lines: (Node | string)[] = [];
    if (f.count === 0) lines.push(el('div', 'cb-name', 'Nothing selected'));
    else {
      lines.push(el('div', 'cb-name', f.count > 1 ? `${f.count} selected` : f.name));
      if (f.stance !== undefined) lines.push(el('div', `cb-stance cb-stance-${f.stance.toLowerCase()}`, f.stance));
      const sub = f.count === 1 && f.template !== null ? (this.subtitleOf?.(f.template) ?? null) : null;
      if (sub !== null) lines.push(el('div', 'cb-role', sub));
      if (f.count > 1) for (const [t, n] of f.breakdown) lines.push(el('div', 'cb-line', `${n} x ${t}`));
    }
    if (f.count === 1 && f.objective !== undefined) {
      const sw = el('i', 'cb-holder-swatch');
      if (f.objective.color !== null) sw.style.setProperty('--holder', f.objective.color);
      else sw.classList.add('none');
      lines.push(el('div', 'cb-line cb-holder', sw, f.objective.holder));
      const claim = f.objective.claim;
      if (claim !== undefined) {
        // a Levy's hold-to-claim in progress: a line and a thin bar in the claimer's colour
        const bar = el('i', 'cb-claim-bar');
        bar.style.setProperty('--claimer', claim.color);
        bar.style.setProperty('--done', `${Math.round(claim.fraction * 100)}%`);
        lines.push(el('div', 'cb-line cb-claim', claim.text, bar));
      }
      lines.push(el('div', 'cb-line cb-objective', f.objective.does));
    }
    if (info !== null && f.count > 0 && !(f.count === 1 && f.objective !== undefined)) {
      const frac = info.maxHealth > 0 ? Math.max(0, Math.min(1, info.health / info.maxHealth)) : 0;
      const bar = el('div', 'cb-health', el('div', frac < 0.35 ? 'cb-health-fill hurt' : 'cb-health-fill'));
      (bar.firstElementChild as HTMLElement).style.width = `${Math.round(frac * 100)}%`;
      const health = el('div', 'cb-line', healthText(info.health, info.maxHealth));
      if (f.count === 1 && info.kills !== undefined) health.append(' ', el('strong', 'cb-kills', `Kills ${info.kills}`));
      lines.push(bar, health);
      if (info.construction >= 0 && info.construction < 100) lines.push(el('div', 'cb-line cb-warn', `Under construction ${Math.round(info.construction)}%`));
      else if (info.construction < -1) lines.push(el('div', 'cb-line cb-warn', 'Being sold'));
      if (info.boxes > 0) lines.push(el('div', 'cb-line', `Carrying ${info.boxes} supply boxes`));
      if (info.passengers.length > 0) lines.push(el('div', 'cb-line', `${info.passengers.length} passengers`));
      if (info.rally !== null) lines.push(el('div', 'cb-line', `Rally point ${Math.round(info.rally.x)}, ${Math.round(info.rally.y)}`));
      if (info.parking !== undefined) {
        const p = info.parking;
        // 2050 airfield: the aircraft it holds against its capacity, its service pads, and how many wait for one
        lines.push(el('div', 'cb-line', p.capacity === null ? `Aircraft ${p.assigned} · pads ${p.occupied} / ${p.pads}` : `Aircraft ${p.assigned} / ${p.capacity} · pads ${p.occupied} / ${p.pads}`));
        const waiting = p.waitingService + p.waitingPark;
        if (waiting > 0) lines.push(el('div', 'cb-line cb-warn', `Waiting for a pad: ${waiting}${p.waitingService > 0 ? ` (${p.waitingService} for service)` : ''}`));
      }
      const ammo = ammoLine(loads);
      if (ammo !== null) lines.push(el('div', `cb-line${ammo.warn ? ' cb-warn' : ''}`, ammo.text));
      if (info.waiting !== undefined) {
        // 2050: a selected waiting aircraft's own class and place in its field's line
        const w = info.waiting;
        lines.push(el('div', 'cb-line cb-warn', `${w.state === 'service' ? 'Waiting for repair or rearm' : 'Waiting for a pad'} · ${w.position} of ${w.total} in line`));
      }
      if (info.disabled.length > 0) lines.push(el('div', 'cb-line cb-warn', `Disabled: ${info.disabled.join(', ')}`));
    }
    // 2050: the heat block sits under the health (painted every frame by setHeat), and the Mesh line under that
    if (f.count > 0) lines.push(this.heat, this.heatGroup, this.stealth);
    if (f.count > 0 && f.mesh !== undefined) lines.push(el('div', `cb-line cb-mesh${f.mesh.on ? ' on' : ''}`, f.mesh.text));
    if (f.count > 0) for (const line of f.extra ?? []) lines.push(el('div', 'cb-line cb-gla', line));
    this.facts.replaceChildren(...lines);
  }

  /**
   * 2050 Kiln: the heat of a single selected heat unit (`heatReadout`), or for a group the line that counts its overheated units (`heatGroupLine`); null and null hide both. Called
   * every frame: the heat moves with each shot. The DOM is touched only when what it shows changed.
   */
  setHeat(r: HeatReadout | null, group: string | null): void {
    const key = r === null ? `-|${group}` : `${r.value}|${r.tone}|${r.note}|${r.coolant}|${r.resume}|${r.ticks.join(',')}|${group}`;
    if (key === this.heatKey) return;
    this.heatKey = key;
    this.heatGroup.hidden = group === null;
    this.heatGroup.textContent = group ?? '';
    this.heat.hidden = r === null;
    if (r === null) return;
    this.heat.dataset.tone = r.tone;
    this.heat.title = r.title;
    this.heatValue.textContent = r.over ? 'Overheated' : r.value;
    this.heatNote.textContent = r.note;
    this.heatNote.hidden = r.note === '';
    this.heatTag.hidden = !r.coolant;
    this.heatFill.style.width = `${Math.round(r.fill * 1000) / 10}%`;
    const ticks = r.ticks.map((t) => { const s = el('s', 'cb-heat-tick'); s.style.left = `${Math.round(t * 1000) / 10}%`; return s; });
    this.heatTicks.replaceChildren(...ticks);
    this.heatResume.hidden = r.resume === null;
    if (r.resume !== null) this.heatResume.style.left = `${Math.round(r.resume * 1000) / 10}%`;
  }

  /** 2050: the stealth line (`stealthLine`), or null to hide it. Called every frame: a unit hides and shows as it stops and moves. The DOM is touched only when the line changed. */
  setStealth(line: StealthLine | null): void {
    const key = line === null ? '-' : `${line.tone}|${line.tag}|${line.text}`;
    if (key === this.stealthKey) return;
    this.stealthKey = key;
    this.stealth.hidden = line === null;
    if (line === null) return;
    this.stealth.dataset.tone = line.tone;
    this.stealthTag.textContent = line.tag;
    this.stealthText.textContent = line.text;
  }

  private button(c: BarCell, index: number): HTMLElement {
    const b = el('button', `cb-btn state-${c.state}${c.lit ? ' lit' : ''}${c.pending ? ' pending' : ''}${c.warn ? ' warn' : ''}${this.coachCommands.has(c.command) ? ' cb-btn--coach' : ''}`) as HTMLButtonElement;
    b.type = 'button';
    b.dataset.slot = String(c.slot);
    b.dataset.command = c.command;
    b.append(this.tile(c.image, c.label.text, 'cb-btn-art'));
    if (this.showNames) {
      const t = c.label.text, at = c.label.hotkeyIndex;
      b.append(el('div', 'cb-btn-name', ...(at >= 0 ? [t.slice(0, at), el('u', '', t.charAt(at)), t.slice(at + 1)] : [t])));
      // the badge shows the key whether it is in the name (underlined) or a fallback (K2, not in the name)
      if (c.label.hotkey !== null) {
        const badge = el('div', 'cb-btn-key', c.label.hotkey);
        badge.setAttribute('aria-hidden', 'true');
        b.append(badge);
        // the accessible name is the label and the key spelled out, not the two glued together ("DepotJ")
        b.setAttribute('aria-label', buttonAriaLabel(c.label) as string);
      }
    }
    if (c.progress !== null) {
      const sweep = el('div', 'cb-sweep');
      sweep.style.background = `conic-gradient(transparent ${Math.round(c.progress * 3.6)}deg, rgba(0,0,0,0.62) 0)`;
      b.append(sweep);
    }
    if (c.count > 0) b.append(el('div', 'cb-count', String(c.count)));
    if (c.badge !== null) b.append(el('div', 'cb-badge', c.badge));
    if (c.state === 'cantAfford') b.append(el('div', 'cb-cost', c.costText ?? (c.cost !== null ? `$${c.cost}` : '!')));
    b.addEventListener('mouseenter', () => this.showTip(c, b, false));
    b.addEventListener('mouseleave', () => this.hideTip());
    void index;
    return b;
  }

  private renderQueue(producer: number): void {
    this.queueProducer = producer;
    const slots: HTMLElement[] = [];
    // nine slots as in the original; a longer queue (a game with a bigger build queue size) lists every entry, the cells narrowing to fit the row
    const shown = Math.max(QUEUE_SLOTS, this.queueCells.length);
    this.queueRow.style.setProperty('--q', String(shown));
    this.queueRow.dataset.count = String(this.queueCells.length);
    if (this.queueMax !== undefined) this.queueRow.dataset.max = String(this.queueMax); else delete this.queueRow.dataset.max;
    for (let i = 0; i < shown; i++) {
      const q = this.queueCells[i];
      if (q === undefined) { slots.push(el('div', 'cb-q empty')); continue; }
      const cell = el('button', q.front ? 'cb-q front' : 'cb-q') as HTMLButtonElement;
      cell.type = 'button';
      cell.title = `${q.label}${q.quantity > 1 ? ` x${q.quantity}` : ''}: click to cancel (${i + 1} of ${this.queueCells.length}${this.queueMax === undefined ? '' : `, room for ${this.queueMax}`})${q.front && this.lowPower ? `. ${LOW_POWER_QUEUE_NOTE}` : ''}`;
      cell.dataset.entry = String(q.entry);
      cell.append(this.tile(q.image, q.label, 'cb-q-art'));
      if (q.front) {
        const sweep = el('div', 'cb-sweep');
        sweep.style.background = `conic-gradient(transparent ${Math.round(q.percent * 3.6)}deg, rgba(0,0,0,0.62) 0)`;
        cell.append(sweep, el('div', 'cb-pct', `${Math.round(q.percent)}%`));
      }
      if (q.quantity > 1) cell.append(el('div', 'cb-count', String(q.quantity)));
      slots.push(cell);
    }
    this.queueRow.replaceChildren(...slots);
  }

  // ── tooltip ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

  private showTip(c: BarCell, anchor: HTMLElement, clicked: boolean): void {
    const facts: string[] = [];
    if (c.costText !== null) facts.push(c.costText);
    else if (c.cost !== null) facts.push(`$${c.cost}`);
    if (c.timeSec !== null && c.timeSec > 0) facts.push(`${c.timeSec} s`);
    // a field button (FI-5f) words its own line, and says it while still clickable: `warn` (the sim will refuse it where the unit stands) or a note ("80 scrap each")
    // a dimmed button ends with the words a press of it says on the HUD (`refusalText`)
    const why = c.state !== 'active' || c.why !== null ? this.refusal(c) : c.click.kind === 'none' ? 'Not in this milestone' : undefined;
    const label = el('div', 'cb-tip-label');
    const t = c.label.text;
    if (c.label.hotkeyIndex >= 0) label.append(t.slice(0, c.label.hotkeyIndex), el('u', '', t.charAt(c.label.hotkeyIndex)), t.slice(c.label.hotkeyIndex + 1));
    else label.append(t);
    const more = this.tipFacts?.(c) ?? null;
    const dl = more === null ? [] : ([['Strong vs', more.strong], ['Weak vs', more.weak]] as const).filter(([, v]) => v !== null).flatMap(([k, v]) => [el('dt', '', k), el('dd', '', v as string)]);
    const key = this.cardKeys !== null && c.label.hotkey !== null ? el('div', 'cb-tip-key', `Hotkey: ${c.label.hotkey}`) : null;
    this.tip.replaceChildren(label, ...(key !== null ? [key] : []), ...(facts.length > 0 ? [el('div', 'cb-tip-facts', facts.join('  ·  '))] : []),
      ...(more?.role != null ? [el('div', 'cb-tip-role', more.role)] : []),
      ...(c.tooltip !== null ? [el('div', 'cb-tip-text', c.tooltip)] : []),
      ...(dl.length > 0 ? [el('dl', 'cb-tip-dl', ...dl)] : []),
      ...(why !== undefined ? [el('div', c.state === 'active' && c.why !== null && !c.warn ? 'cb-tip-why cb-tip-why--note' : 'cb-tip-why', why)] : []));
    this.tip.hidden = false;
    this.tip.classList.toggle('clicked', clicked);
    const r = anchor.getBoundingClientRect();
    const host = this.root.getBoundingClientRect();
    this.tip.style.left = `${Math.max(4, Math.min(host.width - 280, r.left - host.left - 80))}px`;
    this.tip.style.bottom = `${host.bottom - r.top + 6}px`;
  }

  private hideTip(): void { this.tip.hidden = true; }

  /** What a click on a button would do (for the status line). */
  static describe(click: ButtonClick): string {
    switch (click.kind) {
      case 'construct': return 'Click the ground to place the structure; right-click or Escape cancels';
      case 'rally': return 'Click the ground to set the rally point';
      default: return '';
    }
  }
}
