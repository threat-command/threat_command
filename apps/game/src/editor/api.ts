// The contract between the editor's session and its screens (docs/plans/maps-2050.md 5.3, MK-9). The session owns the open map, the tools, the camera, the workers and test-play; a
// screen reads `state()`, listens with `onState`, and calls these methods. The screens (`ui/**`) need nothing but this file, `@threat-command/mapkit`'s `ToolId` / `ToolOptions`,
// `OverlayMode` and `EditorViewStyle`, and `docs/formats/map-editor.md`.

import type { EntityRef, MapAnalysis, SymmetryMode, ToolId, ToolOptions } from '@threat-command/mapkit';
import type { MapGenSettingsV0, MapSeasonV0 } from '@threat-command/packs';
import type { OverlayMode } from '@threat-command/client/editor/overlayColors';
import type { EditorViewStyle } from '@threat-command/client/editor/viewStyle';

export interface FindingView { code: string; severity: 'error' | 'warning'; message: string; pos: [number, number] | null }

export interface PerStartView { start: number; enemyDistance: number[]; supplyDistances: number[]; baseArea: number }

export interface ValidationView {
  /** What the numbers are for: `fast` (live) or `full` (on request and before test-play). */
  mode: 'fast' | 'full';
  logicHash: string;
  errors: FindingView[];
  warnings: FindingView[];
  perStart: PerStartView[];
  /** Pairwise path lengths between starts, world units (row = from). */
  startDistances: number[][];
  skipped: string[];
  ms: number;
  /** The document changed since this was computed. */
  stale: boolean;
}

export interface LibraryCard {
  /** The ref `open`, `duplicateMap`, `renameMap`, `deleteMap` and `restoreMap` take: `core:<slug>`, `mine:<id>`, `draft:<uuid>` or `trash:<folder>`. */
  id: string;
  title: string;
  /** Where it lives: the committed core maps, the player's own, an autosave, or the trash (kept 7 days). */
  tab: 'core' | 'mine' | 'drafts' | 'trash';
  logicHash: string | null;
  /** When it was saved, autosaved or deleted (ISO). */
  updatedAt: string | null;
  /** From `meta`, when known without opening the map. */
  players: number | null;
  size: string | null;
  generated: boolean | null;
}

/** A small top-down picture of a map, for the library cards and the generate screen: the screens colour it. North is row 0. */
export interface MapPreview {
  /** Pixels across and down (the playable area; the longer side is `size` of the request). */
  width: number;
  height: number;
  /** World units per pixel. */
  scale: number;
  /** Ground height per pixel, world units. */
  ground: Float32Array;
  /** Texture per pixel: an index into `textures`, 255 for none. */
  paint: Uint8Array;
  /** The texture type ids, by index. */
  textures: string[];
  /** 1 where the pixel is under water. */
  water: Uint8Array;
  /** Starts and supply sites in pixels (x right, y down). */
  starts: [number, number][];
  supplies: [number, number][];
  /** The season the map is drawn in; absent: summer. */
  season?: MapSeasonV0;
}

export interface TextureView {
  index: number; type: string; tilesAcross: number; used: number;
  /** The texture image's URL, for a swatch (null when the world pack has none). */
  swatch: string | null;
}

/** One map of a restored backup: added to My maps, already there (same identity), or refused with the reason. `ref` is its card (`mine:<id>`), null when refused. */
export interface RestoredMap { file: string; title: string; result: 'added' | 'duplicate' | 'refused'; reason: string; ref: string | null }

/** One start in a test game: you, an AI, or nobody (left out), and the side it plays. */
export interface TestPlaySlot { start: number; who: 'you' | 'ai'; side: string }

export interface CursorView { x: number; y: number; height: number; texture: number; slope: number }

export interface EditorState {
  mapId: string;
  title: string;
  author: string;
  description: string;
  biome: string;
  /** The season the map is drawn in (`meta.season`; summer when it has none). */
  season: MapSeasonV0;
  timeOfDay: string;
  weather: string;
  sizeClass: string;
  cells: [number, number];
  generated: boolean;
  /** Where the document is stored: not at all yet, or in the player's library. */
  persisted: boolean;
  storeLabel: string;
  storeWritable: boolean;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoDepth: number;
  revision: number;
  /** The identity of the open map as the compiler last made it (null until the first compile). */
  logicHash: string | null;
  tool: ToolId;
  options: ToolOptions;
  hint: string;
  overlay: OverlayMode;
  grid: boolean;
  symmetry: SymmetryMode | null;
  showAi: boolean;
  showLanes: boolean;
  selection: EntityRef[];
  selectionText: string;
  textures: TextureView[];
  players: { index: number; team: number | null; start: [number, number] }[];
  /** Templates the place / scatter tools can use, by role (from the game's palette). */
  templates: { supply: string[]; tech: string[]; props: string[]; other: string[] };
  roadTypes: string[];
  terrainTypes: string[];
  /** Texture image URLs by terrain type id, for swatches of types not yet in the map. */
  terrainSwatches: Record<string, string>;
  /** The generator settings of the open map, when the generator made it. */
  generatedFrom: MapGenSettingsV0 | null;
  /** `.tcmap` export and import, and the backup of My maps: available when the library has the share codec (every build of the game); `reason` says why not. */
  share: { available: boolean; reason: string };
  /** The sides a test game can give each start (the test armies until the game's own factions play). */
  testPlaySides: { id: string; label: string }[];
  validation: ValidationView | null;
  validating: boolean;
  status: string;
  cursor: CursorView | null;
  library: LibraryCard[];
  testPlay: { active: boolean; logicHash: string | null; matchesSaved: boolean | null };
  /** A line for the Save dialog when saving a map with errors. */
  saveWarning: string | null;
  /** Redraw stats, for QA. */
  view: { redraws: number; patchesRebuilt: number; reloads: number; lastRedrawMs: number };
  worker: { lastCompileMs: number; lastAnalyseMs: number };
}

export interface TestPlayOptions {
  /** `play`: you against the AI. `watch`: two AIs play each other (the existing autopilot). */
  mode: 'play' | 'watch';
  difficulty: 'easiest' | 'easy' | 'normal' | 'hard';
  cash: number;
  /** Who plays at which start; without it, you at start 1 against one AI at start 2. In `watch` mode the first slot is played by the autopilot. */
  slots?: TestPlaySlot[];
}

export interface EditorApi {
  state(): EditorState;
  onState(fn: (s: EditorState) => void): () => void;

  // tools and view
  setTool(id: ToolId): void;
  setOption<K extends keyof ToolOptions>(key: K, value: ToolOptions[K]): void;
  setOverlay(mode: OverlayMode): void;
  setGrid(on: boolean): void;
  setSymmetry(mode: SymmetryMode | null): void;
  setShowAi(paths: boolean, lanes: boolean): void;
  /** Colours of the markers, the brush and the overlays in the 3D view (the screens pass the theme's). */
  setViewStyle(style: Partial<EditorViewStyle>): void;
  commitGesture(): void;
  cancelGesture(): void;
  /** While off, the session ignores the keyboard (camera keys, Delete, undo): a screen or dialog of the editor is up and owns the keys. */
  setKeyboard(on: boolean): void;

  // document
  undo(): void;
  redo(): void;
  deleteSelection(): void;
  /** Applies a command by hand (the screens use this for property edits, resize, symmetry, texture list). */
  command(cmd: import('@threat-command/mapkit').EditCommand): { ok: true; uids: string[] } | { ok: false; message: string };
  save(): Promise<void>;
  saveAs(title: string): Promise<void>;
  revert(): Promise<void>;

  // checks
  validate(mode: 'fast' | 'full'): Promise<void>;
  jumpTo(target: FindingView | EntityRef | [number, number]): void;

  // maps
  refreshLibrary(): Promise<void>;
  open(ref: string): Promise<void>;
  newMap(settings?: Partial<MapGenSettingsV0>): Promise<void>;
  renameMap(id: string, title: string): Promise<void>;
  /** A map of your own goes to the trash, a draft is discarded, and a map in the trash (`trash:<folder>`) is deleted for good. */
  deleteMap(id: string): Promise<void>;
  duplicateMap(id: string): Promise<void>;
  /** Brings a map back from the trash (`trash:<folder>`) into the player's maps. */
  restoreMap(id: string): Promise<void>;
  /** A small picture of a library map, or of the open map with `open`; null when it cannot be read. */
  preview(id: string, size: number): Promise<MapPreview | null>;
  /** A `.tcmap` file of a saved map (`mine:<id>`); throws while `share.available` is false. */
  exportMap(id: string): Promise<{ name: string; bytes: Uint8Array }>;
  /**
   * Checks a `.tcmap` file and saves it into the player's maps. A `Blob` is read only after its size is checked. Refused: throws a sentence the player can read, with nothing
   * written. `ref` is the card's (`mine:<id>`); for a duplicate (the same map is already here) it is the map already here, and nothing is written.
   */
  importMap(file: Uint8Array | Blob): Promise<{ ref: string; title: string; duplicate: boolean }>;
  /** Every map of My maps in one `.tcbackup` file. `skipped` names maps that could not be packed (they need repair) and were left out. */
  backupMaps(): Promise<{ name: string; bytes: Uint8Array; count: number; skipped: { title: string; reason: string }[] }>;
  /**
   * Restores a `.tcbackup`: every map in it is checked like a `.tcmap` and added; nothing is replaced or deleted, and a map already here is skipped. Throws, with nothing
   * written, when the file is not a readable backup.
   */
  restoreMaps(file: Uint8Array | Blob, progress?: (done: number, total: number) => void): Promise<RestoredMap[]>;

  // test-play
  testPlay(opts: TestPlayOptions): Promise<void>;
  /** Pauses or resumes the test game (the test-play menu pauses it while it is open). */
  setTestPlayPaused(paused: boolean): void;
  returnFromTestPlay(): void;

  dispose(): void;
}

export type { MapAnalysis };
