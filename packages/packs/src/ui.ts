// Skin pack UI documents (docs/formats/ui.md, Milestone 5 plan 6.12 step 2). Types only; validators are in validateUi.ts.

/** `zh-skin/ui/images.json`: the mapped images the cameos use, each a rectangle of one atlas PNG (`ui/atlas/<atlas>.png`). */
export interface UiImagesV0 {
  schema: 'gen.ui-images/0';
  /** Atlas ids (lowercase texture stems), sorted. The PNG of an atlas is `ui/atlas/<id>.png`. */
  atlases: string[];
  /** Sorted by lowercase name. */
  images: UiImageV0[];
}
export interface UiImageV0 {
  /** The name as the `MappedImage` block spells it. Lookups are case-insensitive. */
  name: string;
  atlas: string;
  /** Pixels on the atlas page: x, y, width, height of the stored rectangle (`Right - Left`, `Bottom - Top`). */
  rect: [number, number, number, number];
  /**
   * `Status = ROTATED_90_CLOCKWISE`: the artwork was rotated a quarter turn clockwise to fit the page, so the picture is
   * `rect[3]` wide and `rect[2]` high and is recovered by turning the stored rectangle a quarter turn counter-clockwise.
   */
  rotated: boolean;
}

export type UiCameoKind = 'objects' | 'upgrades' | 'commands';
/** `zh-skin/ui/cameos.json`: what the ruleset's buttons, objects and upgrades draw, by ruleset id. Sorted by kind then id. */
export interface UiCameosV0 {
  schema: 'gen.ui-cameos/0';
  cameos: UiCameoV0[];
}
export interface UiCameoV0 {
  kind: UiCameoKind;
  /** Ruleset id (`zh.Command_ConstructAmericaPowerPlant`). */
  id: string;
  /** `ButtonImage`: a name in `images.json`, or the raw name when the install has no such mapped image. */
  buttonImage: string | null;
  /** `SelectPortrait` (objects). */
  selectPortrait: string | null;
  /** `UpgradeCameo1..5` (objects), in order: ruleset upgrade ids. Once the owner has the upgrade, the portrait shows that upgrade's own `buttonImage`. */
  upgradeCameos: string[];
  /** `TextLabel` (commands): a key in `strings/en.json`. */
  textLabel: string | null;
  /** `DescriptLabel` (commands): a key in `strings/en.json`. */
  descriptLabel: string | null;
}

/** `zh-skin/strings/en.json`: the CSF strings that command labels reference, sorted by key (lowercase). */
export interface UiStringsV0 {
  schema: 'gen.strings/0';
  language: string;
  strings: { key: string; value: string }[];
}

/**
 * `zh-skin/ui/multiplayer.json` (Milestone 6 plan 7.3 item 6): the skirmish setup choices of `Multiplayer.ini` and the `MultiplayerSettings` block.
 * `colors` are the player colours in menu order (`MultiplayerColor`; the first free colour is the default pick), `startingMoney` the cash choices.
 */
export interface UiMultiplayerV0 {
  schema: 'gen.ui-multiplayer/0';
  colors: { id: string; rgb: [number, number, number]; nightRgb: [number, number, number]; tooltip: string }[];
  startingMoney: { value: number; default: boolean }[];
  settings: {
    startCountdownSeconds: number; maxBeaconsPerPlayer: number; useShroud: boolean;
    showRandomPlayerTemplate: boolean; showRandomStartPos: boolean; showRandomColor: boolean;
  };
}
