// The issue reporter's data model: what a report holds, how its folder is named, and how its files are made. Pure: no DOM, no Node, so the
// page, the dev store, the CLI and the tests share it (docs/formats/report.md).
export const REPORT_SCHEMA = 'gen.report/1';
export const REPORT_TAGS = ['ui', 'gameplay', 'graphics', 'ai', 'performance', 'crash'] as const;
export type ReportTag = (typeof REPORT_TAGS)[number];

/** The only file names a report folder holds; the dev store refuses any other. */
export const FILE_SCREENSHOT = 'screenshot.png';
export const FILE_ANNOTATED = 'annotated.png';
export const FILE_NOTES = 'notes.md';
export const FILE_CONTEXT = 'context.json';
export const FILE_COMMANDS = 'commands.json';
export const REQUIRED_FILES: readonly string[] = [FILE_SCREENSHOT, FILE_ANNOTATED, FILE_NOTES, FILE_CONTEXT];
export const ALLOWED_FILES: readonly string[] = [...REQUIRED_FILES, FILE_COMMANDS];

export interface ConsoleEntry { atMs: number; level: 'error' | 'warn'; message: string }
export interface FpsSummary { current: number; mean: number; min: number; samples: number; windowSeconds: number }

/** One command of the sim's log (`World.commandLog()`): the tick it was applied on, the command and who issued it. */
export interface LoggedCommandJson { tick: number; command: unknown; source: string }

/** What the 3D view ran on and how it ran (issue report, `graphics`): the GPU, what a frame cost, the GPU memory the engine holds, the quality level, and the WebGL context's history. */
export interface GraphicsReport {
  gpu: { renderer: string; vendor: string; version: string; /** False when the browser only gave the masked strings. */ unmasked: boolean };
  render: { width: number; height: number; scale: number };
  frame: { cpuMs: number; gpuMs: number | null; drawCalls: number; activeMeshes: number; activeIndices: number };
  /** The engine's estimate of GPU memory (Babylon's texture cache, render targets, buffers), MB, and the largest rows of it. */
  memoryMb: number;
  memoryRows: { what: string; count: number; mb: number }[];
  quality: { enabled: boolean; level: number; name: string; steps: { down: number; up: number }; meanMs: number };
  context: { state: string; losses: number; restores: number; recoveries: number; replacements: number; lastMs: number; events: { at: string; kind: string; note?: string; /** On `lost`: the page's state at that moment (memory estimate, quality step, frame times, heap, contexts made). */ facts?: Record<string, unknown> }[] };
  /** The flight recorder (apps/game/src/flight, docs/client/context-loss.md): which kind of loss, the contexts and canvases, the last seconds frame by frame. Absent in reports from before it existed. */
  flight?: FlightSnapshot;
}

/** What kind of loss this was, from the contexts' loss times (`flight/lossKind.ts`). */
export type LossKind = 'none' | 'gpu-process-lost' | 'evicted' | 'single-context-lost' | 'sole-context-lost' | 'partial-loss' | 'webgl-blocked' | 'forced-by-page';

export interface FlightContext {
  id: number;
  api: string;
  /** What its canvas is for (`main-view`, `minimap`, `cameo`...; `untagged` carries the creation site in `site`). */
  role: string;
  site?: string;
  madeAtMs: number;
  /** Page time (ms) of the first `webglcontextlost` event or of the poll that found it lost. */
  lostAtMs: number | null;
  restoredAtMs: number | null;
  lostNow: boolean;
  /** Found lost by polling with no event (an eviction does not always send one). */
  silent: boolean;
  /** `WEBGL_lose_context.loseContext()` was called on it by the page. */
  forced: boolean;
  statusMessage: string | null;
  canvasW: number | null;
  canvasH: number | null;
}

export interface FlightCanvasRole { role: string; created: number; alive: number; gl: number; twoD: number; megapixels: number }

export interface FlightProbe {
  atMs: number;
  /** Null before any loss. */
  afterLossMs: number | null;
  outcome: 'ok' | 'lost-at-once' | 'no-context' | 'skipped';
  note?: string;
}

export interface FlightVerdict {
  kind: LossKind;
  /** One readable sentence. */
  summary: string;
  firstLostAtMs: number | null;
  lostCount: number;
  contextCount: number;
  /** WebGL contexts alive when the first one went (an estimate: the page cannot see ones the browser freed). */
  liveBefore: number;
  /** Time between the first and the last loss of the first burst. */
  spreadMs: number | null;
}

export interface FlightEvent {
  tMs: number;
  /** `tex`, `rb`, `shader`, `rt`, `quality`, `resize`, `display`, `visibility`, `focus`, `fullscreen`, `lifecycle`, `ctx`, `probe`, `note`. */
  kind: string;
  data: Record<string, string | number | boolean | null>;
}

export interface FlightFrames {
  fields: string[];
  /** `fields.length` numbers a frame, oldest first. */
  flat: number[];
  count: number;
  spanMs: number;
}

export interface FlightSample { tMs: number; heapMb: number | null; domCanvases: number; glLive: number; gpuMb: number | null; textures: number | null }

export interface FlightEnv {
  dpr: number;
  innerWidth: number;
  innerHeight: number;
  screenWidth: number;
  screenHeight: number;
  screenX: number;
  screenY: number;
  fullscreen: boolean;
  visibility: string;
  focused: boolean;
  renderWidth: number | null;
  renderHeight: number | null;
  quality: string | null;
}

/** The part of the recorder that is read at one moment: the last frames and events up to `atMs`. */
export interface FlightWindow {
  atMs: number;
  frames: FlightFrames;
  events: FlightEvent[];
  samples: FlightSample[];
  env: FlightEnv;
}

export interface FlightSnapshot {
  version: 1;
  sessionId: string;
  startedAt: string;
  userAgent: string;
  /** Page time (ms) the snapshot was taken. */
  atMs: number;
  verdict: FlightVerdict;
  contexts: FlightContext[];
  canvases: { created: number; alive: number; collected: number; inDom: number; roles: FlightCanvasRole[] };
  probes: FlightProbe[];
  /** Page lifetime totals. */
  totals: { uploads: number; uploadMb: number; shaderLinks: number; renderbuffers: number; events: number; frames: number };
  /** The recorder as it is now. */
  now: FlightWindow;
  /** The same, frozen when the first context loss was seen: the 15 s of frames and 60 s of events before it. */
  atFirstLoss: FlightWindow | null;
}

export interface PreviousSession {
  /** `no-clean-close`: the page was running when the browser last heard from it. `lost-unreported`: it lost its context and closed before the report went. */
  ended: 'no-clean-close' | 'lost-unreported';
  sessionId: string;
  startedAt: string;
  lastSavedAt: string;
  flight: FlightSnapshot;
}

export interface ReportContext {
  schema: typeof REPORT_SCHEMA;
  createdAt: string;
  url: string;
  /** The content set id: `zh`, `2050`, `test-native`, `fixture`... */
  game: string;
  /** What was on screen: `game`, `editor`, `menu` (a shell or the setup screen), `door` (the front door). */
  screen: string;
  /** `shell`: the last few events of the shell UI (screens opened), which say whether a menu was up. */
  ui: { kind: string; mode: string | null; theme: string | null; shell: string[] };
  map: { id: string | null; logicHash: string | null; seed: number | null; identity: string | null };
  /** Null where no sim ran (the door, a menu, the editor). */
  sim: null | {
    tick: number;
    /** The world's state hash at `tick`: `World.hash()` as 8 hex digits. A replay of `commands.json` to `tick` must reach it. */
    worldHash: string;
    /** True when the game was already paused when the shortcut was pressed (the dialog then leaves it paused). */
    pausedBefore: boolean;
    contentHash: string | null;
    commandCount: number;
    commandsFile: typeof FILE_COMMANDS;
    /** The setup the game was started with, large payloads (rulesets, map bytes) replaced by their sizes. */
    setup: unknown;
  };
  player: { index: number | null; faction: string | null };
  selection: { ids: number[]; templates: string[] };
  camera: { x: number; y: number; zoom: number; yaw: number } | null;
  viewport: { width: number; height: number; dpr: number; screenWidth: number; screenHeight: number };
  build: { id: string; gitSha: string | null; dirty: boolean | null };
  console: ConsoleEntry[];
  fps: FpsSummary | null;
  /** Null at the front door and anywhere no 3D view exists. */
  graphics: GraphicsReport | null;
  editor: unknown | null;
  /** The flight recorder's record of an earlier page of this browser that ended without a clean close (a tab crash, a killed browser) or lost its context and never reported it. Sent once, with the next report. */
  previousSession?: PreviousSession;
  capture: { width: number; height: number; webgl: boolean; dom: 'ok' | 'failed' | 'none'; domProblem: string | null };
  report: { tags: ReportTag[]; notes: string; annotations: number };
}

/** `YYYYMMDD-HHMMSS` in the machine's local time. */
export function reportStamp(d: Date): string {
  const p = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `${p(d.getFullYear(), 4)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A folder-name slug from the notes' first words (or the tags, or `report`): `[a-z0-9-]`, at most 40 characters. */
export function slugOf(notes: string, tags: readonly string[] = []): string {
  const fromText = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  let slug = fromText(notes.trim().split('\n')[0]?.split(/\s+/).slice(0, 6).join(' ') ?? '').slice(0, 40).replace(/-+$/g, '');
  if (slug === '') slug = fromText(tags.join(' ')).slice(0, 40).replace(/-+$/g, '');
  return slug === '' ? 'report' : slug;
}

export const isReportId = (id: string): boolean => /^\d{8}-\d{6}-[a-z0-9][a-z0-9-]{0,39}(-\d{1,3})?$/.test(id);

export function notesMarkdown(notes: string, tags: readonly string[]): string {
  const body = notes.trim();
  return `Tags: ${tags.length === 0 ? '(none)' : tags.join(', ')}\n\n${body === '' ? '(no notes)' : body}\n`;
}

/**
 * A copy of a JSON-like value with its bulky parts replaced by their size: byte arrays, strings over `maxString` characters, arrays over `maxItems` entries and
 * objects over `maxKeys` keys. The sim setup of a real game carries the whole ruleset and the map's height images; the report keeps what identifies the game.
 */
export function summarizeLarge(value: unknown, opts: { maxString?: number; maxItems?: number; maxKeys?: number; maxDepth?: number } = {}, depth = 0): unknown {
  const maxString = opts.maxString ?? 2048;
  const maxItems = opts.maxItems ?? 64;
  const maxKeys = opts.maxKeys ?? 64;
  const maxDepth = opts.maxDepth ?? 8;
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'undefined' || typeof value === 'function' || typeof value === 'symbol') return null;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return value.length > maxString ? { omitted: 'string', length: value.length } : value;
  if (ArrayBuffer.isView(value)) return { omitted: 'bytes', length: value.byteLength };
  if (value instanceof ArrayBuffer) return { omitted: 'bytes', length: value.byteLength };
  if (depth >= maxDepth) return { omitted: 'depth' };
  if (Array.isArray(value)) {
    if (value.length > maxItems) return { omitted: 'array', length: value.length };
    return value.map((v) => summarizeLarge(v, opts, depth + 1));
  }
  if (value instanceof Map) return summarizeLarge(Object.fromEntries(value), opts, depth);
  if (value instanceof Set) return summarizeLarge([...value], opts, depth);
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > maxKeys) return { omitted: 'object', keys: entries.length, first: entries.slice(0, 8).map(([k]) => k) };
  return Object.fromEntries(entries.map(([k, v]) => [k, summarizeLarge(v, opts, depth + 1)]));
}

export interface ReportFilesInput {
  screenshot: Uint8Array;
  annotated: Uint8Array;
  notes: string;
  tags: readonly ReportTag[];
  context: ReportContext;
  /** The sim's command log so far; omitted where no sim ran. */
  commandLog: readonly LoggedCommandJson[] | null;
  modified?: Date;
}

const json = (v: unknown): Uint8Array => new TextEncoder().encode(`${JSON.stringify(v, null, 2)}\n`);

/** The report's files in folder order. `commands.json` is present exactly when the context says a sim ran. */
export function buildReportFiles(input: ReportFilesInput): { name: string; data: Uint8Array; modified?: Date }[] {
  const modified = input.modified ?? new Date(input.context.createdAt);
  const files: { name: string; data: Uint8Array; modified?: Date }[] = [
    { name: FILE_NOTES, data: new TextEncoder().encode(notesMarkdown(input.notes, input.tags)), modified },
    { name: FILE_CONTEXT, data: json(input.context), modified },
    { name: FILE_SCREENSHOT, data: input.screenshot, modified },
    { name: FILE_ANNOTATED, data: input.annotated, modified },
  ];
  if (input.commandLog !== null) files.push({ name: FILE_COMMANDS, data: json({ schema: 'gen.report-commands/1', tick: input.context.sim?.tick ?? null, commands: input.commandLog }), modified });
  return files;
}

/** A log grouped by the tick each command was applied on: replaying is `enqueue` of a tick's commands, then one `step`, for ticks 1 to the report's tick. */
export function commandsByTick(log: readonly LoggedCommandJson[]): Map<number, LoggedCommandJson[]> {
  const out = new Map<number, LoggedCommandJson[]>();
  for (const c of log) {
    const list = out.get(c.tick);
    if (list) list.push(c); else out.set(c.tick, [c]);
  }
  return out;
}

export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
export const isPng = (b: Uint8Array): boolean => b.length > 8 && PNG_SIGNATURE.every((x, i) => b[i] === x);
