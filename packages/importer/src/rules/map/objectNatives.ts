// The gen.rules/2 object natives (Milestone 5 plan section 7 item 2): ThingTemplate keys the sim reads for production,
// placement, kills and guards, lifted out of the object's `unmapped`. Reads through any field source, so
// `migrate-rules --to 2` can run it over a v1 entry's leftover lines.
import type { IniField } from '@threat-command/formats';
import type { ObjectNativesV2 } from '@threat-command/packs';
import type { MapContext } from '../contracts';
import { BUILD_COMPLETIONS } from './names';
import { Reader, report } from './reader';
import type { FieldSource, Where } from './reader';
import { scanInt, scanReal } from './tokens';

/** EA's `DeterminedBySuperweaponRestriction` value of `MaxSimultaneousOfType` (the game stores 0 and a flag). */
const BY_SUPERWEAPON_RULE = 'determinedbysuperweaponrestriction';

/** ThingTemplate::parseMaxSimultaneous: an unsigned short, or the superweapon keyword. */
function maxSimultaneous(src: FieldSource, ctx: MapContext, w: Where): { count: number; bySuperweaponRule: boolean } {
  const f = src.take('MaxSimultaneousOfType');
  if (!f) return { count: 0, bySuperweaponRule: false };
  const token = f.values[0];
  if (token !== undefined && token.toLowerCase() === BY_SUPERWEAPON_RULE) return { count: 0, bySuperweaponRule: true };
  const v = scanInt(token);
  if (v === undefined || v < 0 || v > 65535) {
    report(ctx, w, 'error', 'bad-value', `MaxSimultaneousOfType = ${token ?? '(nothing)'} is not 0..65535 or DeterminedBySuperweaponRestriction`);
    return { count: 0, bySuperweaponRule: false };
  }
  return { count: v, bySuperweaponRule: false };
}

/** `SkillPointValue a b c d` (parseIntList): exactly four integers; absent keeps the game's "use the experience value" marker (null). */
function skillPointValue(src: FieldSource, ctx: MapContext, w: Where): number[] | null {
  const f = src.take('SkillPointValue');
  if (!f) return null;
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const v = scanInt(f.values[i]);
    if (v === undefined) {
      report(ctx, w, 'error', 'bad-value', `SkillPointValue = ${f.values.join(' ')} is not four integers`);
      return null;
    }
    out.push(v);
  }
  return out;
}

export function mapObjectNatives(src: FieldSource, ctx: MapContext, w: Where): ObjectNativesV2 {
  const r = new Reader(src, ctx, w);
  const maxSim = maxSimultaneous(src, ctx, w);
  const linkKey = r.word('MaxSimultaneousLinkKey');
  const hasFenceWidth = src.take('FenceWidth');
  const hasFenceOffset = src.take('FenceXOffset');
  const fence = (f: IniField | undefined, key: string): number => {
    if (!f) return 0;
    const v = scanReal(f.values[0]);
    if (v === undefined) { r.bad(key, f.values[0], 'a number'); return 0; }
    return v;
  };
  return {
    buildCompletion: r.name('BuildCompletion', BUILD_COMPLETIONS, 'appearsAtRallyPoint') as ObjectNativesV2['buildCompletion'],
    isForbidden: r.bool('IsForbidden', false),
    isPrerequisite: r.bool('IsPrerequisite', false),
    isBridge: r.bool('IsBridge', false),
    factoryExitWidth: r.real('FactoryExitWidth', 0),
    factoryExtraBibWidth: r.real('FactoryExtraBibWidth', 0),
    maxSimultaneousOfType: maxSim.count,
    maxSimultaneousBySuperweaponRule: maxSim.bySuperweaponRule,
    maxSimultaneousLinkKey: linkKey === undefined || linkKey === '' ? null : linkKey,
    fence: hasFenceWidth === undefined && hasFenceOffset === undefined ? null : { width: fence(hasFenceWidth, 'FenceWidth'), xOffset: fence(hasFenceOffset, 'FenceXOffset') },
    skillPointValue: skillPointValue(src, ctx, w),
    enterGuard: r.bool('EnterGuard', false),
    hijackGuard: r.bool('HijackGuard', false),
  };
}
