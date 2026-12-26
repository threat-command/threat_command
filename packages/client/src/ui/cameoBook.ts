// The skin pack's UI documents as lookups (docs/formats/ui.md): which image a command, object or upgrade draws, and the label
// and tooltip text of a command. Pure; the DOM layer turns an `ImageRef` into pixels with `cropAtlas`.
import type { UiCameosV0, UiCameoV0, UiImagesV0, UiStringsV0 } from '@threat-command/packs';
import type { ImageRef } from './atlas';

/** A button or tooltip text with the hotkey marker (`&`) resolved: `Power &Plant` is text `Power Plant`, hotkey `P` at index 6. */
export interface Label {
  text: string;
  hotkey: string | null;
  /** Index of the hotkey letter in `text`, or -1. */
  hotkeyIndex: number;
}

/** CSF strings mark the hotkey letter with `&` (`&&` is a literal ampersand). */
export function parseLabel(raw: string): Label {
  let text = '';
  let hotkey: string | null = null;
  let hotkeyIndex = -1;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i] as string;
    if (c === '&') {
      const next = raw[i + 1];
      if (next === '&') { text += '&'; i++; continue; }
      if (next !== undefined && hotkey === null) { hotkey = next.toUpperCase(); hotkeyIndex = text.length; }
      continue;
    }
    text += c;
  }
  return { text, hotkey, hotkeyIndex };
}

/** The part of a CSF label key after its last colon, spaced at lower-to-upper case changes: the fallback name when no string exists. */
export function fallbackName(key: string): string {
  const tail = key.slice(key.lastIndexOf(':') + 1).replace(/^(Construct|ToolTip)/i, '');
  return tail.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

export interface CommandArt {
  /** Null when the install has no mapped image of that name: the control bar draws a placeholder tile with the label. */
  image: ImageRef | null;
  label: Label | null;
  tooltip: string | null;
}

export class CameoBook {
  private readonly images = new Map<string, ImageRef>();
  private readonly cameos = new Map<string, UiCameoV0>();
  private readonly strings = new Map<string, string>();

  constructor(docs: { images: UiImagesV0; cameos: UiCameosV0; strings: UiStringsV0 }) {
    for (const i of docs.images.images) this.images.set(i.name.toLowerCase(), { atlas: i.atlas, rect: i.rect, rotated: i.rotated });
    for (const c of docs.cameos.cameos) this.cameos.set(`${c.kind}:${c.id}`, c);
    for (const s of docs.strings.strings) this.strings.set(s.key, s.value);
  }

  /** Atlas ids the book's images use. */
  get atlases(): string[] { return [...new Set([...this.images.values()].map((i) => i.atlas))].sort(); }

  image(name: string | null | undefined): ImageRef | null {
    return name === null || name === undefined ? null : (this.images.get(name.toLowerCase()) ?? null);
  }

  string(key: string | null | undefined): string | null {
    return key === null || key === undefined ? null : (this.strings.get(key.toLowerCase()) ?? null);
  }

  /** The art, label and tooltip of a command button. */
  command(id: string): CommandArt {
    const c = this.cameos.get(`commands:${id}`);
    if (c === undefined) return { image: null, label: null, tooltip: null };
    const raw = this.string(c.textLabel);
    return {
      image: this.image(c.buttonImage),
      label: raw !== null ? parseLabel(raw) : c.textLabel !== null ? parseLabel(fallbackName(c.textLabel)) : null,
      tooltip: this.string(c.descriptLabel),
    };
  }

  /** The unit-button image of an object (`ButtonImage`) and its large selection portrait (`SelectPortrait`). */
  object(id: string): { button: ImageRef | null; portrait: ImageRef | null; upgradeCameos: string[] } {
    const c = this.cameos.get(`objects:${id}`);
    if (c === undefined) return { button: null, portrait: null, upgradeCameos: [] };
    return { button: this.image(c.buttonImage), portrait: this.image(c.selectPortrait), upgradeCameos: c.upgradeCameos };
  }

  /** The button image of an upgrade. */
  upgrade(id: string): ImageRef | null {
    const c = this.cameos.get(`upgrades:${id}`);
    return c === undefined ? null : this.image(c.buttonImage);
  }
}
