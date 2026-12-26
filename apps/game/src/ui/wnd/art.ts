// Owner: WP-D (The original UI and shell). What the `.wnd` renderer draws with: images by name (the skin's `ui/images.json` through `CameoBook`, pixels through `CameoImages`),
// text by strings key (`strings/en.json`), and fonts (`gen.ui-fonts/0`). Missing art degrades to nothing drawn, never to an error (pack rule "missing binding: placeholder").
import type { UiFontRefV0, UiFontsV0 } from '@threat-command/packs';
import type { ImageRef } from '@threat-command/client/ui/atlas';
import type { CameoBook, Label } from '@threat-command/client/ui/cameoBook';
import { fallbackName, parseLabel } from '@threat-command/client/ui/cameoBook';
import { cropOf, refOf } from '@threat-command/client/ui/wnd/images';
import type { ImageCrop } from '@threat-command/client/ui/wnd/images';
import { fontSpec } from '@threat-command/client/ui/wnd/fonts';
import type { FontSpec } from '@threat-command/client/ui/wnd/fonts';
import type { CameoImages } from '../cameoImages';

/** What a window draws: an image name of `ui/images.json` or a reference the cameo book resolved (a command's or an object's cameo). */
export type WndImage = string | ImageRef | null | undefined;

/** Labels a layout writes that code always replaces (EA shows them only in its editor). */
const PLACEHOLDERS = new Set(['static text', 'entry', 'text', 'gui:munkee', 'playername', '##', '$$$', 'units built', 'units lost', 'units destroyed', 'buildings lost', 'buildings killed']);

export class WndArt {
  constructor(
    readonly book: CameoBook | null,
    readonly images: CameoImages | null,
    readonly fonts: UiFontsV0 | null,
  ) {}

  get ready(): boolean { return this.book !== null && this.images !== null; }

  /** The crop of an image name or of a reference the cameo book resolved (`cropOf`, mutation D-2). */
  crop(image: WndImage): ImageCrop | null {
    return cropOf(this.book, image);
  }

  has(image: WndImage): boolean { return this.crop(image) !== null; }

  /** A canvas holding the image at its natural size (CSS stretches it), or null when the images document lacks the name. */
  canvas(image: WndImage): HTMLCanvasElement | null {
    const c = this.crop(image);
    if (c === null || this.images === null) return null;
    const canvas = this.images.canvas(refOf(c));
    canvas.dataset.image = typeof image === 'string' ? image : `${c.atlas}:${c.x},${c.y}`;
    return canvas;
  }

  /** A strings key as display text (the CSF value), its tail made readable when the strings lack it, a literal label as written; code-replaced placeholders are empty. */
  text(key: string | null | undefined): string {
    if (key === null || key === undefined || key === '') return '';
    if (PLACEHOLDERS.has(key.toLowerCase())) return '';
    const s = this.book?.string(key);
    if (s !== null && s !== undefined) return s;
    if (/^[A-Za-z0-9_]+:[A-Za-z0-9_$]+$/.test(key)) {
      if (/^number:/i.test(key)) return key.slice(key.indexOf(':') + 1);
      return fallbackName(key);
    }
    return key;
  }

  /** `text` with the hotkey marker resolved. */
  label(key: string | null | undefined): Label { return parseLabel(this.text(key)); }

  /** A string by key with a fallback (code-set combo items: `GUI:EasyAI` is "Easy Army"). */
  str(key: string, fallback: string): string { return this.book?.string(key) ?? fallback; }

  font(f: UiFontRefV0 | null, growth: number): FontSpec {
    return fontSpec(this.fonts, f?.face ?? 'Arial', f?.size ?? 10, f?.bold ?? false, growth);
  }
}
