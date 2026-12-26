import type { GraphicsReport } from '@threat-command/client/report/model';

// What the issue reporter asks the app for, and the one registry the map editor fills. Types only plus the registry: no DOM, so tests use it freely.

/** The app's view of itself at the moment of the report (`App.reportFacts()`). */
export interface ReportFacts {
  /** `game`: a world is running; `editor`: the map editor has the frame; `menu`: a shell or setup screen. */
  screen: 'game' | 'editor' | 'menu';
  /** The content set id (`zh`, `2050`, `test-native`...). */
  game: string;
  ui: { kind: string; mode: string | null; theme: string | null; shell: string[] };
  map: { id: string | null; identity: string | null; logicHash: string | null };
  /** The `SimSetup` the running game was started with (null before one). */
  setup: unknown;
  player: { index: number; faction: string | null };
  selection: { ids: number[]; templates: string[] };
  camera: { x: number; y: number; zoom: number; yaw: number };
  editor: unknown | null;
  /** The GPU, the frame cost, the memory estimate, the quality level and the context history; null where there is no 3D view. */
  graphics: GraphicsReport | null;
}

/** What the reporter needs of the app: the facts and the sim client (to pause and to ask for the hash and the command log). */
export interface ReporterApp {
  readonly client: {
    report(pause: boolean): Promise<{ world: boolean; tick: number; hash: string; wasPaused: boolean; contentHash: string | null; commandLog: { tick: number; command: unknown; source: string }[] }>;
    resume(): void;
  };
  reportFacts(): ReportFacts;
  /** Draws the 3D view once, now: the engine keeps no drawing buffer between frames (render/scene.ts), so a screenshot renders its own frame in the same task it reads it. */
  renderNow?(): void;
}

/** Filled by the map editor with a summary of its open document; null elsewhere. */
export const reportSources: { editor: (() => unknown) | null } = { editor: null };
