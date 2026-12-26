// What the reporter remembers while the game runs, so a report can say what just went wrong: the last console errors and warnings, and the recent frame rate.
// Nothing here leaves the page; both are read only when a report is made.
import type { ConsoleEntry, FpsSummary } from './model';

const MAX_MESSAGE = 600;

function show(a: unknown): string {
  if (typeof a === 'string') return a;
  if (a instanceof Error) return `${a.name}: ${a.message}${a.stack ? `\n${a.stack.split('\n').slice(1, 4).join('\n')}` : ''}`;
  try {
    const s = JSON.stringify(a);
    return s === undefined ? String(a) : s;
  } catch {
    return String(a);
  }
}

export const formatConsoleArgs = (args: readonly unknown[]): string => {
  const s = args.map(show).join(' ');
  return s.length > MAX_MESSAGE ? `${s.slice(0, MAX_MESSAGE)}...` : s;
};

interface ConsoleLike { error(...a: unknown[]): void; warn(...a: unknown[]): void }
interface EventsLike { addEventListener(type: string, l: (e: any) => void): void; removeEventListener(type: string, l: (e: any) => void): void }

/** A ring of the last `max` console errors and warnings, plus uncaught errors and unhandled rejections. */
export class ConsoleTap {
  private ring: ConsoleEntry[] = [];
  private restore: (() => void) | null = null;
  constructor(private readonly max = 50, private readonly now: () => number = () => performance.now()) {}

  get entries(): ConsoleEntry[] { return this.ring.map((e) => ({ ...e })); }

  record(level: 'error' | 'warn', message: string): void {
    this.ring.push({ atMs: Math.round(this.now()), level, message: message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE)}...` : message });
    if (this.ring.length > this.max) this.ring.splice(0, this.ring.length - this.max);
  }

  /** Wraps `console.error` and `console.warn` (the originals still run) and listens for `error` and `unhandledrejection`. Installing twice is a no-op. */
  install(con: ConsoleLike, events: EventsLike): void {
    if (this.restore !== null) return;
    const origError = con.error;
    const origWarn = con.warn;
    con.error = (...a: unknown[]): void => { this.record('error', formatConsoleArgs(a)); origError.apply(con, a); };
    con.warn = (...a: unknown[]): void => { this.record('warn', formatConsoleArgs(a)); origWarn.apply(con, a); };
    const onError = (e: { message?: string; filename?: string; lineno?: number }): void => {
      this.record('error', `Uncaught ${e.message ?? 'error'}${e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno ?? 0})` : ''}`);
    };
    const onRejection = (e: { reason?: unknown }): void => { this.record('error', `Unhandled rejection: ${formatConsoleArgs([e.reason])}`); };
    events.addEventListener('error', onError);
    events.addEventListener('unhandledrejection', onRejection);
    this.restore = () => {
      con.error = origError;
      con.warn = origWarn;
      events.removeEventListener('error', onError);
      events.removeEventListener('unhandledrejection', onRejection);
      this.restore = null;
    };
  }

  uninstall(): void { this.restore?.(); }
}

/** Frame times from `requestAnimationFrame`: the fps over the last second, the mean over a window and the slowest frame in it. */
export class FrameMeter {
  private times: number[] = [];
  private last: number | null = null;
  constructor(private readonly keepMs = 10_000) {}

  /** Call once per frame with `performance.now()`. A gap over a second is a hidden tab or a stall, not a frame time, and starts the series again. */
  frame(nowMs: number): void {
    if (this.last !== null && nowMs - this.last > 1000) this.times = [];
    this.last = nowMs;
    this.times.push(nowMs);
    const cut = nowMs - this.keepMs;
    let i = 0;
    while (i < this.times.length && (this.times[i] as number) < cut) i++;
    if (i > 0) this.times.splice(0, i);
  }

  summary(nowMs: number, windowSeconds = 5): FpsSummary | null {
    const from = nowMs - windowSeconds * 1000;
    const t = this.times.filter((x) => x >= from);
    if (t.length < 3) return null;
    const deltas: number[] = [];
    for (let i = 1; i < t.length; i++) deltas.push((t[i] as number) - (t[i - 1] as number));
    const total = (t[t.length - 1] as number) - (t[0] as number);
    const lastSecond = t.filter((x) => x >= nowMs - 1000);
    const cur = lastSecond.length >= 2 ? ((lastSecond.length - 1) * 1000) / ((lastSecond[lastSecond.length - 1] as number) - (lastSecond[0] as number)) : 0;
    const r1 = (x: number): number => Math.round(x * 10) / 10;
    return { current: r1(cur), mean: r1((deltas.length * 1000) / total), min: r1(1000 / Math.max(...deltas)), samples: deltas.length, windowSeconds };
  }
}
