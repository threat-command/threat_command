// solar.io's review of the audio library (format gen.audio-review/1): one entry per catalogue id, holding only what he changed.
// Shared by the page (optimistic updates) and the dev-server store (apps/viewer/dev/audioLibraryPlugin.ts), so both merge a
// patch the same way. Browser-safe: no Node imports.

export const REVIEW_FORMAT = 'gen.audio-review/1';

export interface ReviewEntry {
  rating?: number;
  favorite?: boolean;
  category?: string;
  subcategory?: string;
  note?: string;
  updated: string;
}

export interface ReviewDoc {
  format: typeof REVIEW_FORMAT;
  items: Record<string, ReviewEntry>;
}

/** A change to one entry. A field set to null is cleared; a field left out is kept. */
export interface ReviewPatch {
  rating?: number | null;
  favorite?: boolean | null;
  category?: string | null;
  subcategory?: string | null;
  note?: string | null;
}

export const PATCH_FIELDS = ['rating', 'favorite', 'category', 'subcategory', 'note'] as const;
type PatchField = (typeof PATCH_FIELDS)[number];

export const MAX_ID_LENGTH = 512;
export const MAX_NOTE_LENGTH = 2000;
const CATEGORY_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const FORBIDDEN_IDS = new Set(['__proto__', 'constructor', 'prototype']);

export function emptyReview(): ReviewDoc {
  return { format: REVIEW_FORMAT, items: Object.create(null) as Record<string, ReviewEntry> };
}

/** Why an item id cannot be a key of the review (null: it can). Ids are catalogue keys, never file paths. */
export function idProblem(id: string): string | null {
  if (id === '') return 'empty id';
  if (id.length > MAX_ID_LENGTH) return `id longer than ${MAX_ID_LENGTH} characters`;
  if (FORBIDDEN_IDS.has(id)) return 'reserved id';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(id)) return 'control character in id';
  return null;
}

/** Checks a patch from the network. Unknown fields and wrong types are refused, so a typo never silently does nothing. */
export function validatePatch(raw: unknown): { patch: ReviewPatch } | { error: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: 'patch is not an object' };
  const out: ReviewPatch = {};
  const fields = Object.keys(raw);
  if (fields.length === 0) return { error: 'empty patch' };
  for (const key of fields) {
    if (!(PATCH_FIELDS as readonly string[]).includes(key)) return { error: `unknown field "${key}"` };
    const v = (raw as Record<string, unknown>)[key];
    const field = key as PatchField;
    if (v === null) { out[field] = null; continue; }
    switch (field) {
      case 'rating':
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 5) return { error: 'rating must be an integer 1-5 or null' };
        out.rating = v;
        break;
      case 'favorite':
        if (typeof v !== 'boolean') return { error: 'favorite must be true, false or null' };
        out.favorite = v;
        break;
      case 'category':
      case 'subcategory':
        if (typeof v !== 'string' || !CATEGORY_ID.test(v)) return { error: `${field} must be a category id or null` };
        out[field] = v;
        break;
      case 'note':
        if (typeof v !== 'string' || v.length > MAX_NOTE_LENGTH) return { error: `note must be a string of at most ${MAX_NOTE_LENGTH} characters or null` };
        out.note = v;
        break;
    }
  }
  return { patch: out };
}

/**
 * The entry after a patch, or undefined when nothing is left in it (the item is back to the catalogue's own state).
 * `favorite: false` and an empty note are stored as absent, so "nothing changed" has one shape.
 */
export function mergeEntry(prev: ReviewEntry | undefined, patch: ReviewPatch, now: string): ReviewEntry | undefined {
  const next: Partial<ReviewEntry> = {};
  if (prev) for (const f of PATCH_FIELDS) if (prev[f] !== undefined) (next as Record<string, unknown>)[f] = prev[f];
  for (const f of PATCH_FIELDS) {
    if (!(f in patch)) continue;
    const v = patch[f];
    if (v === null || v === undefined || (f === 'favorite' && v === false) || (f === 'note' && v === '')) delete next[f];
    else (next as Record<string, unknown>)[f] = v;
  }
  if (PATCH_FIELDS.every((f) => next[f] === undefined)) return undefined;
  return { ...next, updated: now };
}

/** Applies one patch to many ids, in place. Returns the new entries (undefined where an entry was removed). */
export function applyPatch(doc: ReviewDoc, ids: readonly string[], patch: ReviewPatch, now: string): Record<string, ReviewEntry | undefined> {
  const out: Record<string, ReviewEntry | undefined> = Object.create(null) as Record<string, ReviewEntry | undefined>;
  for (const id of ids) {
    const merged = mergeEntry(doc.items[id], patch, now);
    if (merged === undefined) delete doc.items[id];
    else doc.items[id] = merged;
    out[id] = merged;
  }
  return out;
}

/** Reads a review file's text. A file that is not a review document is an error: it is never overwritten. */
export function parseReviewDoc(text: string): ReviewDoc | { error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { error: 'the review file is not valid JSON' }; }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: 'the review file is not a JSON object' };
  const r = raw as { format?: unknown; items?: unknown };
  if (r.format !== REVIEW_FORMAT) return { error: `the review file's format is not ${REVIEW_FORMAT}` };
  if (typeof r.items !== 'object' || r.items === null || Array.isArray(r.items)) return { error: 'the review file has no items object' };
  const doc = emptyReview();
  for (const [id, entry] of Object.entries(r.items as Record<string, unknown>)) {
    if (idProblem(id) !== null || typeof entry !== 'object' || entry === null) continue;
    doc.items[id] = entry as ReviewEntry;
  }
  return doc;
}

/** The patch that puts an entry back exactly as it was (used by Undo). */
export function restorePatch(before: ReviewEntry | undefined): ReviewPatch {
  const p: ReviewPatch = {};
  for (const f of PATCH_FIELDS) (p as Record<string, unknown>)[f] = before?.[f] ?? null;
  return p;
}
