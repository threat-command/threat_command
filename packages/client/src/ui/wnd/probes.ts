// Owner: WP-D (The original UI and shell). The relations of the UI pixel probes (docs/plans/milestone-look.md 8.2): P12 layout rectangles, P13 image pixels, P14 font metrics.
// Pure: the browser runner (`apps/game/src/ui/wnd/qa.ts`, `__wnd.probe*`) measures and these decide; the unit tests run the same relations on synthetic data.
import type { UiLayoutV0 } from '@threat-command/packs';
import type { UiAnchor, UiBox, UiScaleMode, UiTransform } from './layout';
import { layoutFor, layoutTransform } from './layout';
import { rolesOf } from './roles';

export interface UiProbeVerdict { ok: boolean; measured: string; expected: string }

/** The ten control-bar roles P12 checks (the radar, money, power, the right HUD and six command buttons). */
export const P12_ROLES: readonly string[] = ['radar', 'money', 'power', 'rightHud', 'commandButton[0]', 'commandButton[1]', 'commandButton[6]', 'commandButton[7]', 'commandButton[13]', 'generalButton'];

/**
 * P12: each measured DOM rectangle equals the layout's rectangle times the scale, within `tolerance` pixels on every edge. Roles the layout lacks are skipped and reported.
 * `place` maps a rectangle where a view moves its windows apart (the control bar on a wide screen, barLook.ts `wideBox`); the scale's transform is its second argument.
 */
export function expectLayoutRects(layout: UiLayoutV0, measured: ReadonlyMap<string, UiBox>, screen: { width: number; height: number }, mode: UiScaleMode, anchor: UiAnchor, roles: readonly string[] = P12_ROLES, tolerance = 1, place: ((rect: readonly [number, number, number, number], t: UiTransform) => UiBox) | null = null): UiProbeVerdict & { checked: number; missing: string[]; bad: string[] } {
  const t = layoutTransform(layout.creationRes, screen, mode, anchor);
  const want = place === null ? layoutFor(layout, screen, mode, anchor) : layout.windows.map((w) => place(w.rect, t));
  const byRole = rolesOf(layout);
  const missing: string[] = [];
  const bad: string[] = [];
  let checked = 0;
  for (const role of roles) {
    const i = byRole.get(role);
    const got = measured.get(role);
    if (i === undefined || got === undefined) { missing.push(role); continue; }
    const w = want[i] as UiBox;
    checked++;
    const off = Math.max(Math.abs(got.x - w.x), Math.abs(got.y - w.y), Math.abs(got.x + got.width - (w.x + w.width)), Math.abs(got.y + got.height - (w.y + w.height)));
    if (off > tolerance) bad.push(`${role}: ${fmt(got)} vs ${fmt(w)}`);
  }
  return { ok: checked > 0 && bad.length === 0, measured: `${checked} roles, ${bad.length} off`, expected: `every edge within ${tolerance} px`, checked, missing, bad };
}

const fmt = (b: UiBox): string => `${b.x},${b.y} ${b.width}x${b.height}`;

/** P13: two RGBA buffers of the same size are equal pixel for pixel (`allowed` channel difference for colour-space rounding; 0 means exact). */
export function expectPixelsEqual(a: { width: number; height: number; data: ArrayLike<number> }, b: { width: number; height: number; data: ArrayLike<number> }, allowed = 0): UiProbeVerdict & { differing: number } {
  if (a.width !== b.width || a.height !== b.height) return { ok: false, measured: `${a.width}x${a.height}`, expected: `${b.width}x${b.height}`, differing: -1 };
  let differing = 0;
  for (let i = 0; i < a.width * a.height; i++) {
    for (let c = 0; c < 4; c++) {
      if (Math.abs((a.data[i * 4 + c] as number) - (b.data[i * 4 + c] as number)) > allowed) { differing++; break; }
    }
  }
  return { ok: a.width * a.height > 0 && differing === 0, measured: `${differing} of ${a.width * a.height} pixels differ`, expected: 'equal', differing };
}

/** P14: a measured text width is within `fraction` (5 percent) of the expected metric. */
export function expectWidthNear(measured: number, expected: number, fraction = 0.05): UiProbeVerdict {
  const ok = expected > 0 && Math.abs(measured - expected) <= expected * fraction;
  return { ok, measured: measured.toFixed(1), expected: `${expected.toFixed(1)} within ${Math.round(fraction * 100)}%` };
}
