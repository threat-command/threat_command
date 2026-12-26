// Owner: WP-C (Milestone 6). propagandaTower (EA `PropagandaTowerBehavior`, PropagandaTowerBehavior.cpp:100-470; docs/components/propaganda-tower.md).
// The Speaker Tower (and the Overlord / Helix upgrade that carries one) scans for allied non-structure objects every `delayBetweenUpdates`; every
// tick it heals those it finds (a fraction of their max health per second, non-stacking) and gives the armed ones the `enthusiastic` weapon bonus
// (and `subliminal` once the upgrade is owned). Leaving the radius, or the tower dying, being sold or disabled, takes the bonuses away.

import { DISABLED_NAMES, disabledBit } from '@threat-command/packs/sim';
import type { PropagandaTowerConfig } from '@threat-command/packs/sim';
import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { bodyOf, moduleKey, weaponsOf } from '../combat/slots';
import { hasBit, hasStatus } from '../core/status';
import { effectivelyDead } from '../heal/wake';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`: the scan delay is ticks. */
export type PropagandaRuntimeConfig = Omit<PropagandaTowerConfig, 'delayBetweenUpdatesMs'> & { delayBetweenUpdatesTicks: number };

/** The kinds that make an object take part in the tower's list (EA `KINDOF_SCORE`, `SCORE_CREATE`, `SCORE_DESTROY`, `MP_COUNT_FOR_VICTORY`). */
const SCORING_KINDS = ['score', 'scoreCreate', 'scoreDestroy', 'mpCountForVictory'] as const;

/** True when the object is disabled by anything but `held` (EA: the flags with `DISABLED_HELD` masked out). */
function disabledByNonHeld(o: SimObject): boolean {
  return DISABLED_NAMES.some((n) => n !== 'held' && hasBit(o.disabled, disabledBit(n)));
}

class PropagandaTower implements Component {
  readonly type = 'propagandaTower';
  /** Object ids in the tower's influence, in scan order (EA keeps a linked list, newest first). */
  private inside: ObjectId[] = [];
  private lastScan = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: PropagandaRuntimeConfig, private readonly world: World) {}

  private get upgraded(): boolean {
    const id = this.cfg.upgradeRequired;
    return id !== null && (this.world.players[this.obj.owner]?.upgrades.has(id) ?? false);
  }

  update(ctx: UpdateContext): Sleep {
    const me = this.obj;
    if (hasStatus(me.status, 'underConstruction')) return 1;
    if (hasStatus(me.status, 'sold')) {
      this.removeAllInfluence();
      return SLEEP_FOREVER;
    }
    if (effectivelyDead(me)) return SLEEP_FOREVER;
    if (disabledByNonHeld(me)) {
      this.removeAllInfluence();
      return 1;
    }
    // riding in something that rides in something (a Helix carrying an Overlord's tower) has no influence
    const carrier = me.containedBy === null ? undefined : ctx.world.get(me.containedBy);
    if (carrier !== undefined && carrier.containedBy !== null) {
      this.removeAllInfluence();
      return 1;
    }
    if (ctx.tick - this.lastScan >= this.cfg.delayBetweenUpdatesTicks) {
      this.scan(carrier);
      this.lastScan = ctx.tick;
    }
    // every tick: heal the objects in the list; objects that are gone or not scoring objects leave it
    const kept: ObjectId[] = [];
    for (const id of this.inside) {
      const o = this.world.get(id);
      if (o !== undefined && SCORING_KINDS.some((k) => o.template.kinds.includes(k))) {
        this.effect(o, true);
        kept.push(id);
      }
    }
    this.inside = kept;
    return 1;
  }

  /** EA `doScan`: the new list is every allied, alive, non-structure object within the radius (the tower itself only with `affectsSelf`). */
  private scan(carrier: SimObject | undefined): void {
    const me = this.obj;
    // a tower riding in a vehicle (not a portable structure) cannot scan
    if (carrier !== undefined && me.template.kinds.includes('vehicle') && !me.template.kinds.includes('portableStructure')) return;
    const world = this.world;
    const found = world.services.partition.inRange(me.pos, this.cfg.radius, 'center2d', (o) => {
      if (world.relationship(me.owner, o.owner) !== 'allies' || effectivelyDead(o)) return false;
      return !o.template.kinds.includes('structure');
    });
    const next: ObjectId[] = [];
    for (const o of found) {
      if (o === me && !this.cfg.affectsSelf) continue;
      next.push(o.id);
    }
    // P2: objects that left the radius lose their bonuses
    for (const id of this.inside) {
      if (next.includes(id)) continue;
      const o = world.get(id);
      if (o !== undefined) this.effect(o, false);
    }
    this.inside = next;
  }

  /** EA `effectLogic`. */
  private effect(o: SimObject, giving: boolean): void {
    const weapons = weaponsOf(o);
    if (!giving) {
      weapons?.setBonusCondition('enthusiastic', false);
      weapons?.setBonusCondition('subliminal', false);
      return;
    }
    const upgraded = this.upgraded;
    if (weapons !== undefined && hasDamageWeapon(o)) {
      weapons.setBonusCondition('enthusiastic', true);
      if (upgraded) weapons.setBonusCondition('subliminal', true);
    }
    const body = bodyOf(o);
    if (body !== undefined) {
      const percent = upgraded ? this.cfg.upgradedHealPercentEachSecond : this.cfg.healPercentEachSecond;
      const amount = (percent / 100 / 30) * body.maxHealth;
      body.healFromSoleBenefactor(amount, this.obj, this.cfg.delayBetweenUpdatesTicks); // the non-stacking way
    }
  }

  private removeAllInfluence(): void {
    for (const id of this.inside) {
      const o = this.world.get(id);
      if (o !== undefined) this.effect(o, false);
    }
    this.inside = [];
  }

  onDie(_ctx: Ctx): void {
    this.removeAllInfluence();
  }

  writeHash(h: HashWriter): void {
    h.f64(this.lastScan);
    h.u32(this.inside.length);
    for (const id of this.inside) h.u32(id);
  }
}

/** EA `Object::hasAnyDamageWeapon`: some weapon of the current set deals damage. */
function hasDamageWeapon(o: SimObject): boolean {
  const w = weaponsOf(o);
  if (w === undefined) return false;
  return (['primary', 'secondary', 'tertiary'] as const).some((slot) => {
    const d = w.def(slot);
    return d !== null && (d.primaryDamage > 0 || d.secondaryDamage > 0);
  });
}

export const propagandaTowerFactory: ComponentFactory = {
  type: 'propagandaTower',
  phase: 'normal',
  status: 'ported',
  // the module decides for itself what a disabled tower does (it drops its influence), so it runs under every flag
  disabledTypesToProcess: 'all',
  create(obj, config, ctx): Component {
    return new PropagandaTower(moduleKey(obj, ctx, 'propagandaTower'), obj, config as PropagandaRuntimeConfig, ctx.world);
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(PropagandaTower);
