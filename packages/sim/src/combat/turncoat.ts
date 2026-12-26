// Owner: 2050 Fray (docs/plans/2050-generals-fray-build.md 1.5, F7). `power.turncoat`: the Ghost Cell capstone. A point-target special power. Candidates are enemy ground vehicles (kind `vehicle`,
// not `aircraft`, assumption A5) that are finished, alive and below `healthFraction` of their maximum health, within `radius` of the point. The `count` with the lowest health fractions (ties by
// object id) change owner for good (`world.changeOwner(..., 'capture')`) and are then hot-wired (`steal.veteran`, combat/override.ts).
//
// No state of its own (the power kernel owns the reload), no random draw.

import type { TurncoatPowerConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, PowerTarget, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { sweepAllAuras } from './aura';
import { clearForNewOwner, hotWire } from './override';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');

class Turncoat implements Component, SpecialPowerUpdate {
  readonly type = 'power.turncoat';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: TurncoatPowerConfig, private readonly world: World) {}

  onCreate(): void {
    if (this.cfg.specialPower === null) return;
    const power = this.cfg.specialPower;
    this.world.powers.register(this.obj, power, { initiate: (t: PowerTarget) => this.initiate(power, t) }, {
      startsAttack: false, startsPaused: this.cfg.startsPaused, scriptOnly: this.cfg.scriptedSpecialPowerOnly, locked: false,
    });
  }

  serves(power: string): boolean { return this.cfg.specialPower !== null && power === this.cfg.specialPower; }

  targetVerdict(_power: string, target: PowerTarget): 'invalidTarget' | null {
    const o = this.obj;
    if (gone(o) || o.containedBy !== null || (o.disabled[0] ?? 0) !== 0) return 'invalidTarget';
    const p = target.pos;
    if (p === undefined || target.obj !== undefined || target.to !== undefined) return 'invalidTarget';
    return typeof p.x === 'number' && typeof p.y === 'number' && Number.isFinite(p.x + p.y) ? null : 'invalidTarget';
  }

  initiate(power: string, target: PowerTarget): boolean {
    if (this.targetVerdict(power, target) !== null) return false;
    const { world, obj, cfg } = this;
    const p = target.pos as { x: number; y: number };
    const fraction = (o: SimObject): number => (o.slots.body as NonNullable<SimObject['slots']['body']>).health / (o.slots.body as NonNullable<SimObject['slots']['body']>).maxHealth;
    const near = world.services.partition.inRange({ x: p.x, y: p.y, z: 0 }, cfg.radius, 'center2d', (o) => {
      const kinds = o.template.kinds;
      const body = o.slots.body;
      return o.owner !== 0 && body !== undefined && body.maxHealth > 0 && body.health > 0 && !gone(o) && o.constructionPercent === -1
        && kinds.includes('vehicle') && !kinds.includes('aircraft') && world.relationship(obj.owner, o.owner) === 'enemies' && body.health < body.maxHealth * cfg.healthFraction;
    });
    near.sort((a, b) => fraction(a) - fraction(b) || a.id - b.id);
    for (const o of near.slice(0, cfg.count)) {
      clearForNewOwner(o, obj.owner, world);
      if (!world.changeOwner(o, obj.owner, 'capture')) continue;
      hotWire(world, o, obj.owner);
    }
    sweepAllAuras(world);
    return true;
  }

  writeHash(_h: HashWriter): void {}
}

export const turncoatFactory: ComponentFactory = {
  type: 'power.turncoat', phase: 'normal', status: 'ported',
  create(obj, config, ctx): Component {
    const c = new Turncoat(moduleKey(obj, ctx, 'power.turncoat'), obj, config as TurncoatPowerConfig, ctx.world);
    addSpecialPowerUpdate(obj, c);
    return c;
  },
};

export const turncoatFactories: readonly ComponentFactory[] = [turncoatFactory];

persistClasses(Turncoat);
