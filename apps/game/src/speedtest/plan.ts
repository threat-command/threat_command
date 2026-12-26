// The speed test link (`?speedtest`): the pure part. Which address it starts, the sums, and the text of the results. The run itself (run.ts) is loaded only on that link, so normal play
// never carries or reaches it. docs/client/speed-test.md.

/** The one match and quality every machine is measured on: a generated map with a computer player on both sides, full quality pinned, the governor off, the 3D view a fixed 1920 wide
 *  whatever the window or the screen's scaling, zoomed out as far as a match opens. */
export const SPEEDTEST_QUERY: Readonly<Record<string, string>> = { game: '2050', mapseed: '7', mapsize: 'M', autopilot: 'hard', quality: 'full', aq: '0', res: '1920x1080' };

export const EARLY_TICK = 1500;
export const LATE_TICK = 18000;

export const speedTestRequested = (search: string): boolean => new URLSearchParams(search).has('speedtest');

const nativeSize = (): string => `${Math.round(screen.width * devicePixelRatio)}x${Math.round(screen.height * devicePixelRatio)}`;

/** The query a speed-test page runs on: the fixed match, and nothing else from the link but `speedtest` itself (its value `check` marks a developer's own run in the results)
 *  and `res=native`, which draws the 3D view at the screen's own pixels instead of the fixed 1920 wide. */
export function speedTestSearch(search: string, native: () => string = nativeSize): string {
  const link = new URLSearchParams(search);
  const asked = link.get('res');
  // the second pass sees the size already written in, so a size other than the fixed one is kept
  const res = asked === 'native' ? native() : /^\d{3,4}x\d{3,4}$/.test(asked ?? '') ? (asked as string) : SPEEDTEST_QUERY.res!;
  return `?${new URLSearchParams({ ...SPEEDTEST_QUERY, res, speedtest: link.get('speedtest') || '1' }).toString()}`;
}

export interface Timing {
  frames: number;
  meanMs: number;
  medianMs: number;
  p95Ms: number;
  fps: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Frame intervals (ms) to the figures shown. No frames (a stalled page) is all zeros. */
export function timing(intervals: readonly number[]): Timing {
  if (intervals.length === 0) return { frames: 0, meanMs: 0, medianMs: 0, p95Ms: 0, fps: 0 };
  const s = [...intervals].sort((a, b) => a - b);
  const at = (p: number): number => s[Math.min(s.length - 1, Math.floor(p * s.length))] as number;
  const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  return { frames: intervals.length, meanMs: round1(mean), medianMs: round1(at(0.5)), p95Ms: round1(at(0.95)), fps: round1(1000 / mean) };
}

export interface CaseResult {
  label: string;
  /** The sim's tick when the case began and ended (equal for a frozen match). */
  fromTick: number;
  toTick: number;
  /** Frames drawn back to back, not waiting for the display. */
  uncapped: Timing;
  /** Frames as the player sees them, held to the display's refresh. */
  onScreen: Timing;
  /** Main-thread time inside the scene's render, ms a frame (during the uncapped run). */
  cpuMs: number;
  drawCalls: number;
}

export interface SpeedTestResults {
  agentCheck: boolean;
  build: string;
  gpu: string;
  browser: string;
  os: string;
  window: { width: number; height: number };
  screen: { width: number; height: number };
  devicePixelRatio: number;
  fullScreen: boolean;
  refreshHz: number;
  render: { width: number; height: number };
  quality: { name: string; renderScale: number; samples: number; shadows: boolean; contactShading: boolean };
  cases: CaseResult[];
  /** Anything that makes the figures less trustworthy (the tab was hidden, the graphics context was lost). */
  warnings: string[];
}

const onOff = (b: boolean): string => (b ? 'on' : 'off');

/** The results as plain text: what Copy puts on the clipboard and what is sent. */
export function resultsText(r: SpeedTestResults): string {
  const q = r.quality;
  return [
    `threat_command speed test${r.agentCheck ? ' (developer check run)' : ''}`,
    `GPU: ${r.gpu}`,
    `Browser: ${r.browser} on ${r.os}`,
    `Window: ${r.window.width}x${r.window.height}, device pixel ratio ${r.devicePixelRatio}, screen ${r.screen.width}x${r.screen.height}, ${r.fullScreen ? 'full screen' : 'not full screen'}, display about ${r.refreshHz} Hz`,
    `3D view drawn at ${r.render.width}x${r.render.height}. Quality "${q.name}": render scale ${q.renderScale}, MSAA ${q.samples}x, shadows ${onOff(q.shadows)}, contact shading ${onOff(q.contactShading)}`,
    `Build: ${r.build}`,
    '',
    ...r.cases.map((c) => `${c.label} (tick ${c.fromTick}${c.toTick === c.fromTick ? '' : `-${c.toTick}`}): uncapped ${c.uncapped.meanMs} ms = ${c.uncapped.fps} fps (median ${c.uncapped.medianMs}, 95% ${c.uncapped.p95Ms}); on screen ${c.onScreen.meanMs} ms = ${c.onScreen.fps} fps; CPU ${c.cpuMs} ms; ${c.drawCalls} draw calls`),
    ...(r.warnings.length === 0 ? [] : ['', ...r.warnings.map((w) => `Warning: ${w}`)]),
  ].join('\n');
}
