// The report's context JSON: everything about the moment that a developer needs to reproduce it. Pure functions of plain inputs, so a test builds one from a real sim host
// and the real facts without a browser.
import { REPORT_SCHEMA, summarizeLarge } from '@threat-command/client/report/model';
import type { ConsoleEntry, FpsSummary, LoggedCommandJson, PreviousSession, ReportContext, ReportTag } from '@threat-command/client/report/model';
import type { SimReportState } from '@threat-command/client/report/pauseGate';
import type { ReportFacts } from './facts';

/** The bits of `window` the context reads. */
export interface ReportEnv {
  href: string;
  innerWidth: number;
  innerHeight: number;
  devicePixelRatio: number;
  screenWidth: number;
  screenHeight: number;
  build: { id: string; gitSha: string | null; dirty: boolean | null } | null;
}

export interface ContextInput {
  now: Date;
  env: ReportEnv;
  /** Null at the front door, where no App exists. */
  facts: ReportFacts | null;
  /** The sim at the pause; null where no sim ran. */
  sim: SimReportState | null;
  console: ConsoleEntry[];
  fps: FpsSummary | null;
  capture: { width: number; height: number; webgl: boolean; dom: 'ok' | 'failed' | 'none'; problem: string | null };
  report: { tags: ReportTag[]; notes: string; annotations: number };
  /** The flight recorder's earlier page that ended badly (flight/flightRecorder.ts); null or absent: none. */
  previousSession?: PreviousSession | null;
}

/** The `seed` a setup carries, or null. */
const seedOf = (setup: unknown): number | null => {
  const s = (setup as { seed?: unknown } | null)?.seed;
  return typeof s === 'number' ? s : null;
};

/**
 * The setup the game started with, shrunk to what identifies it: a rules setup carries the whole ruleset (thousands of entries per file) and the map's height images, which the
 * content hash and the map id already name. The seed, spawns, skirmish slots, players and overlays stay.
 */
export function setupSummary(setup: unknown): unknown {
  if (typeof setup !== 'object' || setup === null) return summarizeLarge(setup);
  const s = { ...(setup as Record<string, unknown>) };
  const files = s['files'];
  if (typeof files === 'object' && files !== null) {
    s['files'] = Object.fromEntries(Object.entries(files as Record<string, { entries?: unknown[] }>).map(([k, f]) => [k, { omitted: 'ruleset file', entries: Array.isArray(f?.entries) ? f.entries.length : null }]));
  }
  return summarizeLarge(s, { maxItems: 48, maxKeys: 48, maxString: 512 });
}

export function buildContext(i: ContextInput): ReportContext {
  const f = i.facts;
  return {
    schema: REPORT_SCHEMA,
    createdAt: i.now.toISOString(),
    url: i.env.href,
    game: f?.game ?? 'none',
    screen: f?.screen ?? 'door',
    ui: f === null ? { kind: 'door', mode: null, theme: null, shell: [] } : { kind: f.ui.kind, mode: f.ui.mode, theme: f.ui.theme, shell: f.ui.shell },
    map: { id: f?.map.id ?? null, logicHash: f?.map.logicHash ?? null, seed: seedOf(f?.setup ?? null), identity: f?.map.identity ?? null },
    sim: i.sim === null ? null : {
      tick: i.sim.tick,
      worldHash: i.sim.hash,
      pausedBefore: i.sim.wasPaused,
      contentHash: i.sim.contentHash,
      commandCount: i.sim.commandLog.length,
      commandsFile: 'commands.json',
      setup: setupSummary(f?.setup ?? null),
    },
    player: { index: f?.player.index ?? null, faction: f?.player.faction ?? null },
    selection: { ids: f?.selection.ids ?? [], templates: f?.selection.templates ?? [] },
    camera: f?.camera ?? null,
    viewport: { width: i.env.innerWidth, height: i.env.innerHeight, dpr: i.env.devicePixelRatio, screenWidth: i.env.screenWidth, screenHeight: i.env.screenHeight },
    build: i.env.build ?? { id: 'unknown', gitSha: null, dirty: null },
    console: i.console,
    fps: i.fps,
    graphics: f?.graphics ?? null,
    editor: f?.editor ?? null,
    ...(i.previousSession != null ? { previousSession: i.previousSession } : {}),
    capture: { width: i.capture.width, height: i.capture.height, webgl: i.capture.webgl, dom: i.capture.dom, domProblem: i.capture.problem },
    report: i.report,
  };
}

/** The command log as the report stores it. */
export const commandLogOf = (sim: SimReportState | null): LoggedCommandJson[] | null => (sim === null ? null : sim.commandLog);
