// Owner: 2050 (Null Directive, docs/skins/2050/null-directive.md, the Auger). `frontShield`: while the object's order or fight is a structure (it walks at a building or drills one), direct
// damage from an enemy inside its front arc (`arcDegrees`, centred on its facing) is cut by `percent`. Damage from the flank or the back, damage from a non-enemy and healing are unchanged, and
// so is every object's damage while it is not walking at a structure.
//
// The seam is the body slot's `attemptDamage`, wrapped in `onCreate` (the `lattice` precedent, combat/latticeBody.ts). The cut is taken on the raw amount, before the armour. Only the Null
// Directive's content configures the type, so no other world wraps anything. The arc is read with the cosine of half the arc from math/dmath, as `brace` does. No random draw.

import type { FrontShieldConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, ObjectId, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { cos, PI } from '../math/dmath';
import { persistClasses } from '../persist/registry';
import { DAMAGE_HEALING, isNonHealthDamage } from './damage';
import { inFrontArc } from './coverShield';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');

class FrontShield implements Component {
  readonly type = 'frontShield';
  /** Cosine of half the front arc. */
  private readonly cosHalfArc: number;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: FrontShieldConfig, private readonly world: World) {
    this.cosHalfArc = cos((cfg.arcDegrees / 2) * (PI / 180));
  }

  /** Wraps the body's damage path (a checkpoint load runs this again on the rebuilt object). */
  onCreate(_ctx: Ctx): void {
    const slot = this.obj.slots.body as { attemptDamage(info: DamageInfo): void } | undefined;
    if (slot === undefined) return;
    const original = slot.attemptDamage.bind(slot);
    slot.attemptDamage = (info: DamageInfo): void => {
      if (info.source === null || info.amount <= 0 || info.damageType === 'unresistable' || info.damageType === DAMAGE_HEALING || isNonHealthDamage(info.damageType) || !this.walkingAtStructure()) {
        original(info);
        return;
      }
      const shooter = this.world.get(info.source);
      if (shooter === undefined || this.world.relationship(this.obj.owner, shooter.owner) !== 'enemies') { original(info); return; }
      const vx = shooter.pos.x - this.obj.pos.x;
      const vy = shooter.pos.y - this.obj.pos.y;
      if (!inFrontArc(this.obj, vx, vy, vx * vx + vy * vy, this.cosHalfArc)) { original(info); return; }
      original({ ...info, amount: info.amount * (1 - this.cfg.percent / 100) });
    };
  }

  /** The object's order is an attack on a structure, or its engagement (the order's or the one it took up) is one. */
  private walkingAtStructure(): boolean {
    if (gone(this.obj)) return false;
    const ai = this.obj.slots.ai;
    if (ai === undefined) return false;
    const goal = ai.goal();
    const t = goal.kind === 'attackObject' ? { kind: 'object' as const, id: goal.target } : (ai.engagedVictim?.() ?? ai.currentVictim?.() ?? null);
    if (t === null || t.kind !== 'object') return false;
    const target = this.world.get(t.id as ObjectId);
    return target !== undefined && !gone(target) && target.template.kinds.includes('structure');
  }

  writeHash(_h: HashWriter): void { /* stateless: the order and the victim are read from the world on each hit */ }
}

export const frontShieldFactory: ComponentFactory = {
  type: 'frontShield',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new FrontShield(moduleKey(obj, ctx, 'frontShield'), obj, config as FrontShieldConfig, ctx.world);
  },
};

export const frontShieldFactories: readonly ComponentFactory[] = [frontShieldFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The component holds no state; a load runs `onCreate` again, which wraps the rebuilt body.
persistClasses(FrontShield);
