// Owner: 2050 (Null Directive, docs/plans/null-directive-completion.md WP5). `lattice`: the Sentinel's Lattice Protocol. Spec: docs/components/lattice.md.
//
// While its owner holds the config's `requiresUpgrade` (the Defensive mode grant), the health damage a Sentinel takes is shared equally among it and every other Sentinel of the same owner
// that is finished, online and within `range` of the struck one (direct neighbours of the struck one only: a Sentinel two links away shares nothing). An offline Sentinel (any disabled flag:
// a tier-3 brown-out, a hack, a Blackout) neither shares nor takes a share, and is hit for the whole amount when it is the one struck. Subdual, status, kill-pilot and healing are not
// shared. Each share goes through the receiver's own armour with the shooter unchanged, so kill credit and experience stay with the original shooter.
// The component wraps the body slot's `attemptDamage` (the `body.hive` precedent, combat/hiveBody.ts); with no `lattice` on any object nothing is wrapped, so no other world changes.

import type { LatticeConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses, persistTransient } from '../persist/registry';
import { friendlyFireBlocked } from './friendlyFire';
import { moduleKey } from './slots';
import { DAMAGE_HEALING, isNonHealthDamage } from './damage';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');
const offline = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

class LatticeBody implements Component {
  readonly type = 'lattice';
  /** The body slot's own `attemptDamage`, as it was before this component wrapped it. */
  private raw: ((info: DamageInfo) => void) | null = null;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: LatticeConfig, private readonly world: World) {}

  /** Wraps the body when the object is made (a checkpoint load runs this again on the rebuilt object). */
  onCreate(_ctx: Ctx): void {
    const slot = this.obj.slots.body as { attemptDamage(info: DamageInfo): void } | undefined;
    if (slot === undefined) return;
    const original = slot.attemptDamage.bind(slot);
    this.raw = original;
    slot.attemptDamage = (info: DamageInfo): void => {
      if (friendlyFireBlocked(this.world, this.obj, info)) return; // a refused hit is not shared either
      if (isNonHealthDamage(info.damageType) || info.damageType === DAMAGE_HEALING || info.amount <= 0 || !this.shares()) { original(info); return; }
      const group = this.group();
      if (group.length <= 1) { original(info); return; }
      const share: DamageInfo = { ...info, amount: info.amount / group.length };
      for (const member of group) member.take(share); // ascending id: deterministic when a share kills
    };
  }

  /** This Sentinel's lattice is up: it stands finished and online, and its owner holds the grant. */
  private shares(): boolean {
    return !gone(this.obj) && !offline(this.obj) && !hasStatus(this.obj.status, 'silenced') && this.world.players[this.obj.owner]?.upgrades.has(this.cfg.requiresUpgrade) === true;
  }

  /** The struck one and its online neighbours (ascending object id), the struck one among them. */
  private group(): LatticeBody[] {
    const out: LatticeBody[] = [];
    const r2 = this.cfg.range * this.cfg.range;
    for (const o of this.world.objects()) {
      if (o.owner !== this.obj.owner) continue;
      const c = o === this.obj ? this : o.components.find((x): x is LatticeBody => x instanceof LatticeBody);
      if (c === undefined || (o !== this.obj && (gone(o) || offline(o) || hasStatus(o.status, 'silenced') || (o.slots.body?.health ?? 0) <= 0))) continue;
      if (o !== this.obj) {
        const dx = o.pos.x - this.obj.pos.x;
        const dy = o.pos.y - this.obj.pos.y;
        if (dx * dx + dy * dy > r2) continue;
      }
      out.push(c);
    }
    return out;
  }

  /** One share through this body's own (unwrapped) damage path. */
  take(info: DamageInfo): void { this.raw?.(info); }

  writeHash(_h: HashWriter): void { /* stateless: the grant and the neighbours are read from the world on each hit */ }
}

export const latticeFactory: ComponentFactory = {
  type: 'lattice',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new LatticeBody(moduleKey(obj, ctx, 'lattice'), obj, config as LatticeConfig, ctx.world);
  },
};

export const latticeFactories: readonly ComponentFactory[] = [latticeFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(LatticeBody);
// the wrapped slot function is a closure `onCreate` makes again on the rebuilt object; a load keeps the fresh world's
persistTransient(LatticeBody, ['raw']);
