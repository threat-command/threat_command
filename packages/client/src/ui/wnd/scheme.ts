// Owner: WP-D (The original UI and shell). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1), filled by WP-D: the control bar scheme of a side
// (`gen.ui-schemes/0`, `ControlBarScheme.ini`) and how EA draws it (`ControlBarScheme.cpp` [verified]):
//   * `setControlBarSchemeByPlayerTemplate` (:1102): the scheme whose side equals the player template's side (case-insensitive), the largest creation resolution among them; else
//     the scheme named "Default"; a template without a side is "Observer";
//   * `drawBackground` (:802) draws layers 5..3 deepest first behind the bar's windows, `drawForeground` (:766) layers 2..0 over them; each part is stretched to its size;
//   * `init` (:425) moves and sizes the bar's own buttons (options, idle worker, beacon, chat, general, min-max, money, power bar, the radar-attack glow) to the scheme's corners and
//     gives them the scheme's images.
import type { UiRgbaV0, UiSchemeButtonV0, UiSchemeColorRoleV0, UiSchemeImageRoleV0, UiSchemeRectRoleV0, UiSchemeV0, UiSchemesV0 } from '@threat-command/packs';

/** The scheme for a side (`America`, `China`, `GLA`, a general's side, `Observer`), or null. */
export function schemeFor(schemes: UiSchemesV0, side: string): UiSchemeV0 | null {
  const want = (side === '' ? 'Observer' : side).toLowerCase();
  let best: UiSchemeV0 | null = null;
  for (const s of schemes.schemes) {
    if (s.kind !== 'controlBar' || s.side === null || s.side.toLowerCase() !== want) continue;
    if (best === null || best.creationRes[0] < s.creationRes[0]) best = s;
  }
  return best ?? schemes.schemes.find((s) => s.id.toLowerCase() === 'default') ?? null;
}

/**
 * The scheme side of a ruleset faction id: EA's player template `Side` is the template name less `Faction` (`FactionAmericaAirForceGeneral` has `Side = AmericaAirForceGeneral`,
 * PlayerTemplate.ini) [verified for the twelve playable sides and Observer]. Interim client rule until the importer carries the side with the faction.
 */
export function schemeSideOf(faction: string | null | undefined): string {
  if (faction === null || faction === undefined || faction === '') return 'Observer';
  const name = faction.replace(/^[a-z0-9]+\./, '');
  return name.startsWith('Faction') ? name.slice('Faction'.length) : name;
}

export interface SchemePart { image: string; x: number; y: number; width: number; height: number; layer: number }

/** The background parts (layers 5, 4, 3) and the foreground parts (2, 1, 0), each in drawing order: the deepest layer first, a layer's parts in INI order. */
export function schemeLayers(s: UiSchemeV0): { background: SchemePart[]; foreground: SchemePart[] } {
  const parts = s.parts.map((p, i) => ({ image: p.image, x: p.position[0], y: p.position[1], width: p.size[0], height: p.size[1], layer: Math.max(0, Math.min(5, p.layer)), order: i }));
  const ordered = (keep: (layer: number) => boolean): SchemePart[] =>
    parts.filter((p) => keep(p.layer)).sort((a, b) => b.layer - a.layer || a.order - b.order).map(({ order: _o, ...p }) => p);
  return { background: ordered((l) => l >= 3), foreground: ordered((l) => l <= 2) };
}

export const schemeImage = (s: UiSchemeV0 | null, role: UiSchemeImageRoleV0): string | null => s?.images.find((i) => i.role === role)?.image ?? null;
export const schemeColor = (s: UiSchemeV0 | null, role: UiSchemeColorRoleV0): UiRgbaV0 | null => s?.colors.find((c) => c.role === role)?.rgba ?? null;
export const schemeRect = (s: UiSchemeV0 | null, role: UiSchemeRectRoleV0): [number, number, number, number] | null => s?.rects.find((r) => r.role === role)?.rect ?? null;

export interface SchemeButtonImages { enabled: string | null; highlighted: string | null; pushed: string | null; disabled: string | null }
export function schemeButton(s: UiSchemeV0 | null, button: UiSchemeButtonV0): SchemeButtonImages | null {
  const b = s?.buttons.find((x) => x.button === button);
  return b === undefined ? null : { enabled: b.enabled, highlighted: b.highlighted, pushed: b.pushed, disabled: b.disabled };
}

/** The image a scheme button shows in a state (`GadgetButtonSet*Image` of `ControlBarScheme::init`); a missing state image falls back to the enabled one. */
export function schemeButtonImage(b: SchemeButtonImages | null, state: { enabled: boolean; hover: boolean; pushed: boolean }): string | null {
  if (b === null) return null;
  if (!state.enabled) return b.disabled ?? b.enabled;
  if (state.pushed) return b.pushed ?? b.highlighted ?? b.enabled;
  if (state.hover) return b.highlighted ?? b.enabled;
  return b.enabled;
}

/** The window roles whose rectangle the scheme overrides (`ControlBarScheme::init`), and the rect role it takes. */
export const SCHEME_RECT_OF_ROLE: Readonly<Record<string, UiSchemeRectRoleV0>> = {
  optionsButton: 'options', idleWorkerButton: 'worker', beaconButton: 'beacon', chatButton: 'chat', generalButton: 'general', 'sizeButton.large': 'minMax',
  money: 'money', power: 'powerBar', uAttackButton: 'uAttack',
};

/** The scheme button that dresses a window role. */
export const SCHEME_BUTTON_OF_ROLE: Readonly<Record<string, UiSchemeButtonV0>> = {
  optionsButton: 'options', idleWorkerButton: 'idleWorker', beaconButton: 'beacon', chatButton: 'buddy', generalButton: 'general', 'sizeButton.large': 'minMax', uAttackButton: 'uAttack',
};
