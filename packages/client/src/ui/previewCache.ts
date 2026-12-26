// The skirmish screens' map previews (setup, map select, load): each map's preview is built once and kept. A build that fails is not kept as "no
// preview": it is asked for again after a pause, up to `MAX_PREVIEW_TRIES` builds in all, so one failed read does not leave the map blank for the
// rest of the session (solar.io, 2026-10-23: "the maps don't preview most of the time"). Every failure is reported (console, so an issue report has it).

export const MAX_PREVIEW_TRIES = 3;
/** The pause before the next try, times the number of failures so far. */
export const PREVIEW_RETRY_MS = 1500;

export type PreviewState<T> = { kind: 'ready'; value: T } | { kind: 'loading' } | { kind: 'failed'; error: string };

export interface PreviewCacheHooks {
  /** A build finished or a retry is due: the screen draws again (and so asks again). */
  changed(id: string): void;
  /** One failed build, for the console and issue reports. */
  report?(id: string, error: string, tries: number): void;
  /** `setTimeout`, replaceable in tests. */
  later?(fn: () => void, ms: number): void;
}

export class PreviewCache<T> {
  private readonly ready = new Map<string, T>();
  private readonly busy = new Set<string>();
  private readonly fails = new Map<string, { tries: number; error: string; waiting: boolean }>();

  constructor(private readonly build: (id: string) => Promise<T>, private readonly hooks: PreviewCacheHooks) {}

  /** The preview of `id`; starts its build when there is none yet and no failure is waiting out its pause. */
  get(id: string): PreviewState<T> {
    const v = this.ready.get(id);
    if (v !== undefined) return { kind: 'ready', value: v };
    if (this.busy.has(id)) return { kind: 'loading' };
    const f = this.fails.get(id);
    if (f !== undefined && f.tries >= MAX_PREVIEW_TRIES) return { kind: 'failed', error: f.error };
    if (f !== undefined && f.waiting) return { kind: 'loading' };
    this.start(id);
    return { kind: 'loading' };
  }

  private start(id: string): void {
    this.busy.add(id);
    let p: Promise<T>;
    try { p = this.build(id); } catch (e) { p = Promise.reject(e); }
    p.then(
      (v) => { this.busy.delete(id); this.fails.delete(id); this.ready.set(id, v); this.hooks.changed(id); },
      (e: unknown) => {
        this.busy.delete(id);
        const error = e instanceof Error ? e.message : String(e);
        const tries = (this.fails.get(id)?.tries ?? 0) + 1;
        const f = { tries, error, waiting: tries < MAX_PREVIEW_TRIES };
        this.fails.set(id, f);
        this.hooks.report?.(id, error, tries);
        if (f.waiting) (this.hooks.later ?? ((fn, ms) => void setTimeout(fn, ms)))(() => { f.waiting = false; this.hooks.changed(id); }, PREVIEW_RETRY_MS * tries);
        this.hooks.changed(id);
      },
    );
  }
}
