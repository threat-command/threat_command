// The options menu as data (controls fixes 2026-10-21). EA's `OptionsMenu.cpp` keeps a set of preferences (`OptionPreferences`, Options.ini) that the menu shows, edits and, on Accept, applies
// and writes (`saveOptions`, :933-1290); Cancel drops the edits; Defaults puts the controls back at `setDefaults` (:766-931) without applying them. This module holds the values, EA's defaults
// and the conversions a control makes; applying them is the app's (`App.applyOptions`) and the browser's storage is `apps/game/src/settings.ts`. Pure.
import type { LookLodId } from '../look/params';

export interface OptionValues {
  /** The three volume sliders, 0 to 100. */
  music: number;
  sound: number;
  voice: number;
  /** The gamma slider, 0 to 100; 50 is no change (`gammaOf`). */
  gamma: number;
  /** The scroll speed slider, `SCROLL_MIN` to `SCROLL_MAX` (OptionsMenu.wnd: 10 to 145; EA `m_keyboardScrollFactor` = value / 100). */
  scroll: number;
  /** "Retaliation" (EA `m_clientRetaliationModeEnabled`): idle units near an attacked friend fight the attacker back. */
  retaliation: boolean;
  /** "Double Click Guard" (EA `m_doubleClickAttackMove`, label `GUI:DoubleClickAttackMove`): a double click on the ground sends the selection to guard there. */
  doubleClickGuard: boolean;
  /** "WASD camera" (solar.io, 2026-10-20): a checkbox of its own on both options screens. */
  wasd: boolean;
  /** "Alternate Mouse Setup" (EA `m_useAlternateMouse`): off is Zero Hour's default, where a left click commands and a right click deselects; on, a left click selects and a right click commands. */
  alternateMouse: boolean;
  /** The Detail combo (High, Medium, Low). */
  detail: LookLodId;
  /** The Resolution combo: a render size `1920x1080`, or '' for the window size. */
  res: string;
  /** "Adaptive quality": lower render scale, shadows and particles while frames run slow, raise them again when they do not. */
  adaptiveQuality: boolean;
}

/**
 * What `setDefaults` shows. Volumes are AudioSettings.ini's `DefaultMusicVolume` 55%, `DefaultSoundVolume` / `Default3DSoundVolume` 80% and `DefaultSpeechVolume` 70% (OptionsMenu.cpp:843-854);
 * gamma is the middle of its slider (:859); scroll speed is `KeyboardDefaultScrollSpeedFactor` (GlobalData.cpp:979, 0.5); retaliation is on and the double click off (:828-829); Alternate Mouse is off (`m_useAlternateMouse` defaults false, GlobalData.cpp); the
 * detail is what the machine suits, which here is High (`findStaticLODLevel`); the resolution is the window.
 */
export const OPTION_DEFAULTS: Readonly<OptionValues> = {
  music: 55, sound: 80, voice: 70, gamma: 50, scroll: 50, retaliation: true, doubleClickGuard: false, wasd: true, alternateMouse: true, detail: 'high', res: '', adaptiveQuality: true,
};

/**
 * The mouse model a game starts in: both games start on the alternate one (left click selects, right click orders: move, attack, rally; solar.io, 2026-10-23,
 * 2050 first, then Zero Hour). EA's own model (left click orders, right click deselects) is the Alternate Mouse option turned off. A choice the player saved wins
 * in each game (`apps/game/src/settings.ts` keeps one per game).
 */
export function alternateMouseDefault(_game: string): boolean { return true; }

/** `OPTION_DEFAULTS` as one game shows them (Defaults button, a missing port). */
export function optionDefaultsOf(game: string): OptionValues { return { ...OPTION_DEFAULTS, alternateMouse: alternateMouseDefault(game) }; }

/** OptionsMenu.wnd's SliderScrollSpeed range. */
export const SCROLL_MIN = 10;
export const SCROLL_MAX = 145;
export const clampScroll = (v: number): number => (Number.isFinite(v) ? Math.max(SCROLL_MIN, Math.min(SCROLL_MAX, Math.round(v))) : OPTION_DEFAULTS.scroll);

export const clampPercent = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0);

/**
 * The display gamma of the slider (OptionsMenu.cpp:1267-1278): 0.6 at 0, up to 1.0 at the middle, 1.0 to 2.0 above it. Values above 1 brighten (the gamma ramp is `in ^ (1 / gamma)`,
 * `W3DDisplay::setGamma`), below 1 darken.
 */
export function gammaOf(slider: number): number {
  const v = clampPercent(slider);
  if (v < 50) return v <= 0 ? 0.6 : 1 - (0.4 * (50 - v)) / 50;
  if (v > 50) return 1 + (1.0 * (v - 50)) / 50;
  return 1;
}

/** The options as the menu changed them, on top of the ones that were in force: only the fields that differ. */
export function changedOptions(before: OptionValues, after: OptionValues): (keyof OptionValues)[] {
  return (Object.keys(after) as (keyof OptionValues)[]).filter((k) => after[k] !== before[k]);
}
