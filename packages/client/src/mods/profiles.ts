// Profile and favourite operations on a `ModState` (plan docs/plans/mod-app.md 7 items 38 and 42 to 47). Each returns a new state; none touches a store.
// A profile id is an overlay id (`OVERLAY_ID_PATTERN`): new ones come from `uniqueId(slugId(label))`.

import { OVERLAY_ID_PATTERN } from '@threat-command/packs';
import type { OverlayV1 } from '@threat-command/packs';
import { newOverlay, slugId } from '../tuning/model';
import { profileOf } from './modState';
import type { ModProfile, ModState } from './modState';
import { recordStep, versionFor } from './history';
import type { ModHistoryEntry } from './modState';

/** `base`, or `base-2`, `base-3` ... the first id no profile has; `fallback` when the label has no usable letters. */
export function uniqueId(state: ModState, base: string, fallback = 'mod'): string {
  const root = base === '' ? fallback : base.slice(0, 60);
  let id = root;
  for (let n = 2; state.profiles.some((p) => p.overlay.id === id); n++) id = `${root}-${n}`;
  return id;
}

const replaceProfile = (state: ModState, id: string, next: ModProfile): ModState => ({ ...state, profiles: state.profiles.map((p) => (p.overlay.id === id ? next : p)) });

/** A new empty profile for a game's pack, made active. */
export function addProfile(state: ModState, label: string, pack: string, schema: string, now: string): ModState {
  const id = uniqueId(state, slugId(label));
  const overlay: OverlayV1 = { ...newOverlay(id, label.trim() === '' ? id : label.trim(), pack, schema, () => now), source: { tool: 'mod-app', ref: null, exportedAt: now } };
  return recordStep({ ...state, profiles: [...state.profiles, { overlay, updatedAt: now }], active: id }, { kind: 'profile', title: 'New profile', detail: overlay.label, changes: 0, profile: id }, now);
}

/** A profile with its new overlay (an edit's result). The `updatedAt` moves; history is the caller's (`recordStep`). */
export function withOverlay(state: ModState, overlay: OverlayV1, now: string): ModState {
  if (profileOf(state, overlay.id) === null) throw new Error(`no profile ${overlay.id}`);
  return replaceProfile(state, overlay.id, { overlay, updatedAt: now });
}

/** Adds a profile made elsewhere (Import). An id already in use gets a `-2` suffix. Not made active. */
export function importProfile(state: ModState, overlay: OverlayV1, now: string): { state: ModState; id: string } {
  const id = OVERLAY_ID_PATTERN.test(overlay.id) && !state.profiles.some((p) => p.overlay.id === overlay.id) ? overlay.id : uniqueId(state, overlay.id);
  const next: OverlayV1 = { ...overlay, id };
  return { state: recordStep({ ...state, profiles: [...state.profiles, { overlay: next, updatedAt: now }] }, { kind: 'import', title: 'Imported profile', detail: next.label, changes: next.patches.length, profile: id, overlay: next }, now), id };
}

export function duplicateProfile(state: ModState, id: string, now: string): ModState {
  const src = profileOf(state, id);
  if (src === null) throw new Error(`no profile ${id}`);
  const copyId = uniqueId(state, `${id}-copy`.slice(0, 60));
  const overlay: OverlayV1 = { ...src.overlay, id: copyId, label: `${src.overlay.label} copy`, patches: src.overlay.patches.map((p) => ({ ...p })) };
  return recordStep({ ...state, profiles: [...state.profiles, { overlay, updatedAt: now }] }, { kind: 'profile', title: 'Duplicated profile', detail: src.overlay.label, changes: 0, profile: copyId }, now);
}

/** Renames the label only: the id (and so the file name and `active`) stays. */
export function renameProfile(state: ModState, id: string, label: string, now: string): ModState {
  const p = profileOf(state, id);
  if (p === null) throw new Error(`no profile ${id}`);
  const trimmed = label.trim();
  if (trimmed === '') throw new RangeError('a profile needs a name');
  return recordStep(replaceProfile(state, id, { overlay: { ...p.overlay, label: trimmed }, updatedAt: now }), { kind: 'profile', title: 'Renamed profile', detail: `${p.overlay.label} -> ${trimmed}`, changes: 0, profile: id }, now);
}

/** Deletes a profile; when it was active the game goes back to Vanilla. Its versions go with it. */
export function deleteProfile(state: ModState, id: string, now: string): ModState {
  const p = profileOf(state, id);
  if (p === null) return state;
  const next: ModState = { ...state, profiles: state.profiles.filter((q) => q.overlay.id !== id), active: state.active === id ? null : state.active, versions: state.versions.filter((v) => v.profile !== id) };
  return recordStep(next, { kind: 'profile', title: 'Deleted profile', detail: p.overlay.label, changes: 0, profile: null }, now);
}

/** Makes a profile the one the game plays. */
export function setActive(state: ModState, id: string, now: string): ModState {
  const p = profileOf(state, id);
  if (p === null) throw new Error(`no profile ${id}`);
  if (state.active === id) return state;
  return recordStep({ ...state, active: id }, { kind: 'profile', title: 'Loaded profile', detail: p.overlay.label, changes: 0, profile: id }, now);
}

/** Puts a History entry's version back as its profile's overlay. Null when the version was pruned or the profile deleted. */
export function restoreEntry(state: ModState, entry: ModHistoryEntry, now: string): ModState | null {
  const v = versionFor(state, entry);
  if (v === null || profileOf(state, v.profile) === null) return null;
  const restored = replaceProfile(state, v.profile, { overlay: v.overlay, updatedAt: now });
  return recordStep(restored, { kind: 'profile', title: 'Restored version', detail: entry.title, changes: v.overlay.patches.length, profile: v.profile, overlay: v.overlay }, now);
}

export function toggleFavorite(state: ModState, objectId: string): ModState {
  return { ...state, favorites: state.favorites.includes(objectId) ? state.favorites.filter((f) => f !== objectId) : [...state.favorites, objectId] };
}
