// Changes that no longer apply (plan docs/plans/mod-app.md 7 items 68 and 69, WP-E). The 2050 ruleset is a draft that renames and removes units, so a saved
// mod can name an object, a weapon or a field the ruleset no longer has: `applyOverlays` then refuses the whole overlay (copy-on-write, every error
// collected). The mod app lists those patches ("N changes no longer apply") and offers to drop exactly them. Separately, a profile made against another
// compiled base (`madeAgainst.contentHash`) still applies but may read differently: the base-changed banner says so. Pure, no DOM.

import { applyOverlays } from '@threat-command/packs';
import type { OverlayIssue, OverlayPatchV1, OverlayV1 } from '@threat-command/packs';
import type { ModWorkspace } from './edits';

export interface BrokenPatch {
  /** Index in `overlay.patches`. */
  index: number;
  patch: OverlayPatchV1;
  code: string;
  message: string;
}

export interface BrokenReport {
  /** The overlay applies as it is. */
  ok: boolean;
  /** Patches the ruleset refuses, in patch order, one entry per patch (its first error). */
  broken: BrokenPatch[];
  /** Errors about the document rather than one patch (`targets-mismatch`, a bad id): dropping patches cannot fix these. */
  document: OverlayIssue[];
}

/** What is wrong with an overlay over this game's ruleset. */
export function brokenReport(ws: Pick<ModWorkspace, 'base'>, overlay: OverlayV1): BrokenReport {
  if (overlay.patches.length === 0) return { ok: true, broken: [], document: [] };
  const r = applyOverlays(ws.base, [overlay]);
  if (r.ok) return { ok: true, broken: [], document: [] };
  const broken: BrokenPatch[] = [];
  const document: OverlayIssue[] = [];
  for (const e of r.errors) {
    if (e.severity !== 'error') continue;
    if (e.patch === null || e.patch < 0 || e.patch >= overlay.patches.length) { document.push(e); continue; }
    if (broken.some((b) => b.index === e.patch)) continue;
    broken.push({ index: e.patch, patch: overlay.patches[e.patch] as OverlayPatchV1, code: e.code, message: e.message });
  }
  broken.sort((a, b) => a.index - b.index);
  return { ok: false, broken, document };
}

export type DropOutcome =
  | { ok: true; overlay: OverlayV1; dropped: OverlayPatchV1[] }
  | { ok: false; message: string; issues: OverlayIssue[] };

/**
 * Drops the patches the ruleset refuses. A patch that only failed because an earlier one was refused (a field of a clone whose source is gone) is refused on the
 * next pass and dropped too, so this repeats until the overlay applies. Fails, changing nothing, when a document-level error remains.
 */
export function dropBroken(ws: Pick<ModWorkspace, 'base'>, overlay: OverlayV1): DropOutcome {
  let current = overlay;
  const dropped: OverlayPatchV1[] = [];
  for (let pass = 0; pass <= overlay.patches.length; pass++) {
    const rep = brokenReport(ws, current);
    if (rep.ok) return { ok: true, overlay: current, dropped };
    if (rep.document.length > 0 || rep.broken.length === 0) {
      const issues = rep.document.length > 0 ? rep.document : [];
      return { ok: false, message: issues[0]?.message ?? 'the mod does not apply and no single change is at fault', issues };
    }
    const bad = new Set(rep.broken.map((b) => b.index));
    dropped.push(...rep.broken.map((b) => b.patch));
    current = { ...current, patches: current.patches.filter((_, i) => !bad.has(i)) };
  }
  return { ok: false, message: 'the mod still does not apply', issues: [] };
}
