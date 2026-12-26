// The 2050 Tap tags (FI-5d): over each enemy structure the person taps, a tag in the person's faction light naming what the Tap does ("Tap · Siphon"); over each own structure whose
// enemy Tap a detector found, a warning tag ("Tapped") whose title says how to flush it. Screen-positioned DOM, as the GLA hole labels (glaUi.ts); the words are tapModel.ts's.
import type { TapMarker } from '@threat-command/client/ui/tapModel';

/** A tag at a screen point (pixels, the structure's top). */
export interface PlacedTapMarker extends TapMarker { x: number; y: number }

const el = (tag: string, cls: string, text?: string): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class TapUi {
  readonly layer = el('div', 'tap-marks');
  /** What was last drawn, for tests and QA hooks. */
  markers: PlacedTapMarker[] = [];
  private key = '';
  private readonly tags = new Map<string, HTMLElement>();

  /** `id`: the layer's element id; Fray's wrecks in tow (FI-5f) wear the same tags in a layer of their own (`tow-marks`). */
  constructor(parent: HTMLElement, id = 'tap-marks') {
    this.layer.id = id;
    this.layer.setAttribute('aria-hidden', 'true');
    parent.append(this.layer);
  }

  /** The person's faction light for the own-Tap tags (`data-faction`, as the bar and the notices take it). */
  setFaction(look: string | null): void {
    if (look === null) delete this.layer.dataset.faction;
    else this.layer.dataset.faction = look;
  }

  set(list: readonly PlacedTapMarker[]): void {
    this.markers = [...list];
    const key = JSON.stringify(list.map((m) => [m.building, m.kind, Math.round(m.x), Math.round(m.y), m.label]));
    if (key === this.key) return;
    this.key = key;
    const keep = new Set<string>();
    for (const m of list) {
      const id = `${m.kind}:${m.building}`;
      keep.add(id);
      let tag = this.tags.get(id);
      if (tag === undefined) {
        // a new tag arrives once with a short ring (CSS `tap-mark--new`), so a found Tap draws the eye the moment it is found and then sits still
        tag = el('div', `tap-mark tap-mark--${m.kind} tap-mark--new`);
        tag.append(el('i', 'tap-mark__lamp'), el('span', 'tap-mark__text'));
        tag.dataset.building = String(m.building);
        tag.dataset.kind = m.kind;
        const t = tag;
        window.setTimeout(() => t.classList.remove('tap-mark--new'), 1800);
        this.tags.set(id, tag);
        this.layer.append(tag);
      }
      (tag.lastElementChild as HTMLElement).textContent = m.label;
      tag.title = m.title;
      tag.style.left = `${Math.round(m.x)}px`;
      tag.style.top = `${Math.round(m.y)}px`;
    }
    for (const [id, tag] of this.tags) if (!keep.has(id)) { tag.remove(); this.tags.delete(id); }
  }

  dispose(): void {
    this.layer.remove();
    this.tags.clear();
  }
}
