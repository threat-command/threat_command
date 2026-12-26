// Reading and writing `gen.modstate/0` text (docs/formats/modstate.md). Kept apart from `modState.ts` because this side imports @threat-command/packs at run time
// (`stableJson`, `validateOverlay`), which the Node-side dev store cannot do (see the header of modState.ts).

import { stableJson, validateOverlay } from '@threat-command/packs';
import { canonicalOverlay } from '../tuning/storage';
import { describeModStateIssues, validateModState } from './modState';
import type { ModHistoryEntry, ModState, ModStateIssue } from './modState';

/** The bytes a store writes: `stableJson` in the documented key order, every overlay in its canonical key order (2-space indent, one trailing newline). */
export function serializeModState(state: ModState): string {
  const history = state.history.map((h): ModHistoryEntry => ({
    at: h.at, kind: h.kind, title: h.title, detail: h.detail, profile: h.profile, changes: h.changes, ...(h.stackHash !== undefined ? { stackHash: h.stackHash } : {}),
  }));
  return stableJson({
    schema: state.schema, game: state.game, rev: state.rev, active: state.active,
    profiles: state.profiles.map((p) => ({ overlay: canonicalOverlay(p.overlay), updatedAt: p.updatedAt })),
    favorites: state.favorites,
    history,
    versions: state.versions.map((v) => ({ hash: v.hash, profile: v.profile, at: v.at, overlay: canonicalOverlay(v.overlay) })),
    settings: {
      density: state.settings.density, visible: state.settings.visible, filtersOpen: state.settings.filtersOpen, inspectOpen: state.settings.inspectOpen,
      bulkOpen: state.settings.bulkOpen, allObjects: state.settings.allObjects, thousands: state.settings.thousands, confirm: state.settings.confirm,
      ...(state.settings.highlight !== undefined ? { highlight: state.settings.highlight } : {}),
    },
  });
}

export type ParsedModState = { ok: true; state: ModState } | { ok: false; message: string; issues: ModStateIssue[] };

/** Parses and validates a `gen.modstate/0` text (a store's file, an Import backup). */
export function parseModStateText(text: string): ParsedModState {
  let doc: unknown;
  try { doc = JSON.parse(text); } catch (e) { return { ok: false, message: `not JSON: ${e instanceof Error ? e.message : String(e)}`, issues: [] }; }
  const issues = validateModState(doc, validateOverlay);
  if (issues.length > 0) return { ok: false, message: describeModStateIssues(issues), issues };
  return { ok: true, state: doc as ModState };
}
