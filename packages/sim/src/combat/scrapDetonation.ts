// Owner: 2050 Fray (docs/plans/2050-generals-fray-build.md 1.5, F7). `power.scrapDetonation`: the Ghost Cell capstone. A point-target special power hosted on a structure. Every wreck within
// `radius` of the point, in ascending object id, is blown: it fires one blast at its own position (`damage` in `damageRadius`, enemies of the caster only, assumption A4), then the wreck is
// destroyed. Scrap Rain piles are wrecks and count. A press with an object, a line or a point that is not a finite pair is `invalidTarget`.
//
// No state of its own (the power kernel owns the reload), no random draw, ids walked in ascending order.

import type { ScrapDetonationPowerConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, PowerTarget, SimObject, WeaponDef, World } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { wreckOf } from '../scrap';
import { neutralBonus } from './bonuses';
import { emitWeaponDetonated } from './detonation';
import { dealWeaponDamage } from './radiusDamage';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');

/** The blast one wreck makes: `damage` inside `damageRadius`, enemies of the firer only. */
function blast(cfg: ScrapDetonationPowerConfig): WeaponDef {
  return {
    id: 'scrapDetonation', primaryDamage: cfg.damage, primaryRadius: cfg.damageRadius, secondaryDamage: cfg.damage, secondaryRadius: cfg.damageRadius,
    damageType: 'explosion', deathType: 'normal', range: 0, minRange: 0, projectile: null, projectileSpeed: 1, delayMinTicks: 0, delayMaxTicks: 0, clipSize: 0, clipReloadTicks: 0,
    autoReload: 'yes', preAttackDelayTicks: 0, preAttackType: 'perShot', radiusDamageAffects: ['enemies'], targets: [], bonuses: [], native: {},
  };
}

class ScrapDetonation implements Component, SpecialPowerUpdate {
  readonly type = 'power.scrapDetonation';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: ScrapDetonationPowerConfig, private readonly world: World) {}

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
    const wrecks = world.services.partition.inRange({ x: p.x, y: p.y, z: 0 }, cfg.radius, 'center2d', (o) => wreckOf(o) !== undefined && !gone(o));
    wrecks.sort((a, b) => a.id - b.id);
    const weapon = blast(cfg);
    for (const w of wrecks) {
      if (gone(w)) continue;
      const at = { x: w.pos.x, y: w.pos.y, z: w.pos.z };
      dealWeaponDamage(world, { weapon, bonus: neutralBonus(), sourceId: obj.id, sourcePlayer: obj.owner, victimId: null, pos: at, selfIds: [obj.id, w.id] });
      emitWeaponDetonated(world, weapon.id, obj.id, at);
      world.destroy(w.id);
    }
    return true;
  }

  writeHash(_h: HashWriter): void {}
}

export const scrapDetonationFactory: ComponentFactory = {
  type: 'power.scrapDetonation', phase: 'normal', status: 'ported',
  create(obj, config, ctx): Component {
    const c = new ScrapDetonation(moduleKey(obj, ctx, 'power.scrapDetonation'), obj, config as ScrapDetonationPowerConfig, ctx.world);
    addSpecialPowerUpdate(obj, c);
    return c;
  },
};

export const scrapDetonationFactories: readonly ComponentFactory[] = [scrapDetonationFactory];

persistClasses(ScrapDetonation);
