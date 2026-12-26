// What a game starts with (plan docs/plans/mod-app.md 3.6 and 3.7): the active profile of the game's mod state as the overlay stack `SimSetup.overlays` takes.
// Vanilla is the empty stack. A profile written for another game's pack is refused here, the first of the five layers that keep the two games' mods apart.

import type { OverlayV1 } from '@threat-command/packs';
import { activeProfile } from './modState';
import type { ModState } from './modState';

export type StartStack =
  | { ok: true; stack: OverlayV1[]; /** the active profile's label, null for Vanilla */ label: string | null }
  | { ok: false; code: 'pack-mismatch' | 'missing-profile'; message: string };

/**
 * `rulesPack` is the content set's `layout.rules` (`zh-rules`, `u2050-rules`). `state` is null when the game has no saved mods (Vanilla).
 */
export function startStack(state: ModState | null, rulesPack: string): StartStack {
  if (state === null || state.active === null) return { ok: true, stack: [], label: null };
  const profile = activeProfile(state);
  if (profile === null) return { ok: false, code: 'missing-profile', message: `the active mod "${state.active}" is not among the saved profiles` };
  const pack = profile.overlay.targets.pack;
  if (pack !== rulesPack) return { ok: false, code: 'pack-mismatch', message: `the mod "${profile.overlay.label}" is made for ${pack}, this game plays ${rulesPack}` };
  return { ok: true, stack: [profile.overlay], label: profile.overlay.label };
}
