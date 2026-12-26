// `attachInfiltrate` (GLA milestone phase 0, REAL): the one place WP-C's infiltrate modules become an object's `slots.infiltrate`. An object may carry several modules (the Saboteur has the
// seven sabotage collides, one per building type) but the seam (`contain/enterCollide.ts`) talks to ONE slot. A module says which `kind` it serves and answers the two questions of EA's
// `CrateCollide`: `isValidToExecute(target)` and `executeCrateBehavior(target)`. The slot's answers:
//   - `supports(kind)`: some module serves the kind;
//   - `validate(kind, target)`: null when some module of the kind accepts the target, else the FIRST such module's refusal (module order);
//   - `execute(kind, target)`: the first module of the kind that accepts the target runs; false when none does.
// Spec: docs/components/enter-collide.md.

import type { CommandRejectReason, EnterCollideKind, InfiltrateSlot, SimObject } from '../contracts';

export interface InfiltrateModule {
  readonly kind: EnterCollideKind;
  /** EA `isValidToExecute` for this module: null when `target` is acceptable (`RequiredKindOf`, `ForbiddenKindOf`, the building type, ...), else the refusal. */
  validate(target: SimObject): CommandRejectReason | null;
  /** EA `executeCrateBehavior`: true when the module did its work. */
  execute(target: SimObject): boolean;
}

/** Adds `module` to the object's `slots.infiltrate`, creating the slot on the first one. */
export function attachInfiltrate(obj: SimObject, module: InfiltrateModule): InfiltrateSlot {
  const existing = obj.slots.infiltrate as (InfiltrateSlot & { readonly modules?: InfiltrateModule[] }) | undefined;
  if (existing?.modules !== undefined) {
    existing.modules.push(module);
    return existing;
  }
  const modules: InfiltrateModule[] = [module];
  const slot: InfiltrateSlot & { readonly modules: InfiltrateModule[] } = {
    modules,
    supports: (kind) => modules.some((m) => m.kind === kind),
    validate(kind, target): CommandRejectReason | null {
      let first: CommandRejectReason | null = null;
      for (const m of modules) {
        if (m.kind !== kind) continue;
        const refusal = m.validate(target);
        if (refusal === null) return null;
        first ??= refusal;
      }
      return first ?? 'invalidTarget';
    },
    execute(kind, target): boolean {
      for (const m of modules) {
        if (m.kind === kind && m.validate(target) === null) return m.execute(target);
      }
      return false;
    },
  };
  obj.slots.infiltrate = slot;
  return slot;
}
