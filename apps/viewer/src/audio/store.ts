// solar.io's review on the page: optimistic edits, saved in order through the dev-server store, with Undo.
import { applyPatch, emptyReview, parseReviewDoc, restorePatch } from './review';
import type { ReviewDoc, ReviewEntry, ReviewPatch } from './review';

export interface SaveState { state: 'idle' | 'saving' | 'saved' | 'failed'; message?: string }

export interface ReviewTransport {
  load(): Promise<ReviewDoc>;
  put(id: string, patch: ReviewPatch): Promise<void>;
  bulk(ids: string[], patch: ReviewPatch): Promise<void>;
}

const BULK_CHUNK = 5000;

async function failure(res: Response): Promise<Error> {
  const text = (await res.text().catch(() => '')).slice(0, 200);
  return new Error(`${res.status} ${text || res.statusText}`);
}

/** The dev-server endpoints (apps/viewer/dev/audioLibraryPlugin.ts). */
export function httpTransport(base = '/__audio/review'): ReviewTransport {
  const headers = { 'Content-Type': 'application/json', 'X-Gen-Audio-Write': '1' };
  return {
    async load() {
      const res = await fetch(base, { cache: 'no-store' });
      if (!res.ok) throw await failure(res);
      const doc = parseReviewDoc(await res.text());
      if ('error' in doc) throw new Error(doc.error);
      return doc;
    },
    async put(id, patch) {
      const res = await fetch(`${base}/${encodeURIComponent(id)}`, { method: 'PUT', headers, body: JSON.stringify(patch) });
      if (!res.ok) throw await failure(res);
    },
    async bulk(ids, patch) {
      for (let i = 0; i < ids.length; i += BULK_CHUNK) {
        const res = await fetch(`${base}/bulk`, { method: 'POST', headers, body: JSON.stringify({ ids: ids.slice(i, i + BULK_CHUNK), patch }) });
        if (!res.ok) throw await failure(res);
      }
    },
  };
}

interface UndoStep { label: string; before: Map<string, ReviewEntry | undefined> }

export class ReviewStore {
  doc: ReviewDoc = emptyReview();
  save: SaveState = { state: 'idle' };
  onChange: (() => void) | null = null;
  onSave: ((s: SaveState) => void) | null = null;
  private readonly undoStack: UndoStep[] = [];
  private queue: Promise<void> = Promise.resolve();
  private failed: Array<{ ids: string[]; patch: ReviewPatch }> = [];
  private inFlight = 0;

  constructor(private readonly transport: ReviewTransport, private readonly clock: () => string = () => new Date().toISOString()) {}

  async load(): Promise<void> {
    this.doc = await this.transport.load();
    this.onChange?.();
  }

  get canUndo(): boolean { return this.undoStack.length > 0; }
  get undoLabel(): string | undefined { return this.undoStack[this.undoStack.length - 1]?.label; }

  /** Applies a patch locally at once and saves it in the background, in order. */
  change(ids: readonly string[], patch: ReviewPatch, label: string): void {
    if (ids.length === 0) return;
    const before = new Map<string, ReviewEntry | undefined>();
    for (const id of ids) { const e = this.doc.items[id]; before.set(id, e ? { ...e } : undefined); }
    applyPatch(this.doc, ids, patch, this.clock());
    this.undoStack.push({ label, before });
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.onChange?.();
    this.send([...ids], patch);
  }

  /** Puts the last change back exactly; returns its label, or null when there is nothing to undo. */
  undo(): string | null {
    const step = this.undoStack.pop();
    if (!step) return null;
    const groups = new Map<string, string[]>();
    for (const [id, entry] of step.before) {
      const key = JSON.stringify(restorePatch(entry));
      const g = groups.get(key);
      if (g) g.push(id); else groups.set(key, [id]);
    }
    for (const [key, ids] of groups) {
      const patch = JSON.parse(key) as ReviewPatch;
      for (const id of ids) {
        const before = step.before.get(id);
        if (before) this.doc.items[id] = { ...before };
        else delete this.doc.items[id];
      }
      this.send(ids, patch);
    }
    this.onChange?.();
    return step.label;
  }

  /** Sends every change that failed again, in its original order. */
  retry(): void {
    const again = this.failed.splice(0);
    for (const f of again) this.send(f.ids, f.patch);
  }

  private setSave(s: SaveState): void { this.save = s; this.onSave?.(s); }

  private send(ids: string[], patch: ReviewPatch): void {
    this.inFlight++;
    this.setSave({ state: 'saving' });
    this.queue = this.queue.then(async () => {
      let error: string | undefined;
      try {
        if (ids.length === 1) await this.transport.put(ids[0]!, patch);
        else await this.transport.bulk(ids, patch);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        this.failed.push({ ids, patch });
      }
      this.inFlight--;
      if (error !== undefined) this.setSave({ state: 'failed', message: error });
      else if (this.inFlight === 0) this.setSave(this.failed.length ? { state: 'failed', message: this.save.message } : { state: 'saved' });
    });
  }

  /** Resolves when everything sent so far has been answered (tests). */
  settled(): Promise<void> { return this.queue; }
}

