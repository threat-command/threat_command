// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C: The raw `.wnd` file model (FILE_VERSION 2), after GameWindowManagerScript.cpp: windows, gadget data blocks, draw data.
// Raw EA names live here and nowhere else (window types, status and style flags, callback names). Browser-safe like the rest of @threat-command/formats: strings and numbers only.

/** Red, green, blue, alpha (0..255). */
export type WndRgba = [number, number, number, number];

/** One entry of a nine-entry draw-data array: `IMAGE: <name>, COLOR: r g b a, BORDERCOLOR: r g b a`. `image` is null for `NoImage`. */
export interface WndDrawEntry { image: string | null; color: WndRgba; border: WndRgba }

/** `TEXTCOLOR`: the enabled, disabled and hilite text colours with their drop-shadow (border) colours. */
export interface WndTextColors { enabled: WndRgba; enabledBorder: WndRgba; disabled: WndRgba; disabledBorder: WndRgba; hilite: WndRgba; hiliteBorder: WndRgba }

export interface WndFont { face: string; size: number; bold: boolean }

/** The gadget-specific data block. The numbers are positional in EA's parser (the labels are not read), so they are positional here too. */
export type WndData =
  | { kind: 'list'; length: number; autoScroll: boolean; scrollIfAtEnd: boolean; autoPurge: boolean; scrollBar: boolean; multiSelect: boolean; columns: number; columnWidths: number[]; forceSelect: boolean }
  | { kind: 'combo'; isEditable: boolean; maxChars: number; maxDisplay: number; asciiOnly: boolean; lettersAndNumbers: boolean }
  | { kind: 'slider'; min: number; max: number }
  | { kind: 'radio'; group: number }
  | { kind: 'entry'; maxLength: number; secret: boolean; numericalOnly: boolean; alphaNumericalOnly: boolean; asciiOnly: boolean }
  | { kind: 'text'; centered: boolean }
  | { kind: 'tab'; orientation: number; tabEdge: number; tabWidth: number; tabHeight: number; tabCount: number; paneBorder: number; paneDisabled: boolean[] };

/** A window as the file writes it. */
export interface WndWindow {
  /** The `WINDOWTYPE` word (`USER`, `PUSHBUTTON`, `STATICTEXT` ...). */
  windowType: string;
  /** `SCREENRECT`: upper-left and lower-right corners, in screen pixels at `creationRes`. */
  rect: [number, number, number, number];
  creationRes: [number, number];
  /** `NAME`, quoted in the file (`MainMenu.wnd:MainMenuParent`); may end after the colon for an unnamed window. */
  name: string;
  /** `STATUS` flags, upper case as written (`ENABLED`, `IMAGE`, `SMOOTH_TEXT` ...). */
  status: string[];
  /** `STYLE` words, upper case as written. */
  style: string[];
  /** The four callback names; null for `[None]`. */
  callbacks: { system: string | null; input: string | null; tooltip: string | null; draw: string | null };
  font: WndFont | null;
  /** `HEADERTEMPLATE` name; null for `[None]`. The template (HeaderTemplate.ini) overrides `font` in the engine. */
  headerTemplate: string | null;
  tooltipDelay: number | null;
  text: string | null;
  tooltipText: string | null;
  textColors: WndTextColors | null;
  /** `ENABLEDDRAWDATA`, `DISABLEDDRAWDATA`, `HILITEDRAWDATA` (nine entries each, or empty when the window does not write one). */
  draw: { enabled: WndDrawEntry[]; disabled: WndDrawEntry[]; hilite: WndDrawEntry[] };
  /** The gadget part draw data (`LISTBOXENABLEDUPBUTTONDRAWDATA` ...), keyed by the lower-case field name. */
  partDraw: Record<string, WndDrawEntry[]>;
  data: WndData | null;
  /** `IMAGEOFFSET`, when written. */
  imageOffset: [number, number] | null;
  /** Creation order in the file (0-based); parents come before their children. */
  order: number;
  /** The `order` of the parent as EA's parser assigns it (its window stack), or null for a window created with an empty stack. */
  parent: number | null;
  children: WndWindow[];
}

export interface WndFile {
  version: number;
  /** `STARTLAYOUTBLOCK`: the init, update and shutdown callback names. */
  layout: { init: string | null; update: string | null; shutdown: string | null };
  /** The windows created with an empty parent stack, in creation order. */
  windows: WndWindow[];
}
