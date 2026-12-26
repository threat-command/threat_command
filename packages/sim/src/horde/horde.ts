// Owner: WP-C (Milestone 6). horde (EA `HordeUpdate`, HordeUpdate.cpp:160-395, and `AIUpdateInterface::evaluateMoraleBonus`, AIUpdate.cpp:4677-4792;
// docs/components/horde.md). A unit with the module counts the horde members around it every update; with enough of them it is "in a horde" and
// gets the `horde` weapon-bonus condition. A unit with too few members around it still counts when it stands within the rub-off radius of a
// "true" member. The same evaluation switches the Nationalism and Fanaticism weapon-bonus conditions on when the player owns those upgrades.

import type { HordeConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { moduleKey, weaponsOf } from '../combat/slots';
import { hasStatus } from '../core/status';
import { boundingSphereRadius } from '../spatial/geometry';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`: the update rate is ticks. */
export type HordeRuntimeConfig = Omit<HordeConfig, 'updateRateMs'> & { updateRateTicks: number };

/** What the AI's morale evaluation and other hordes read from a horde module (EA `HordeUpdateInterface`). */
export interface HordeView {
  isInHorde(): boolean;
  isTrueHordeMember(): boolean;
  isAllowedNationalism(): boolean;
  readonly bonusCondition: string;
}

export const hordeViewOf = (o: SimObject): HordeView | undefined => o.components.find((c) => c.type === 'horde') as unknown as HordeView | undefined;

/** The player owns the upgrade the ruleset's hook names (`gameData.hooks.nationalismUpgrade`, `fanaticismUpgrade`); an empty hook is never owned. */
function playerHas(world: World, o: SimObject, id: string | null): boolean {
  if (id === null) return false;
  return world.players[o.owner]?.upgrades?.has(id) ?? false;
}

/** EA `evaluateMoraleBonus`: sets or clears `horde`, `nationalism` and `fanaticism` on the object's weapons (objects without AI take no part). */
export function evaluateMoraleBonus(world: World, o: SimObject): void {
  const weapons = weaponsOf(o);
  if (o.slots.ai === undefined || weapons === undefined) return;
  const hooks = world.content.gameData.hooks;
  let nationalism = playerHas(world, o, hooks.nationalismUpgrade);
  let fanaticism = playerHas(world, o, hooks.fanaticismUpgrade);
  let horde = false;
  let condition = 'horde';
  for (const c of o.components) {
    if (c.type !== 'horde') continue;
    const h = c as unknown as HordeView;
    if (!h.isInHorde()) continue;
    horde = true;
    condition = h.bonusCondition;
    if (!h.isAllowedNationalism()) { nationalism = false; fanaticism = false; }
  }
  weapons.setBonusCondition(condition, horde);
  if (nationalism) {
    weapons.setBonusCondition('nationalism', true);
    weapons.setBonusCondition('fanaticism', fanaticism);
  } else {
    weapons.setBonusCondition('nationalism', false);
  }
}

class Horde implements Component, HordeView {
  readonly type = 'horde';
  private inHorde = false;
  private trueMember = false;
  private lastRefresh: number;
  private started = false;
  private readonly infantry: boolean;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: HordeRuntimeConfig, private readonly world: World) {
    this.lastRefresh = world.tick;
    this.infantry = obj.template.kinds.includes('infantry');
  }

  get bonusCondition(): string {
    return this.cfg.bonusCondition;
  }

  isInHorde(): boolean {
    return this.inHorde;
  }

  isTrueHordeMember(): boolean {
    return this.trueMember;
  }

  isAllowedNationalism(): boolean {
    return this.cfg.allowedNationalism;
  }

  /** EA `PartitionFilterHordeMember`: same template when exact, a horde module, every configured kind, an ally when `alliesOnly`. */
  private candidates(): SimObject[] {
    const me = this.obj;
    const cfg = this.cfg;
    const world = this.world;
    const partition = world.services.partition;
    const near = partition.inRange(me.pos, cfg.radius + boundingSphereRadius(me.geometry) + 1, 'boundingSphere3d', (o) => {
      if (o === me || hasStatus(o.status, 'destroyed')) return false;
      if (cfg.exactMatch && o.template !== me.template) return false;
      if (hordeViewOf(o) === undefined) return false;
      if (!cfg.kindOf.every((k) => o.template.kinds.includes(k))) return false;
      if (cfg.alliesOnly && world.relationship(me.owner, o.owner) !== 'allies') return false;
      return true;
    });
    return near.filter((o) => partition.distance(me, o, 'boundingSphere3d') <= cfg.radius);
  }

  update(ctx: UpdateContext): Sleep {
    const now = ctx.tick;
    if (!this.started) {
      // EA constructor: the first update comes after a random 1..updateRate ticks so that modules do not all scan on one tick
      this.started = true;
      return this.world.rng.int(1, Math.max(1, this.cfg.updateRateTicks));
    }
    const me = this.obj;
    if (this.infantry || now > this.lastRefresh + this.cfg.updateRateTicks) {
      this.lastRefresh = now;
      const members = this.candidates();
      if (members.length >= this.cfg.minCount - 1) {
        // H1: we really are in the thick part of the horde
        this.inHorde = true;
        this.trueMember = true;
      } else {
        this.inHorde = false;
        this.trueMember = false;
        // H2: rub-off, a true member nearby pulls us in
        const rubSq = this.cfg.rubOffRadius * this.cfg.rubOffRadius;
        for (const other of members) {
          if (!hordeViewOf(other)?.isTrueHordeMember()) continue;
          const dx = other.pos.x - me.pos.x;
          const dy = other.pos.y - me.pos.y;
          if (dx * dx + dy * dy <= rubSq) { this.inHorde = true; break; }
        }
      }
      evaluateMoraleBonus(this.world, me);
    }
    return this.infantry ? this.cfg.updateRateTicks : 1;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.inHorde);
    h.bool(this.trueMember);
    h.f64(this.lastRefresh);
    h.bool(this.started);
  }
}

export const hordeFactory: ComponentFactory = {
  type: 'horde',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new Horde(moduleKey(obj, ctx, 'horde'), obj, config as HordeRuntimeConfig, ctx.world);
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Horde);
