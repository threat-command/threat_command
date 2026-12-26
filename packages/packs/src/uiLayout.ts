// Skin pack UI layout documents (Look milestone, docs/formats/ui-layout.md, plan docs/plans/milestone-look.md 5.7 and 6). Types only; validators are in validateUiLayout.ts.
// Owner of the importer side: WP-C (`packages/importer/src/skin/ui/`). Readers: `packages/client/src/ui/wnd/` (models) and `apps/game/src/ui/wnd/` (DOM), WP-D.
//   zh-skin/ui/layouts/<layout>.json   gen.ui-layout/0   one `.wnd` file as a window list (80 files, 1,667 windows in stock)
//   zh-skin/ui/schemes.json            gen.ui-schemes/0  ControlBarScheme.ini (14 schemes) and ShellMenuScheme.ini (1)
//   zh-skin/ui/fonts.json              gen.ui-fonts/0    the faces, sizes and boldness the layouts use, each with a CSS stack
// Engine code binds behaviour to `role`s only. EA's callback names and window names for undecorated windows are kept in provenance, not here.

/** Pixels (0..255) of red, green, blue and alpha. */
export type UiRgbaV0 = [number, number, number, number];

/** `MOUSETRACK` alone is `track`; a window that is only a container is `user`. */
export type UiGadgetV0 = 'user' | 'button' | 'checkbox' | 'radio' | 'combo' | 'list' | 'slider' | 'entry' | 'text' | 'progress' | 'track';

/** One of the nine `ENABLEDDRAWDATA` / `DISABLEDDRAWDATA` / `HILITEDRAWDATA` entries: an image name from `ui/images.json` (null when the slot has none), a fill colour and a border colour. */
export interface UiDrawDataV0 { image: string | null; color: UiRgbaV0 | null; border: UiRgbaV0 | null }
export interface UiDrawStatesV0 { enabled: UiDrawDataV0[]; disabled: UiDrawDataV0[]; hilite: UiDrawDataV0[] }
export interface UiTextColorV0 { color: UiRgbaV0 | null; border: UiRgbaV0 | null }
export interface UiTextColorsV0 { enabled: UiTextColorV0; disabled: UiTextColorV0; hilite: UiTextColorV0 }
export interface UiFontRefV0 { face: string; size: number; bold: boolean }

/** The gadget-specific data block (`LISTBOXDATA` ...). */
export type UiGadgetDataV0 =
  | { kind: 'list'; length: number; autoScroll: boolean; scrollIfAtEnd: boolean; autoPurge: boolean; scrollBar: boolean; multiSelect: boolean; forceSelect: boolean; columns: number; columnWidths: number[] }
  | { kind: 'combo'; editable: boolean; maxChars: number; maxDisplay: number; asciiOnly: boolean; lettersAndNumbers: boolean }
  | { kind: 'slider'; min: number; max: number }
  | { kind: 'radio'; group: number }
  | { kind: 'entry'; maxLength: number; secret: boolean; numericalOnly: boolean; alphaNumericalOnly: boolean; asciiOnly: boolean }
  | { kind: 'text'; centered: boolean }
  | { kind: 'tab'; orientation: string; tabEdge: string; paneBorder: number; tabCount: number };

export interface UiWindowV0 {
  /** The window's own name as the `.wnd` writes it (`ControlBar.wnd:ButtonCommand01`): unique within a layout, the key a test resolves a role by. */
  name: string;
  /** Index into `windows` of the parent window; null for a top-level window. A parent always comes before its children. */
  parent: number | null;
  /** The engine name of what the window is (`commandButton[0]`, `radar`, `menu.skirmish`); null for decoration. */
  role: string | null;
  gadget: UiGadgetV0;
  /** `MOUSETRACK` is among the styles (it needs hover events). */
  mouseTrack: boolean;
  /** `STATUS` flags in engine camel case (`enabled`, `hidden`, `image`, `noInput`, `dragable`, `wrapCentered` ...). */
  status: string[];
  /** x, y, width, height in creation-resolution pixels, in screen coordinates (not relative to the parent). */
  rect: [number, number, number, number];
  /** `TEXT`: a key in `strings/en.json`, or null. `tooltip` likewise (`TOOLTIPTEXT`). */
  label: string | null; tooltip: string | null; tooltipDelayMs: number | null;
  font: UiFontRefV0 | null;
  textColors: UiTextColorsV0 | null;
  draw: UiDrawStatesV0;
  data: UiGadgetDataV0 | null;
  /** `HEADERTEMPLATE`, a font/colour template name for list headers; null for none. */
  headerTemplate: string | null;
}

/** `zh-skin/ui/layouts/<layout>.json`. */
export interface UiLayoutV0 {
  schema: 'gen.ui-layout/0';
  /** The layout name: the `.wnd` file stem in lowercase (`controlbar`, `mainmenu`). */
  id: string;
  /** The resolution the rectangles were authored at (stock: 800 x 600). */
  creationRes: [number, number];
  windows: UiWindowV0[];
}

// ---- gen.ui-schemes/0 ----

export type UiSchemeKindV0 = 'controlBar' | 'shellMenu';
/** The single-image slots of a control bar scheme. */
export type UiSchemeImageRoleV0 =
  | 'queueButton' | 'rightHud' | 'genBarIn' | 'genBarOn' | 'expBarForeground' | 'genArrow' | 'commandMarker' | 'powerPurchase'
  | 'toggleUpIn' | 'toggleUpOn' | 'toggleUpPushed' | 'toggleDownIn' | 'toggleDownOn' | 'toggleDownPushed';
export type UiSchemeColorRoleV0 = 'commandBarBorder' | 'buildUpClock' | 'buttonBorderBuild' | 'buttonBorderAction' | 'buttonBorderUpgrade' | 'buttonBorderSystem';
/** The scheme's own buttons, each with up to four state images. */
export type UiSchemeButtonV0 = 'options' | 'idleWorker' | 'buddy' | 'beacon' | 'general' | 'uAttack' | 'minMax';
export type UiSchemeRectRoleV0 = 'minMax' | 'general' | 'uAttack' | 'options' | 'worker' | 'chat' | 'beacon' | 'powerBar' | 'money';

export interface UiSchemeV0 {
  /** The scheme name (`America8x6`). */
  id: string;
  kind: UiSchemeKindV0;
  /** The side it dresses (`America`, `China`, `GLA`, `Observer`, or a general's side); null for the shell scheme. */
  side: string | null;
  creationRes: [number, number];
  images: { role: UiSchemeImageRoleV0; image: string }[];
  colors: { role: UiSchemeColorRoleV0; rgba: UiRgbaV0 }[];
  buttons: { button: UiSchemeButtonV0; enabled: string | null; highlighted: string | null; pushed: string | null; disabled: string | null }[];
  /** x, y, width, height in creation pixels (the INI's upper-left and lower-right corners). */
  rects: { role: UiSchemeRectRoleV0; rect: [number, number, number, number] }[];
  /** `ImagePart` layers: position, size, image, and the layer depth (0 on top). */
  parts: { image: string; position: [number, number]; size: [number, number]; layer: number }[];
}
/** `zh-skin/ui/schemes.json`. Sorted by lowercase id, unique. */
export interface UiSchemesV0 { schema: 'gen.ui-schemes/0'; schemes: UiSchemeV0[] }

// ---- gen.ui-fonts/0 ----

export interface UiFontV0 {
  /** The face as the `.wnd` names it (`Arial`, `Generals`). Lookups are case-insensitive. */
  face: string;
  size: number; bold: boolean;
  /** A CSS `font-family` stack, system faces by name (decision L-S3); EA's own fonts are never shipped. */
  css: string;
}
/** `zh-skin/ui/fonts.json`. Sorted by face, size, bold; unique. */
export interface UiFontsV0 {
  schema: 'gen.ui-fonts/0';
  fonts: UiFontV0[];
  /** `Language.ini` `ResolutionFontAdjustment` (stock 0.7): font sizes grow by this fraction of the resolution growth. */
  resolutionFontAdjustment: number;
  /** `Language.ini` `UnicodeFontName`. */
  unicodeFont: string | null;
}
