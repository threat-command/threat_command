// Overlay converter for a ruleset schema bump (docs/formats/overlay.md "Stacking and conflicts", plan 6.5).
//
// `migrateOverlay(doc, toSchemaMajor)`: when `doc.targets.schema` already matches `toSchemaMajor` it returns the document with `migrated: false`.
// Otherwise it rewrites every path in `MOVED_PATHS` (empty in M7: a schema bump that moves no touched path only widens `targets`) and returns
// `migrated: true` with `targets.schema` set to `^<to>`; a document that targets only LATER schemas than `toSchemaMajor` cannot be carried
// back and is the error `targets-mismatch`. Every `gen.rules/N` bump must fill `MOVED_PATHS` for the paths it moves (docs/formats/ruleset.md
// "Schema policy"). Pure.

import type { OverlayIssue, OverlayPatchV1, OverlayV1 } from './overlay.ts';
import { formatPath, parsePath, patternOf } from './overlayPath.ts';
import type { PathStep } from './overlayPath.ts';
import { parseTargetsRange, targetsMatch } from './overlayTargets.ts';

/**
 * A field path that moved when the ruleset went to schema `schema`. `from` and `to` are path PATTERNS of `kind` (`weaponSets[].weapons[].ref`);
 * the selector groups of the old path carry over to the new one in order, so both patterns have the same number of `[]`.
 */
export interface MovedPath { schema: number; kind: string; from: string; to: string }

/**
 * Empty through the GLA milestone: no ruleset schema bump has moved a path an overlay can name. The v3 -> v4 bump (gen.rules/4) added fields and kinds of data but moved nothing,
 * so its entry in the bump list below carries no rewrite: a `^3` overlay is read as `^3 || ^4` and only its `targets` widen (decision M6b-D4). The v4 -> v5 bump (gen.rules/5,
 * the GLA milestone) likewise added fields and component types and moved nothing (decision G-D1): `^3` and `^4` overlays read forward as `^5`. The v5 -> v6 bump (two-paths TP3) adds `gameData.hooks` and moves nothing: `^5` overlays read forward as `^6`.
 */
export const MOVED_PATHS: readonly MovedPath[] = [];

/**
 * The schema bumps whose overlays a LATER schema reads (decision M6b-D4): an overlay whose newest target is `from` is read by a `to` ruleset through `migrateOverlay`
 * (its paths rewritten by the `MOVED_PATHS` rows of that bump, none so far). Any other older target stays a `targets-mismatch`, as in Milestone 7.
 */
export const READ_FORWARD: readonly { from: number; to: number }[] = [{ from: 3, to: 4 }, { from: 4, to: 5 }, { from: 5, to: 6 }];

/** True when an overlay targeting `range` is read by a ruleset of schema `major` although the range does not include it (`READ_FORWARD`). */
export function readsForward(range: string, major: number): boolean {
  const terms = parseTargetsRange(range);
  if (!Array.isArray(terms)) return false;
  const newest = Math.max(...terms.map((t) => (Number.isFinite(t.hi) ? t.hi : t.lo)));
  // the bumps chain: an overlay for ^3 is read by gen.rules/5 through 3 -> 4 -> 5 -> 6 (decision G-D1)
  let at = newest;
  while (at < major) {
    const bump = READ_FORWARD.find((b) => b.from === at);
    if (bump === undefined) return false;
    at = bump.to;
  }
  return at === major && newest < major;
}

function rewrite(patch: OverlayPatchV1, m: MovedPath): OverlayPatchV1 {
  if (patch.op === 'clone' || patch.kind !== m.kind) return patch;
  const steps = parsePath(patch.path);
  if (!Array.isArray(steps)) return patch;
  const fromSteps = m.from.split('.');
  const head = steps.slice(0, fromSteps.length);
  if (head.length < fromSteps.length || patternOf(head) !== m.from) return patch;
  const selectors = head.flatMap((s) => s.selectors);
  let next = 0;
  const moved: PathStep[] = m.to.split('.').map((segment) => {
    const count = segment.split('[]').length - 1;
    const step: PathStep = { name: segment.replaceAll('[]', ''), selectors: selectors.slice(next, next + count) };
    next += count;
    return step;
  });
  return { ...patch, path: formatPath([...moved, ...steps.slice(fromSteps.length)]) };
}

export function migrateOverlay(
  doc: OverlayV1, toSchemaMajor: number, moved: readonly MovedPath[] = MOVED_PATHS,
): { doc: OverlayV1; migrated: boolean } | { error: OverlayIssue } {
  const match = targetsMatch(doc.targets.schema, toSchemaMajor);
  if (typeof match !== 'boolean') return { error: { ...match, overlay: doc.id } };
  if (match) return { doc, migrated: false };
  const terms = parseTargetsRange(doc.targets.schema);
  if (!Array.isArray(terms)) return { error: { ...terms, overlay: doc.id } };
  if (Math.min(...terms.map((t) => t.lo)) > toSchemaMajor) {
    return {
      error: {
        severity: 'error', code: 'targets-mismatch', overlay: doc.id, patch: null, at: 'targets.schema',
        message: `the overlay targets ${JSON.stringify(doc.targets.schema)}, which starts after gen.rules/${toSchemaMajor}: it cannot be carried back`,
      },
    };
  }
  // every schema bump after the overlay's newest target, up to `toSchemaMajor`, rewrites the paths it moved, oldest first
  const newest = Math.max(...terms.map((t) => (Number.isFinite(t.hi) ? t.hi : t.lo)));
  let patches = doc.patches;
  for (const m of moved.filter((x) => x.schema > newest && x.schema <= toSchemaMajor).sort((a, b) => a.schema - b.schema)) patches = patches.map((p) => rewrite(p, m));
  return { doc: { ...doc, targets: { ...doc.targets, schema: `^${toSchemaMajor}` }, patches }, migrated: true };
}
