// Pieces the Milestone 5 component mappers share: the upgrade mux, a model's bones, and the frames-to-milliseconds
// defaults of constructors that name a frame count.
import type { UpgradeMuxConfig } from '@threat-command/packs/sim';
import type { Point3, ResolvedEntry } from '../../contracts';
import { parseDrawModule } from '../../../ini/drawModules';
import { ref, refList } from '../refs';
import type { Scope } from './scope';

/**
 * Milliseconds that the sim's `msToTicks` (`ceil(ms * 3 / 100)`) turns back into exactly `frames`: a constructor default of
 * "N frames" is written in the units of the field (`floor(N * 100 / 3)`), so it round-trips (1 frame is 33 ms, not 33.3).
 */
export const framesToMs = (frames: number): number => Math.floor((frames * 100) / 3);

/** The `UpgradeMuxData` fields every upgrade module (and AutoHealBehavior) carries. `FXListUpgrade` stays in `unmapped`. */
export function mux(s: Scope): UpgradeMuxConfig {
  const names = (key: string, field: string): string[] => refList('upgrade', s.cur.take(key)?.values ?? [], s.ctx, s.w, field);
  return {
    triggeredBy: names('TriggeredBy', 'triggeredBy'),
    conflictsWith: names('ConflictsWith', 'conflictsWith'),
    removesUpgrades: names('RemovesUpgrades', 'removesUpgrades'),
    requiresAllTriggers: s.r.bool('RequiresAllTriggers', false),
  };
}

/** One upgrade reference field of a module (`UpgradeToGrant`, `UpgradeToRemove`): null for none. */
export function upgradeRef(s: Scope, token: string | undefined, field: string): string | null {
  return ref('upgrade', token, s.ctx, s.w, field);
}

/**
 * The default-state model of each model-drawing `Draw` module of an object, in module order, lower case (what
 * `W3DModelDraw::getPristineBonePositionsForConditionState` consults for an object at rest).
 */
export function drawModels(entry: ResolvedEntry): string[] {
  const out: string[] = [];
  for (const m of entry.modules) {
    if (m.slot !== 'draw') continue;
    const d = parseDrawModule(m.block.node, m.block.file);
    if (d.renderer !== 'model' || d.defaultIndex < 0) continue;
    const model = d.states[d.defaultIndex]?.model;
    if (model !== null && model !== undefined) out.push(model);
  }
  return out;
}

/**
 * The model each model-drawing `Draw` module of an object shows for a set of model conditions (engine names such as `garrisoned`,
 * `damaged`), lower case, draw-module order: EA's `SparseMatchFinder::findBestInfoSlow` over the module's condition states. The best state
 * has the most condition bits in common with the query, then the fewest bits the query lacks (`SparseMatchFinder.h:123-170`). Garrison fire
 * points are read from the model of the garrisoned (pristine, damaged, really damaged) state, which is not the default-state model.
 */
export function modelsForConditions(entry: ResolvedEntry, conditions: readonly string[]): string[] {
  const out: string[] = [];
  for (const m of entry.modules) {
    if (m.slot !== 'draw') continue;
    const d = parseDrawModule(m.block.node, m.block.file);
    if (d.renderer !== 'model') continue;
    const ignore = new Set(d.ignoreConditions);
    const bits = new Set(conditions.filter((c) => !ignore.has(c)));
    let best = -1;
    let bestYes = 0;
    let bestExtra = 999;
    d.states.forEach((state, index) => {
      for (let i = state.conditions.length - 1; i >= 0; i--) {
        const yes = state.conditions[i]!;
        let match = 0;
        for (const y of yes) if (bits.has(y)) match++;
        const extra = yes.length - match;
        if (match > bestYes || (match >= bestYes && extra < bestExtra)) { best = index; bestYes = match; bestExtra = extra; }
      }
    });
    const model = best < 0 ? null : d.states[best]!.model;
    if (model !== null && model !== undefined) out.push(model);
  }
  return out;
}

/** `Name01` .. `NameNN` bones of the given models, as `boneSeries` reads them from the object's default models. */
export function boneSeriesOf(s: Scope, models: readonly string[], prefix: string, max: number): Point3[] {
  const bones = s.ctx.bones;
  if (!bones || max <= 0) return [];
  const out: Point3[] = [];
  for (const model of models) {
    const table = bones(model);
    if (!table) continue;
    for (let i = 1; i <= 99 && out.length < max; i++) {
      const p = table.get(`${prefix}${String(i).padStart(2, '0')}`.toLowerCase());
      if (!p) break;
      out.push({ ...p });
    }
    if (out.length >= max) break;
  }
  return out;
}

/**
 * A bone of the object's models, object-local: the first model (in draw-module order) that has it
 * (`Drawable::getPristineBonePositions` with one bone). null when there is no bone lookup, or no model has the bone.
 */
export function boneOf(s: Scope, name: string): Point3 | null {
  const bones = s.ctx.bones;
  if (!bones) return null;
  const key = name.toLowerCase();
  for (const model of s.models()) {
    const p = bones(model)?.get(key);
    if (p) return { ...p };
  }
  return null;
}

/** `Name01` .. `NameNN` bones in sequence (`getPristineBonePositions` with a start index of 1), at most `max`. */
export function boneSeries(s: Scope, prefix: string, max: number): Point3[] {
  const bones = s.ctx.bones;
  if (!bones || max <= 0) return [];
  const out: Point3[] = [];
  for (const model of s.models()) {
    const table = bones(model);
    if (!table) continue;
    for (let i = 1; i <= 99 && out.length < max; i++) {
      const p = table.get(`${prefix}${String(i).padStart(2, '0')}`.toLowerCase());
      if (!p) break;
      out.push({ ...p });
    }
    if (out.length >= max) break;
  }
  return out;
}
