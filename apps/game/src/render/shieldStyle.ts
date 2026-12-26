// How an enemy's base shield is drawn on a 2050 open map (docs/plans/base-shield.md): an energy dome in the owner's colour (solar.io, 2026-12-12, picked over a local fog and signal
// static, in place of the frost that "looks a little odd"). The rule and what is obscured do not change, only the picture of the obscured ground. The dome lives in the shroud pass
// (shroudLayer.ts): a tinted glass, a hex grid, a brighter rim, and under it the ground low-passed and greyed so that something can be seen happening but nothing made out.
import { SHIELD_KIND_CODE, type ShieldMark } from '@threat-command/client/render/shieldLook';

/**
 * How much of the obscured ground shows through the dome, 0..1, the one control of the dome's look (shroudLayer.ts `shieldDome`): it sharpens the low-pass (40 to 24 units), greys and
 * tints the ground less and lays it over more of the glass. 0 is the 0.9 dome solar.io saw on 2026-12-12 beside today's blur ("let's make the new dome more transparent"; earlier, "you can
 * see something is going on, but you can't make anything out clearly. Our current blur is a little too transparent"). Steps offered: 0.3, 0.6, 0.9 (shield-looks/dome-b1..b3); the
 * most see-through one, 0.9, is his pick (2026-12-12).
 */
export const DOME_SEE_THROUGH = 0.9;

/**
 * How much of the frame the dome's surface (glass, tint, hex grid and the greyed ground) covers, 0..1; the rest is the plain picture underneath. A player asked for a more transparent
 * shield (report threat_command-23); the rim is drawn over it at full strength, so the edge reads as before.
 */
export const DOME_OPACITY = 0.8;

/** `#rrggbb` (or `#rgb`) as 0..1 channels; a grey for anything unreadable. */
export function hexToRgb(hex: string | null | undefined): [number, number, number] {
  const h = (hex ?? '').replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [0.6, 0.6, 0.6];
  return [parseInt(full.slice(0, 2), 16) / 255, parseInt(full.slice(2, 4), 16) / 255, parseInt(full.slice(4, 6), 16) / 255];
}

/** The owner's colour per drawn shield, as a vec4 array in the same order as `shieldUniforms` (enemy shields first, the sort is stable), so index i of both arrays is one shield. */
export function shieldTints(marks: readonly ShieldMark[], colorOf: (owner: number) => string | null | undefined, max: number): Float32Array {
  const data = new Float32Array(max * 4);
  const order = [...marks].sort((a, b) => SHIELD_KIND_CODE[a.kind] - SHIELD_KIND_CODE[b.kind]);
  const count = Math.min(max, order.length);
  for (let i = 0; i < count; i++) {
    const [r, g, b] = hexToRgb(colorOf((order[i] as ShieldMark).owner));
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 1;
  }
  return data;
}
