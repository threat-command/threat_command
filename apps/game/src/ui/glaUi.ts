// The GLA milestone's player-level UI (plan section 7, WP-D): the tunnel panel, the labels over rebuild holes, the enter-type cursor badge and the salvage flash. Plain DOM over the
// canvas, like `powerUi.ts`; every fact arrives from the models in @threat-command/client/ui/glaModel, which read the sim's answers. Nothing here decides a rule.
import type { CameoBook } from '@threat-command/client/ui/cameoBook';
import type { EnterCursor, TunnelPanel } from '@threat-command/client/ui/glaModel';
import type { CameoImages } from './cameoImages';

export interface GlaUiHandlers {
  onExit(passenger: number): void;
  onEvacuate(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  e.append(...kids);
  return e;
}

export interface HoleLabel { id: number; x: number; y: number; text: string }

export class GlaUi {
  readonly tunnelEl = el('div', 'gla-tunnel');
  readonly holeLayer = el('div', 'gla-holes');
  readonly cursorEl = el('div', 'gla-cursor');
  private book: CameoBook | null = null;
  private images: CameoImages | null = null;
  private tunnelKey = '';
  private holeKey = '';
  /** What was last drawn, for tests and QA hooks. */
  tunnel: TunnelPanel | null = null;
  holes: HoleLabel[] = [];
  cursor: EnterCursor | null = null;

  constructor(parent: HTMLElement, private readonly h: GlaUiHandlers) {
    this.tunnelEl.id = 'gla-tunnel';
    this.tunnelEl.hidden = true;
    this.holeLayer.id = 'gla-holes';
    this.cursorEl.id = 'gla-cursor';
    this.cursorEl.hidden = true;
    parent.append(this.tunnelEl, this.holeLayer, this.cursorEl);
  }

  setArt(book: CameoBook | null, images: CameoImages | null): void {
    this.book = book;
    this.images = images;
    this.tunnelKey = '';
  }

  // ── the tunnel panel ────────────────────────────────────────────────────────────────────────────────────────────────────

  /** The selected tunnel's panel: the whole network's occupants (portrait, name, health, an exit button each) and Evacuate. */
  setTunnel(p: TunnelPanel, nameLine: string): void {
    const key = JSON.stringify([p, nameLine]);
    if (key === this.tunnelKey) return;
    this.tunnelKey = key;
    this.tunnel = p;
    this.tunnelEl.hidden = !p.visible;
    if (!p.visible) { this.tunnelEl.replaceChildren(); return; }
    const head = el('div', `gla-tunnel-head${p.full ? ' full' : ''}`, el('span', 'gla-tunnel-title', nameLine), el('span', 'gla-tunnel-count', `${p.count} / ${p.max}`));
    const rows = p.occupants.map((o) => {
      const art = this.book !== null && o.template !== '' ? this.book.object(o.template).portrait : null;
      const tile = el('div', 'gla-occ-art');
      if (art !== null && this.images !== null) tile.append(this.images.canvas(art));
      else tile.append(el('div', 'gla-occ-ph', o.name.slice(0, 2).toUpperCase()));
      const hp = el('div', 'gla-occ-hp', el('div', 'gla-occ-hp-fill'));
      (hp.firstElementChild as HTMLElement).style.width = `${Math.round(Math.max(0, Math.min(1, o.health)) * 100)}%`;
      const exit = el('button', 'gla-occ-exit', 'Exit') as HTMLButtonElement;
      exit.type = 'button';
      exit.dataset.passenger = String(o.id);
      exit.addEventListener('click', () => this.h.onExit(o.id));
      const row = el('div', 'gla-occ', tile, el('div', 'gla-occ-name', o.name), hp, exit);
      row.dataset.occupant = String(o.id);
      return row;
    });
    const list = el('div', 'gla-occs', ...(rows.length > 0 ? rows : [el('div', 'gla-empty', 'The network is empty')]));
    const evac = el('button', 'gla-evac', 'Evacuate') as HTMLButtonElement;
    evac.type = 'button';
    evac.disabled = !p.canEvacuate;
    evac.addEventListener('click', () => this.h.onEvacuate());
    this.tunnelEl.replaceChildren(head, list, evac);
  }

  // ── the rebuild holes ──────────────────────────────────────────────────────────────────────────────────────────────────

  /** A label over each hole: the seconds until its worker is made, then "Rebuilding". Positions are screen pixels. */
  setHoles(labels: readonly HoleLabel[]): void {
    this.holes = [...labels];
    const key = JSON.stringify(labels.map((l) => [l.id, Math.round(l.x), Math.round(l.y), l.text]));
    if (key === this.holeKey) return;
    this.holeKey = key;
    this.holeLayer.replaceChildren(...labels.map((l) => {
      const d = el('div', 'gla-hole', l.text);
      d.dataset.hole = String(l.id);
      d.style.left = `${Math.round(l.x)}px`;
      d.style.top = `${Math.round(l.y)}px`;
      return d;
    }));
  }

  // ── the enter-type cursor ──────────────────────────────────────────────────────────────────────────────────────────────

  /** A badge at the pointer naming the action the cursor would do over this target (hijack, car bomb, sabotage, re-crew, booby trap, capture); red when the sim says it is invalid. */
  setCursor(c: EnterCursor | null, x: number, y: number): void {
    this.cursor = c;
    this.cursorEl.hidden = c === null;
    if (c === null) return;
    // the Tap's, the Tow's and the base shield's words are whole already (tapModel.ts `tapCursorText`, fieldOrders.ts `towCursorText`, glaModel.ts `SHIELD_CURSOR`)
    this.cursorEl.textContent = c.valid || c.kind === 'tap' || c.kind === 'tow' || c.kind === 'shield' ? c.label : `${c.label}: not possible`;
    this.cursorEl.className = `gla-cursor ${c.valid ? 'valid' : 'invalid'} kind-${c.kind}`;
    this.cursorEl.style.left = `${Math.round(x + 18)}px`;
    this.cursorEl.style.top = `${Math.round(y + 14)}px`;
  }
}
