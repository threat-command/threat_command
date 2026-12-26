// Owner: WP-D (The original UI and shell). The three narrow ports the `.wnd` UI needs beyond `UiBridge` (approved by the orchestrator, docs/client/look-seams.md "UiBridge ports"):
//   * `data`: the skin documents (`gen.ui-layout/0` per layout, `gen.ui-schemes/0`, `gen.ui-fonts/0`, `gen.lod/0`) through `GameDataSource.skinDoc`;
//   * `audio`: the three volume gains of the options menu (music, sound, voice), `AudioPlayer.setVolume` and its persisted `volumes`;
//   * `look`: the detail preset the options menu sets, `LookHost.setLod` / `currentLod`.
// app.ts fills them in `makeUiBridge()`; `UiBridge` (ui/host.ts, frozen) gains them through the module augmentation below, so host.ts keeps its own text.
import type { LookLod } from '@threat-command/client/look/contracts';
import type { LookLodId } from '@threat-command/client/look/params';
import type { ColorOptions } from '@threat-command/client/ui/colorVision';
import type { SkinDocId } from '@threat-command/importer';
import type { ModsInGame, ModsStatus } from '../../modsStatus';

export type VolumeKind = 'music' | 'sound' | 'voice';

/** Save and load (docs/plans/save-load.md section 8): what the quit menu's Save/Load window and the main menu's Load Game need of the save service. */
export interface WndSavesPort {
  list(): Promise<readonly { id: string; title: string; kind: string; tick: number; savedAt: string; map: { label: string } }[]>;
  canSave(): boolean;
  suggestTitle(): string;
  save(title: string, overwrite?: string): Promise<unknown>;
  /** True when the game is running at the save tick; false when it was refused (the reason is on screen). */
  load(id: string): Promise<boolean>;
  remove(id: string): Promise<void>;
}

export interface WndDataPort {
  /** A skin document, or null when the pack (or an older pack) has none. */
  skinDoc(doc: SkinDocId, key?: string): Promise<unknown | null>;
}
export interface WndAudioPort { setVolume(kind: VolumeKind, volume: number): void; getVolume(kind: VolumeKind): number }
/** The "WASD camera" option of the options menu (solar.io, 2026-10-20). */
export interface WndCameraPort { getWasd(): boolean; setWasd(on: boolean): void }
export interface WndLookPort {
  setLod(lod: LookLod): void;
  getLod(): LookLod;
  /** The detail the player chose in an earlier session (null: none, or `?lod=` is steering); the UI re-applies it with the skin's own preset numbers once it has them. */
  readonly restoreDetail?: LookLodId | null;
}
/**
 * The rest of the options menu (controls fixes 2026-10-21): what the game keeps for scroll speed, gamma, retaliation, the double click and the mouse model (`get` / `apply`, EA `saveOptions`), and the
 * resolution, which applies live (`setResolution`). `res` is a render size `1920x1080` or '' for the window.
 */
export interface WndOptionsPort {
  get(): { scroll: number; gamma: number; retaliation: boolean; doubleClickGuard: boolean; alternateMouse: boolean; res: string };
  apply(v: { scroll: number; gamma: number; retaliation: boolean; doubleClickGuard: boolean; alternateMouse: boolean }): void;
  setResolution(res: string): void;
}
/** "Adaptive quality" (the game lowers render scale, shadows and particles while frames run slow): the 2050 options screen has the switch; the .wnd menu has no place for one. */
export interface WndQualityPort { get(): boolean; set(on: boolean): void }
/** The player's own keys (2050 review step 6, K6): the 2050 keys screen reads and replaces them (`gen.settings.keys.<game>`); the .wnd menu has no keys screen. */
export interface WndKeysPort { overrides(): Readonly<Record<string, readonly string[]>>; setOverrides(overrides: Readonly<Record<string, readonly string[]>>): void }
/** The colour options (2050 review step 6, K7): the palette drawn and relation colours. The 2050 options screen has them; the .wnd menu does not, so Zero Hour keeps its colours. */
export interface WndColorsPort { get(): ColorOptions; set(o: ColorOptions): void }
/** Whether a click mode is armed (placement, a power's aim, guard, rally, attack-move): Escape cancels it and leaves the quit menu shut (ui.ts `onKeyCapture`). */
export interface WndModesPort { active(): boolean }
/** The quit menu's Exit: end the game and show this game's main menu. */
export interface WndSessionPort { exitToMenu(): void }

/**
 * The "Mod Units" button of both games' options screens (docs/plans/mod-app.md 5): `open` opens the mod app of this game in its named tab, `label` is the one-line state ("Vanilla",
 * "Mod: Cheap tanks, 12 changes"), `onChange` hears when it changes (a save in the mod app, a live apply, a game start). `inGame` is what the running game plays, for the
 * HUD's mod chip (ui/modChip.ts), which both games' HUDs show.
 */
export interface WndModsPort { open(): void; label(): string; status(): ModsStatus; inGame?(): ModsInGame; onChange?(listener: () => void): () => void }

declare module '../host' {
  interface UiBridge {
    readonly data?: WndDataPort;
    readonly audio?: WndAudioPort;
    readonly look?: WndLookPort;
    readonly camera?: WndCameraPort;
    readonly modes?: WndModesPort;
    readonly session?: WndSessionPort;
    readonly options?: WndOptionsPort;
    readonly quality?: WndQualityPort;
    readonly keys?: WndKeysPort;
    readonly colors?: WndColorsPort;
    readonly saves?: WndSavesPort;
    readonly mods?: WndModsPort;
  }
}
