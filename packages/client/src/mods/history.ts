// History and undo versions (plan docs/plans/mod-app.md 7 items 55 and 56): every step the mod app takes is a `ModHistoryEntry` (newest last, capped at 500),
// and the overlay a step produced is kept as a `ModVersion` (the last 50, within a byte budget) so History can restore it. Pure: the caller passes the time.

import { stackHash } from '@threat-command/packs';
import type { OverlayV1 } from '@threat-command/packs';
import { HISTORY_CAP, VERSIONS_CAP } from './modState';
import type { ModHistoryEntry, ModHistoryKind, ModState, ModVersion } from './modState';

/** The versions kept in a state stay under this many bytes of JSON, so a saved state stays well under the store's 1 MB cap. */
export const VERSIONS_BYTE_BUDGET = 600_000;

export interface Step {
  kind: ModHistoryKind;
  title: string;
  detail?: string;
  /** Field changes the step made (0 when none). */
  changes: number;
  /** The profile (overlay id) it happened in. */
  profile: string | null;
  /** The profile's overlay after the step: kept as a restorable version. */
  overlay?: OverlayV1;
}

/** Drops the oldest versions until at most `VERSIONS_CAP` remain and their JSON fits `budget`. The newest is always kept. */
export function pruneVersions(versions: readonly ModVersion[], budget = VERSIONS_BYTE_BUDGET): ModVersion[] {
  const kept = versions.slice(-VERSIONS_CAP);
  let size = kept.reduce((n, v) => n + JSON.stringify(v).length, 0);
  while (kept.length > 1 && size > budget) {
    const dropped = kept.shift() as ModVersion;
    size -= JSON.stringify(dropped).length;
  }
  return kept;
}

/** Appends a step to History (and its overlay to the versions). The input state is never changed. */
export function recordStep(state: ModState, step: Step, now: string): ModState {
  const hash = step.overlay === undefined ? undefined : stackHash([step.overlay]);
  const entry: ModHistoryEntry = { at: now, kind: step.kind, title: step.title, detail: step.detail ?? '', profile: step.profile, changes: step.changes, ...(hash !== undefined ? { stackHash: hash } : {}) };
  const history = [...state.history, entry].slice(-HISTORY_CAP);
  let versions = state.versions;
  if (step.overlay !== undefined && hash !== undefined && step.profile !== null && !versions.some((v) => v.hash === hash && v.profile === step.profile)) {
    versions = pruneVersions([...versions, { hash, profile: step.profile, at: now, overlay: step.overlay }]);
  }
  return { ...state, history, versions };
}

/** The version a History entry can restore (its `stackHash`), or null once it has been pruned. */
export function versionFor(state: ModState, entry: ModHistoryEntry): ModVersion | null {
  if (entry.stackHash === undefined) return null;
  return state.versions.find((v) => v.hash === entry.stackHash && v.profile === entry.profile) ?? null;
}

/** Whether the entry can be restored (its version is still kept and its profile still exists). */
export const canRestore = (state: ModState, entry: ModHistoryEntry): boolean =>
  versionFor(state, entry) !== null && state.profiles.some((p) => p.overlay.id === entry.profile);
