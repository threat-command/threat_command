// The hack picker (Null Directive pilot P4; 2050 look by the graphics lane): a hack names an enemy player and what to hack there (a building type of theirs, or their cash), so the
// button of the headquarters opens this panel instead of aiming at the map. One click on a cell of the target grid (an enemy's row, a category's column) is the whole order.
// Every number arrives from the sim through `HackFacts` (`@threat-command/client/ui/powerModel`); nothing here decides anything: the sim accepts or refuses the command.
// `hackPickerView` is the panel as data (the tests read it); `HackPicker` draws it. The 2050 theme styles it in theme2050/hud.css (the bar's plates, the faction's band and lamp).
import { hackNumbers } from '@threat-command/client/ui/powerModel';
import type { HackFacts } from '@threat-command/client/ui/powerModel';
import { EMBLEMS, GLYPHS, glyphSvg } from './theme2050/glyphs';
import type { EmblemName, GlyphName } from './theme2050/glyphs';
import { factionLookOf } from './theme2050/factions';

export interface HackPickerHandlers {
  /** An enemy and a category (`power`, `supply`, `production`, `defences`, `radar` or `cash`) were chosen. */
  onPick(player: number, category: string): void;
}

export interface HackPickerOpen {
  title: string;
  facts: HackFacts;
  nameOf(player: number): string;
  colorOf(player: number): string | undefined;
  /** The player's faction as the ruleset names it (`u2050.FactionKiln`), for the emblem beside the name; absent or unknown draws none. */
  factionOf?(player: number): string | null | undefined;
  /** "Ready" or the time left, shown as the panel's status tag. */
  cooldown: string;
}

const LABELS: Readonly<Record<string, string>> = { power: 'Power', supply: 'Supply', production: 'Production', defences: 'Defences', radar: 'Radar', cash: 'Cash' };
export const hackCategoryLabel = (id: string): string => LABELS[id] ?? id.charAt(0).toUpperCase() + id.slice(1);

/** Each category's symbol (theme2050/glyphs.ts); an unknown category draws the generic structure. */
const CATEGORY_GLYPH: Readonly<Record<string, GlyphName>> = { power: 'power', supply: 'supply', production: 'production', defences: 'defences', radar: 'radar', cash: 'sell' };
export const hackCategoryGlyph = (id: string): GlyphName => CATEGORY_GLYPH[id] ?? 'structure';

/**
 * The orange part of each target symbol, as solar.io chose it (docs/design/icon-picker.html, 2026-11-14: "Current symbols with B's orange part"): the grey symbol keeps its lines and one
 * part of it is drawn again in the accent orange (the bolt, the crate's lid, the factory's roof, the tower's parapet, the radar's sweep); cash is the whole dollar in orange.
 * `fill` parts are filled (with a 1.7 edge), `stroke` parts are a 2.0 line over the 1.75 one; `whole` draws the symbol itself in orange.
 */
export type HackAccent = { kind: 'fill' | 'stroke'; d: string } | { kind: 'whole' };
export const HACK_ACCENTS: Readonly<Record<string, readonly HackAccent[]>> = {
  power: [{ kind: 'fill', d: 'M13 2.8L5.5 13.4h5.6L10.2 21.2l7.8-11h-5.7z' }],
  supply: [{ kind: 'fill', d: 'M3.5 8.5L12 4l8.5 4.5L12 13z' }],
  production: [{ kind: 'stroke', d: 'M4.5 12l4.5-3v3l4.5-3v3L18 9' }],
  defences: [{ kind: 'stroke', d: 'M6 10.5V5h2.5v2.2h2.2V5h2.6v2.2h2.2V5H18v5.5' }],
  radar: [{ kind: 'stroke', d: 'M12 12l6-6' }, { kind: 'fill', d: 'M12 10.6a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 1 0 0-2.8z' }],
  cash: [{ kind: 'whole' }],
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A target button's symbol: the category's glyph in the button's ink, with its orange part (`.hk-accent`, coloured by the theme) drawn over it. */
export function hackTargetGlyph(id: string, cls: string): SVGSVGElement {
  const accents = HACK_ACCENTS[id] ?? [];
  const svg = glyphSvg(GLYPHS[hackCategoryGlyph(id)], '1em', cls);
  if (accents.some((a) => a.kind === 'whole')) {
    svg.setAttribute('class', `${cls} hk-accent`);
    return svg;
  }
  if (accents.length === 0) return svg;
  const layer = document.createElementNS(SVG_NS, 'g');
  layer.setAttribute('class', 'hk-accent');
  for (const a of accents) {
    if (a.kind === 'whole') continue;
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', a.d);
    p.setAttribute('fill', a.kind === 'fill' ? 'currentColor' : 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', a.kind === 'fill' ? '1.7' : '2');
    if (a.kind === 'stroke') p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    layer.append(p);
  }
  svg.append(layer);
  return svg;
}

/** What a hack does to each kind of target, for the column's tooltip. */
const EFFECT: Readonly<Record<string, string>> = { cash: 'takes a share of their money' };
const effectOf = (id: string, seconds: number): string => EFFECT[id] ?? `shuts their ${hackCategoryLabel(id).toLowerCase()} down for ${seconds} s`;

export interface HackPickerColumn { id: string; label: string; glyph: GlyphName; cash: boolean; tip: string }
export interface HackPickerRow { player: number; name: string; color: string | undefined; emblem: EmblemName | null }
export interface HackPickerView {
  title: string;
  /** The status tag: `ready` (the ok tone) or the time left (the warn tone). */
  status: { text: string; ready: boolean };
  hackers: number;
  seconds: number;
  maxSeconds: number;
  cashPercent: number;
  /** The building categories the host offers, then cash, which is always there. */
  columns: HackPickerColumn[];
  rows: HackPickerRow[];
}

const emblemOf = (faction: string | null | undefined): EmblemName | null => {
  const k = factionLookOf(faction);
  return k === null || k === 'random' ? null : k;
};

/** The panel as data: the title and status, the hack's numbers now, one column per category the sim offers plus cash, one row per enemy still in the game. */
export function hackPickerView(o: HackPickerOpen): HackPickerView {
  const { seconds, cashPercent } = hackNumbers(o.facts);
  const ready = o.cooldown === '' || o.cooldown.toLowerCase() === 'ready';
  const ids = [...o.facts.categories.filter((c) => c !== 'cash'), 'cash'];
  return {
    title: o.title,
    status: { text: ready ? 'Ready' : o.cooldown, ready },
    hackers: o.facts.hackers,
    seconds,
    maxSeconds: o.facts.maxSeconds,
    cashPercent,
    columns: ids.map((id) => ({ id, label: hackCategoryLabel(id), glyph: hackCategoryGlyph(id), cash: id === 'cash', tip: `${hackCategoryLabel(id)}: the hack ${effectOf(id, seconds)}` })),
    rows: o.facts.enemies.map((p) => ({ player: p, name: o.nameOf(p), color: o.colorOf(p), emblem: emblemOf(o.factionOf?.(p)) })),
  };
}

/** A number for a readout: whole numbers as they are, a fraction to one place ("7.5"). */
const fig = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  e.append(...kids);
  return e;
}

export class HackPicker {
  readonly root = el('div', 'hk-picker');
  private readonly onKey = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') { ev.stopPropagation(); this.close(); }
  };

  constructor(parent: HTMLElement, private readonly h: HackPickerHandlers) {
    this.root.id = 'hk-picker';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-labelledby', 'hk-title');
    parent.append(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(o: HackPickerOpen): void {
    const v = hackPickerView(o);
    const title = el('h2', 'hk-title', v.title);
    title.id = 'hk-title';
    const status = el('span', 'hk-status', v.status.text);
    status.dataset['tone'] = v.status.ready ? 'ok' : 'warn';
    const x = el('button', 'hk-x', glyphSvg(GLYPHS.close, '1em', 'hk-x__glyph'));
    x.type = 'button';
    x.title = 'Close without hacking anyone';
    x.dataset['key'] = 'Esc';
    x.setAttribute('aria-label', 'Cancel');
    x.addEventListener('click', () => this.close());
    const fact = (label: string, value: string, unit: string): HTMLElement => el('div', 'hk-fact', el('span', 'hk-fact__k', label), el('span', 'hk-fact__v', value, el('small', 'hk-fact__u', unit)));
    const head = el('tr', 'hk-colhead', el('th', 'hk-corner', 'Enemy'), ...v.columns.map((c) => {
      const th = el('th', `hk-col${c.cash ? ' hk-col--cash' : ''}`, glyphSvg(GLYPHS[c.glyph], '1em', 'hk-col__glyph'), el('span', 'hk-col__label', c.label));
      th.setAttribute('scope', 'col');
      th.title = c.tip;
      return th;
    }));
    const body = v.rows.map((r) => {
      const swatch = el('span', 'hk-swatch');
      if (r.color !== undefined) swatch.style.background = r.color;
      const who = el('th', 'hk-who', swatch, ...(r.emblem === null ? [] : [glyphSvg(EMBLEMS[r.emblem], '1em', 'hk-who__emblem')]), el('span', 'hk-name', r.name));
      who.setAttribute('scope', 'row');
      return el('tr', 'hk-row', who, ...v.columns.map((c) => {
        const b = el('button', 'hk-cat', hackTargetGlyph(c.id, 'hk-cat__glyph'), el('span', 'hk-cat__label', c.label));
        b.type = 'button';
        b.title = `Hack ${r.name}: the hack ${effectOf(c.id, v.seconds)}. One click sends it.`;
        b.setAttribute('aria-label', `Hack ${r.name}: ${c.label}`);
        b.dataset['hackPlayer'] = String(r.player);
        b.dataset['hackCategory'] = c.id;
        b.addEventListener('click', () => { this.close(); this.h.onPick(r.player, c.id); });
        return el('td', `hk-cell${c.cash ? ' hk-cell--cash' : ''}`, b);
      }));
    });
    const cancel = el('button', 'hk-close', 'Cancel', el('kbd', 'hk-kbd', 'Esc'));
    cancel.type = 'button';
    cancel.title = 'Close without hacking anyone';
    cancel.dataset['key'] = 'Esc';
    cancel.addEventListener('click', () => this.close());
    this.root.replaceChildren(
      el('div', 'hk-head', title, status, x),
      el('p', 'hk-lede', 'Pick an enemy and what to hack. One click sends it.'),
      el('div', 'hk-facts',
        fact('Hackers inside', String(v.hackers), ''),
        fact('Hack length', `${v.seconds} s`, ` of ${v.maxSeconds} s`),
        fact('Cash hack', `${fig(v.cashPercent)}%`, ' of their money')),
      el('div', 'hk-grid', el('table', 'hk-table', el('thead', '', head), el('tbody', '', ...body))),
      el('div', 'hk-foot', cancel),
    );
    this.root.hidden = false;
    window.addEventListener('keydown', this.onKey, true);
  }

  close(): void {
    this.root.hidden = true;
    window.removeEventListener('keydown', this.onKey, true);
  }
}
