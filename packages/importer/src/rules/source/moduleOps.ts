// Module list semantics of ThingTemplate (ThingTemplate.cpp: ModuleInfo::clearCopiedFromDefaultEntries,
// clearAiModuleInfo, clearModuleDataWithTag, parseModuleName). Pure functions on an ordered module list.
import type { ModuleSlot, ResolvedModule } from '../contracts';

/** How the block that declares a module was reached (ThingTemplate::m_moduleParsingMode). */
export type ModuleMode = 'normal' | 'inheritable' | 'overrideable' | 'add' | 'replace';

/** A resolved module plus what the resolver needs to keep clearing correctly. `inherited` mirrors `copied`. */
export interface ModuleState extends ResolvedModule {
  /** still the copy made from the default template or the reskin parent */
  copied: boolean;
  /** declared inside InheritableModule: survives clearing (the default AutoHeal drops out on a non-trainable object) */
  inheritable: boolean;
  /** declared inside OverrideableByLikeKind: replaced only by the same type, or dropped for some kinds */
  overrideable: boolean;
  /** EA interface mask of the module type, from the module map; empty for a type without a row */
  interfaces: readonly string[];
  isAi: boolean;
}

/** KindOfs the default stealth module is never added to (ModuleInfo::clearCopiedFromDefaultEntries). */
export const IMMUNE_TO_GPS_SCRAMBLER: ReadonlySet<string> = new Set([
  'AIRCRAFT', 'SHRUBBERY', 'OPTIMIZED_TREE', 'STRUCTURE', 'DRAWABLE_ONLY', 'MOB_NEXUS', 'IGNORED_IN_GUI',
  'CLEARED_BY_BUILD', 'DEFENSIVE_WALL', 'BALLISTIC_MISSILE', 'SUPPLY_SOURCE', 'BOAT', 'INERT', 'BRIDGE',
  'LANDMARK_BRIDGE', 'BRIDGE_TOWER',
]);
/** Only objects with one of these KindOfs keep an overrideable default module. */
export const CANDIDATE_FOR_GPS_SCRAMBLER: ReadonlySet<string> = new Set(['SCORE', 'VEHICLE', 'INFANTRY', 'PORTABLE_STRUCTURE']);

export const DEFAULT_AUTOHEAL_TAG = 'ModuleTag_DefaultAutoHealBehavior';

/** What the template looked like when the module was parsed: the clearing rules read it. */
export interface TemplateView {
  kindOf: ReadonlySet<string>;
  trainable: boolean;
}

const intersects = (a: readonly string[], b: readonly string[]): boolean => a.some((x) => b.includes(x));
const hasAny = (set: ReadonlySet<string>, wanted: ReadonlySet<string>): boolean => {
  for (const k of set) if (wanted.has(k)) return true;
  return false;
};

/**
 * `clearCopiedFromDefaultEntries`: before a module is added, every module still copied from the default
 * template whose interfaces overlap the new one's goes, except inheritable modules (kept, except the default
 * AutoHeal on an object that is not trainable) and overrideable ones (dropped for the same type, for
 * immune kinds, and for objects that are not candidates). Removed modules are passed to `dropped`.
 */
export function clearCopiedModules(
  modules: ModuleState[],
  newInterfaces: readonly string[],
  newType: string,
  view: TemplateView,
  dropped: (m: ModuleState) => void,
): void {
  const disallowed = hasAny(view.kindOf, IMMUNE_TO_GPS_SCRAMBLER);
  const candidate = hasAny(view.kindOf, CANDIDATE_FOR_GPS_SCRAMBLER);
  for (let i = modules.length - 1; i >= 0; i--) {
    const m = modules[i]!;
    if (!m.copied || !intersects(m.interfaces, newInterfaces)) continue;
    let remove: boolean;
    if (m.inheritable) {
      remove = m.tag === DEFAULT_AUTOHEAL_TAG && !view.trainable;
    } else if (m.overrideable) {
      remove = m.zh === newType || disallowed || !candidate;
    } else {
      remove = true;
    }
    if (remove) {
      modules.splice(i, 1);
      dropped(m);
    }
  }
}

/** `clearAiModuleInfo`: a new AI module replaces any existing one, copied or not. Returns whether one was removed. */
export function clearAiModules(modules: ModuleState[], dropped: (m: ModuleState) => void): boolean {
  let removed = false;
  for (let i = modules.length - 1; i >= 0; i--) {
    const m = modules[i]!;
    if (!m.isAi) continue;
    modules.splice(i, 1);
    dropped(m);
    removed = true;
  }
  return removed;
}

/** `clearModuleDataWithTag`: removes the module with this tag (exact match). */
export function removeModuleByTag(modules: ModuleState[], tag: string): ModuleState | undefined {
  const i = modules.findIndex((m) => m.tag === tag);
  if (i < 0) return undefined;
  return modules.splice(i, 1)[0];
}

/** A copy of the list as a reskin or a new object receives it: every module flagged as copied. */
export function copyModules(modules: readonly ModuleState[]): ModuleState[] {
  return modules.map((m) => ({ ...m, copied: true }));
}

const SLOT_GROUP: Readonly<Record<ModuleSlot, number>> = { behavior: 0, body: 0, draw: 1, clientUpdate: 2 };

/**
 * EA keeps three lists: behaviours and bodies together, draws, client updates; each in the order the
 * modules were added. The result is those three lists one after another.
 */
export function inModuleOrder(modules: readonly ModuleState[]): ModuleState[] {
  return [0, 1, 2].flatMap((g) => modules.filter((m) => SLOT_GROUP[m.slot] === g));
}

export function toResolvedModule(m: ModuleState): ResolvedModule {
  return { slot: m.slot, zh: m.zh, tag: m.tag, block: m.block, inherited: m.copied };
}
