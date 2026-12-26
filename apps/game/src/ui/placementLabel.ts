// The reason a placement ghost is red, in a small label that follows the pointer (both HUDs: it is a page-level element, styled by `.placement-reason` in styles.css and, in the 2050
// game, by theme2050/hud.css). Shown while the ghost is red, and in a quieter tone for a legal spot worth a word (a Mesh node that would join nothing).

/** The label's offset right of the pointer (`.placement-reason`'s `translate(18px, …)`) and the margin it keeps from the window's right edge. */
const LABEL_DX = 18;
const EDGE = 8;

/** A label `width` wide at pointer `x` would run past the window's right edge, so it goes to the pointer's left (`.placement-reason--flip`). */
export function flipLeft(x: number, width: number, viewport: number): boolean {
  return width > 0 && x + LABEL_DX + width > viewport - EDGE;
}

export class PlacementLabel {
  private readonly el: HTMLDivElement;

  constructor(parent: HTMLElement = document.body) {
    this.el = document.createElement('div');
    this.el.className = 'placement-reason';
    this.el.id = 'placement-reason';
    this.el.hidden = true;
    parent.appendChild(this.el);
  }

  /** `text` at client pixel (x, y), or hidden for null. `note` is a quieter tone, for a spot that is legal but worth a word (a Mesh node out of reach). */
  show(text: string | null, x: number, y: number, tone: 'warn' | 'note' = 'warn'): void {
    if (text === null) { this.el.hidden = true; return; }
    if (this.el.textContent !== text) this.el.textContent = text;
    this.el.classList.toggle('placement-reason--note', tone === 'note');
    this.el.hidden = false;
    this.el.style.left = `${Math.round(x)}px`;
    this.el.style.top = `${Math.round(y)}px`;
    // near the right edge the label goes to the pointer's left, so its last words are never cut off by the window
    this.el.classList.toggle('placement-reason--flip', flipLeft(x, this.el.offsetWidth || 0, typeof innerWidth === 'number' ? innerWidth : Infinity));
  }

  get text(): string | null { return this.el.hidden ? null : this.el.textContent; }

  dispose(): void { this.el.remove(); }
}
