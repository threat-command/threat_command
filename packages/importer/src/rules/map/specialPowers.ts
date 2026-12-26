// Special power mapper (plan section 6.3, "specialPower" row). SpecialPowerTemplate defaults: type INVALID, reload 0,
// no required science, both timer flags No; DefaultSpecialPower's ReloadTime reaches the entry through the resolver.
import type { SpecialPowerEntryV0, SpecialPowerEntryV4 } from '@threat-command/packs';
import type { EntryCursor, Mapped, MapContext } from '../contracts';
import { restDomain } from './domains';
import { SPECIAL_POWERS } from './names';
import { Reader } from './reader';
import type { Where } from './reader';
import { ref } from './refs';

/** The gen.rules/4 fields of a special power (SpecialPower.cpp:195-212); `migrate-rules --to 4` reads them from the entry's leftovers with the same code. */
export function specialPowerV4Fields(r: Reader): Pick<SpecialPowerEntryV4, 'detectionTimeMs' | 'viewObjectDurationMs' | 'viewObjectRange' | 'radiusCursorRadius' | 'shortcutPower'> {
  return {
    detectionTimeMs: r.uint('DetectionTime', 0),
    viewObjectDurationMs: r.uint('ViewObjectDuration', 0),
    viewObjectRange: r.real('ViewObjectRange', 0),
    radiusCursorRadius: r.real('RadiusCursorRadius', 0),
    shortcutPower: r.bool('ShortcutPower', false),
  };
}

export function mapSpecialPower(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'specialPower', name: cur.entry.name, file: cur.entry.source.file };
  const r = new Reader(cur, ctx, w);
  const entry: SpecialPowerEntryV0 = {
    id: `zh.${cur.entry.name}`,
    power: r.name('Enum', SPECIAL_POWERS, 'invalid'),
    reloadMs: r.uint('ReloadTime', 0),
    requiredScience: ref('science', r.word('RequiredScience'), ctx, w, 'requiredScience'),
    publicTimer: r.bool('PublicTimer', false),
    sharedSyncedTimer: r.bool('SharedSyncedTimer', false),
    unmapped: [],
  };
  const v4 = (ctx.rulesSchema ?? 1) >= 4;
  if (v4) {
    // gen.rules/4 (decision M6b-D3): the view and detection keys, the shortcut flag and the radius EA's AI targets with (ScriptActions.cpp:4176)
    // leave `unmapped` and the skin (SpecialPower.cpp:195-212)
    Object.assign(entry, specialPowerV4Fields(r));
  }
  // before gen.rules/4 the radius was presentation
  const rest = cur.rest((key, isBlock) => (!v4 && key.toLowerCase() === 'radiuscursorradius' ? 'skin' : restDomain('specialPower')(key, isBlock)));
  entry.unmapped = rest.rules;
  return { entry, skin: rest.skin };
}
