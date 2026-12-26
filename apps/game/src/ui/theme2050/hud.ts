// The 2050 in-game bar's own parts (WP-4F; docs/skins/2050/ui view 6), as the UI host's view: the Menu button, the map and clock and the mod chip at the top left, the economy plate (cash,
// power used and its meter) in the bar between the selection and the command plates, the control groups in the selection plate, the faction of the person playing on the bar,
// and Escape, F10 and the Field Manual's F1 ahead of the game's own key handler (escapeModel.ts decides). Everything else of the bar is the HTML UI's own control bar (ui/controlBar.ts), restyled by
// hud.css and given the 2050 art by the shell.
//
// The power and the cash used to float at the top right of the screen, above the bar, while the radar plate drew a second power column (solar.io, 2026-10-21: "The green power
// bar is above the hud too"): one power meter now, inside its plate in the bar.
import { gameClock } from '@threat-command/client/ui/endStats';
import { formatMoney, powerReadout } from '@threat-command/client/ui/hudModel';
import { tapCounter } from '@threat-command/client/ui/tapModel';
import type { UiFrameState, UiView } from '../host';
import { ModChip } from '../modChip';
import type { WndModsPort } from '../wnd/ports';
import { defaultGroupOf } from '../../input/defaultGroups';
import type { DefaultKind } from '../../input/defaultGroups';
import { h } from './dom';
import { glyph } from './glyphs';
import type { GlyphName } from './glyphs';

export interface HudHooks {
  /** A game is running (the bar and its keys are live). */
  inGame(): boolean;
  /** Escape in a game; true when the menu took the key (the game must not see it). */
  escape(armed: boolean): boolean;
  /** The Menu button and F10. */
  openMenu(): void;
  /** A key press in a game that may be the Field Manual's key (F1): true when the shell took it (it opened or closed the manual), so the game must not see it. */
  helpKey?(e: KeyboardEvent): boolean;
  /** While the Escape menu or a shell screen is up the game gets no key at all (EA turns input off). */
  blocksKeys(): boolean;
  /** A key held back from the game by `blocksKeys`, before it is stopped: the menu says the game is paused rather than dropping a game key without a word. */
  heldKey?(e: KeyboardEvent): void;
  /** The control groups as the panel shows them, and a click on one (the App's recall). */
  groups(): readonly GroupCell[];
  recallGroup(n: number): void;
  /** The keys in force for a group (`1`, `Ctrl+1`, `Shift+1`), for its tooltip; null where unbound. Absent: the default keys. */
  groupKeys?(n: number): { recall: string | null; set: string | null; add: string | null };
  /** A group's picture: the render icon of a template (null: none). */
  groupArt(template: string): HTMLElement | null;
  /** Called once per frame with the game's state (the guided first game reads it). */
  frame?(state: UiFrameState): void;
  /** The bridge's mods port: the chip beside the clock names the mod the game plays and opens the mod app (docs/plans/mod-app.md 3.6). */
  readonly mods?: WndModsPort;
}

/** `standIn`: the default kind the number takes while it has no group (`owned`: the player has a unit of it); absent for a group the player made and for 7 to 9. */
export interface GroupCell { n: number; template: string | null; count: number; standIn?: { kind: DefaultKind; name: string; single?: boolean; owned: boolean } }

/** Each default kind's symbol. */
const KIND_GLYPHS: Readonly<Record<DefaultKind, GlyphName>> = { builders: 'build', military: 'skirmish', aircraft: 'aircraft', infantry: 'unit', vehicles: 'vehicle', gatherers: 'supply' };

/** A group button's tooltip: what a click does, and how to make or grow the group with the keys in force. Pure. */
export function groupTip(g: GroupCell, k: { set: string | null; add: string | null }): string {
  if (g.standIn !== undefined) {
    const what = g.standIn.single === true ? `Select one of your ${g.standIn.kind}, an idle one first` : `Select your ${g.standIn.kind} in view`;
    return `${what}; twice quickly takes every one on the map.${k.set === null ? '' : ` ${k.set} puts your own group here instead.`}`;
  }
  if (g.count === 0) return k.set === null ? `Group ${g.n} is empty.` : `Group ${g.n} is empty. Select units and press ${k.set} to make it.`;
  const how = [k.set === null ? null : `${k.set} replaces it with the selection`, k.add === null ? null : `${k.add} adds the selection to it`].filter((x) => x !== null).join(', ');
  return `Select group ${g.n}: ${g.count} ${g.count === 1 ? 'unit' : 'units'}.${how === '' ? '' : ` ${how.charAt(0).toUpperCase()}${how.slice(1)}.`}`;
}

export interface HudReadout { money: string; scrap: string | null; power: string | null; powerFill: number; brownOut: boolean; tier: number; tierNote: string; clock: string }

/** The scrap counter (docs/plans/2050-faction-identity.md section 4.3, FI-4): a Fray player always sees it, from the first tick, even at 0 (it is the second resource the kits cost); any other side sees it only while it holds some. Null hides it. */
export function scrapReadout(scrap: number, look: string | null): string | null {
  return look === 'fray' || scrap > 0 ? String(Math.max(0, Math.floor(scrap))) : null;
}

/** What the readouts and the clock show for a frame; `look` is the person's faction look (`factionLookOf`), which decides whether the scrap counter shows. Pure. */
export function readoutOf(state: Pick<UiFrameState, 'player' | 'usesPower' | 'tick'>, look: string | null = null): HudReadout | null {
  const p = state.player;
  if (p === undefined) return null;
  const r = powerReadout(p);
  return {
    money: formatMoney(p.money), scrap: scrapReadout(p.scrap, look), power: state.usesPower === false ? null : `${r.consumption} / ${r.production}`, powerFill: Math.min(1, r.consumption / Math.max(1, r.production)),
    brownOut: r.state === 'brownOut', tier: r.tier, tierNote: r.tierNote, clock: gameClock(state.tick),
  };
}

/** The control groups 1 to 9 from their members and the latest snapshot: the live count and the template of the first live member, or with none the number's default kind. Pure. */
export function groupsOf(members: (n: number) => readonly number[], cur: ReadonlyMap<number, { template: string; dead?: boolean }>, owned: ReadonlySet<DefaultKind> = new Set()): GroupCell[] {
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
    const live = members(n).filter((id) => { const p = cur.get(id); return p !== undefined && p.dead !== true; });
    const d = live.length === 0 ? defaultGroupOf(n) : null;
    return { n, template: live.length > 0 ? (cur.get(live[0] as number)?.template ?? null) : null, count: live.length, ...(d === null ? {} : { standIn: { kind: d.kind, name: d.name, ...(d.single === true ? { single: true } : {}), owned: owned.has(d.kind) } }) };
  });
}

/**
 * The economy plate goes into the bar, just before the command plate (`.cb-right`; at the bar's end when there is none), and the power column beside the radar goes: the
 * power is shown once, in its plate.
 */
export function mountEconomy(bar: Pick<HTMLElement, 'querySelector' | 'insertBefore' | 'append'>, plate: HTMLElement): void {
  const commands = bar.querySelector('.cb-right');
  if (commands !== null) bar.insertBefore(plate, commands);
  else bar.append(plate);
  const column = bar.querySelector<HTMLElement>('.cb-power');
  if (column !== null) column.hidden = true;
}

const MODE_TIP = 'Your mode. The other players are not told it.';

export class Hud2050View implements UiView {
  readonly readouts: HTMLElement;
  readonly topLeft: HTMLElement;
  readonly groupsEl: HTMLElement;
  readonly modChip: ModChip;
  private readonly money = h('b', { class: 'sh-ro__value', id: 'sh-money' });
  private readonly scrap = h('b', { class: 'sh-ro__value', id: 'sh-scrap' });
  private readonly scrapBox: HTMLElement;
  /** The faction look of the person playing (`setFaction`): the scrap counter shows for Fray. */
  private look: string | null = null;
  private readonly powerBox: HTMLElement;
  private readonly powerText = h('b', { class: 'sh-ro__value', id: 'sh-power' });
  private readonly powerFill = h('i', {});
  private readonly powerNote = h('span', { class: 'sh-ro__note', id: 'sh-power-note', hidden: '' });
  private readonly clock = h('span', { class: 'sh-hudpill__clock', id: 'sh-clock' });
  private readonly mapName = h('span', { class: 'sh-hudpill__map' });
  /** The person's own mode (P5), "Aggressive"; empty in a game with none. Never another player's. */
  private readonly modeName = h('span', { class: 'sh-hudpill__mode', id: 'sh-mode', title: MODE_TIP });
  /** 2050 Taps (FI-5d): "Taps 2/3" while the person holds a Tap; hidden otherwise. */
  private readonly taps = h('span', { class: 'sh-hudtaps', id: 'sh-taps', hidden: '' });
  /** "Paused" over the field while the match's clock is stopped: everything stays clickable, so nothing else says so. */
  private readonly paused = h('div', { class: 'sh-paused', id: 'sh-paused', role: 'status' });
  private lastTaps = '';
  private last = '';
  private lastGroups = '';
  private frames = 0;
  private readonly onKey = (e: KeyboardEvent): void => {
    const t = e.target;
    // a key typed into a field (the tuning panel's, a menu's) is not ours
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
    if (!this.hooks.inGame() || document.querySelector('.ed-menu') !== null) return;
    if (e.key === 'Escape') {
      if (e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (this.hooks.escape(this.armed())) { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    if (e.key === 'F10') { e.preventDefault(); e.stopImmediatePropagation(); this.hooks.openMenu(); return; }
    if (this.hooks.helpKey?.(e) === true) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (this.hooks.blocksKeys()) { this.hooks.heldKey?.(e); e.stopImmediatePropagation(); }
  };

  constructor(private readonly barRoot: HTMLElement, hudRoot: HTMLElement, private readonly armed: () => boolean, private readonly hooks: HudHooks) {
    this.powerBox = h('div', { class: 'sh-ro sh-ro--power' }, h('span', { class: 'sh-label', text: 'Power used' }), this.powerText, h('span', { class: 'sh-bar sh-ro__bar' }, this.powerFill), this.powerNote);
    this.scrapBox = h('div', { class: 'sh-ro sh-ro--scrap', hidden: '', title: 'Scrap: collected from wrecks, it buys kits that refit a unit where it stands.' }, h('span', { class: 'sh-label', text: 'Scrap' }), this.scrap);
    this.readouts = h('div', { class: 'sh-econ', id: 'sh-readouts', 'aria-label': 'Cash, scrap and power' }, h('div', { class: 'sh-ro sh-ro--cash' }, h('span', { class: 'sh-label', text: 'Cash' }), this.money), this.scrapBox, this.powerBox);
    this.modChip = new ModChip(hooks.mods, 'sh-hudmod');
    // the mod chip has a line of its own under Menu and the clock, so the top line keeps its width and the centred messages never reach it
    this.topLeft = h('div', { class: 'sh-hudleft', id: 'sh-hudtop' },
      h('div', { class: 'sh-hudrow' },
        h('button', { type: 'button', class: 'sh-hudbtn', 'data-act': 'game-menu', title: 'Open the game menu: save, load, options, quit. The game pauses.', 'data-key': 'Esc or F10', 'data-tip-side': 'below', onclick: () => hooks.openMenu() }, glyph('menu', 16), 'Menu', h('kbd', { text: 'F10' })),
        h('span', { class: 'sh-hudpill' }, this.mapName, this.clock, this.modeName), this.taps),
      this.modChip.el);
    this.groupsEl = h('div', { class: 'sh-groups', 'aria-label': 'Control groups' });
    this.paused.hidden = true;
    hudRoot.append(this.topLeft, this.paused);
    mountEconomy(barRoot, this.readouts);
    barRoot.querySelector('.cb-mid')?.append(this.groupsEl);
    window.addEventListener('keydown', this.onKey, { capture: true });
  }

  /** The guided first game marks the Cash readout (`sh-ro--coach`, shell.css). */
  setCoachCash(on: boolean): void { this.readouts.querySelector('.sh-ro--cash')?.classList.toggle('sh-ro--coach', on); }

  frame(state: UiFrameState): void {
    this.hooks.frame?.(state);
    const on = this.hooks.inGame() && state.skirmishLive;
    this.topLeft.hidden = !on;
    this.readouts.hidden = !on;
    this.modChip.frame(on);
    const paused = on && state.paused;
    if (this.paused.hidden === paused) {
      this.paused.hidden = !paused;
      // written as it shows, so a screen reader hears it
      this.paused.textContent = paused ? 'Paused' : '';
    }
    const r = readoutOf(state, this.look);
    if (r === null || !on) return;
    const key = `${r.money}|${r.scrap}|${r.power}|${r.powerFill}|${r.brownOut}|${r.tier}|${r.clock}`;
    if (key !== this.last) {
      this.last = key;
      this.money.textContent = r.money;
      this.scrapBox.hidden = r.scrap === null;
      this.scrap.textContent = r.scrap ?? '';
      this.powerBox.hidden = r.power === null;
      this.powerText.textContent = r.power ?? '';
      this.powerFill.style.width = `${Math.round(r.powerFill * 100)}%`;
      this.powerBox.classList.toggle('sh-brownout', r.brownOut);
      this.powerBox.dataset.tier = String(r.tier);
      this.powerBox.title = r.tierNote; // a tiered brown-out names its tier (the Null Directive)
      this.powerNote.textContent = r.tierNote;
      this.powerNote.hidden = r.tierNote === '';
      this.clock.textContent = r.clock;
    }
    if (++this.frames % 15 === 0) this.paintGroups();
    this.paintTaps(state);
  }

  private paintTaps(state: UiFrameState): void {
    const c = tapCounter(state.selection?.taps);
    const key = `${c.show}|${c.text}|${c.full}`;
    if (key === this.lastTaps) return;
    this.lastTaps = key;
    this.taps.hidden = !c.show;
    this.taps.textContent = c.text;
    this.taps.title = c.title;
    if (c.full) this.taps.dataset.full = ''; else delete this.taps.dataset.full;
  }

  private paintGroups(): void {
    const groups = this.hooks.groups();
    const keys = groups.map((g) => this.hooks.groupKeys?.(g.n) ?? { recall: String(g.n), set: `Ctrl+${g.n}`, add: `Shift+${g.n}` });
    const key = groups.map((g, i) => `${g.template}:${g.count}:${g.standIn?.owned}:${keys[i]?.recall}:${keys[i]?.set}:${keys[i]?.add}`).join('|');
    if (key === this.lastGroups) return;
    this.lastGroups = key;
    this.groupsEl.replaceChildren(h('span', { class: 'sh-label', text: 'Groups' }), ...groups.map((g, i) => {
      const k = keys[i] ?? { recall: null, set: null, add: null };
      const d = g.standIn;
      const look = d !== undefined ? ` sh-grp--default${d.owned ? '' : ' sh-grp--none'}` : g.count === 0 ? ' sh-grp--empty' : '';
      const b = h('button', { type: 'button', class: `sh-grp${look}`, 'data-group': String(g.n), title: groupTip(g, k), 'data-key': k.recall ?? undefined, disabled: g.count === 0 && d === undefined, onclick: () => this.hooks.recallGroup(g.n) },
        h('span', { class: 'sh-grp__n', text: String(g.n) }));
      if (d !== undefined) b.append(glyph(KIND_GLYPHS[d.kind]), h('span', { class: 'sh-grp__name', text: d.name }));
      const art = g.template === null ? null : this.hooks.groupArt(g.template);
      if (art !== null) b.append(art);
      if (g.count > 0) b.append(h('span', { class: 'sh-grp__c', text: `×${g.count}` }));
      return b;
    }));
  }

  /** The faction of the person playing: the bar, the readouts, the messages, the hack picker and the promotion panel take its lamp and band. */
  setFaction(look: string | null): void {
    this.look = look;
    this.last = ''; // the next frame paints the readouts again: the look decides the scrap counter
    for (const el of [this.barRoot, this.readouts, this.topLeft]) { if (look === null) delete el.dataset.faction; else el.dataset.faction = look; }
    for (const sel of ['.toast', '.hk-picker', '.pw-promo']) {
      const over = this.barRoot.parentElement?.querySelector<HTMLElement>(sel);
      if (over) { if (look === null) delete over.dataset.faction; else over.dataset.faction = look; }
    }
  }

  /** The person's own mode beside the clock (`ownModeLabel`); null for a game with no modes. */
  setMode(label: string | null): void { this.modeName.textContent = label === null ? '' : `${label} mode`; this.modeName.title = MODE_TIP; }

  /** The person's own general in the same place (`ownGeneralLabel`: "Skyward general", "Standard Argent"); `tip` is its tagline. Null leaves the mode's words. */
  setGeneral(label: string | null, tip = ''): void {
    if (label === null) return;
    this.modeName.textContent = label;
    this.modeName.title = tip === '' ? 'Your general' : `Your general: ${tip}`;
  }

  /** The map's name beside the clock. */
  setMap(name: string): void { this.mapName.textContent = name; }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, { capture: true });
    this.readouts.remove();
    this.modChip.dispose();
    this.topLeft.remove();
    this.paused.remove();
    this.groupsEl.remove();
  }
}
