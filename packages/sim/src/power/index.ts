// Owner: WP-A. Power and radar (plan 6.8; docs/components/power.md, radar.md, overcharge.md): the power plant's rods animation
// timer, the control-rods upgrade, overcharge, the radar dish and the radar upgrade. The brown-out itself (radar off, `powered`
// objects `underpowered`, slower production) is the economy's (`player/economy.ts`).
// `parts/a.ts` imports `powerFactories` and `registerPower`.

import type { Component, ComponentFactory, DamageInfo, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { setCondition } from '../core/status';
import type { EconomyContributor } from '../player/economy';
import { upgradeFactory } from '../upgrades/mux';
import type { MuxConfig } from '../upgrades/mux';
import { persistClasses, withState } from '../persist/registry';

const ticks = (n: unknown): number => (typeof n === 'number' && n > 0 ? Math.max(1, Math.trunc(n)) : 1);

// ---- the power plant (EA PowerPlantUpdate.cpp) ----------------------------------------------------------------------------

export interface PowerPlantConfig { rodsExtendTimeTicks: number }

/** What the control-rods upgrade and overcharge ask of the plant's animation component. */
export interface PowerPlantRuntime {
  extendRods(extend: boolean): void;
}

class PowerPlant implements Component, PowerPlantRuntime {
  readonly type = 'powerPlant';
  private extended = false;
  /** Tick the extension finishes, 0 = no timer. */
  private doneAt = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: PowerPlantConfig, private readonly world: World) {}

  extendRods(extend: boolean): void {
    if (extend) {
      if (this.extended) return;
      setCondition(this.obj.conditions, 'powerPlantUpgrading', true);
      this.extended = true;
      const wait = ticks(this.cfg.rodsExtendTimeTicks);
      this.doneAt = this.world.tick + wait;
      this.world.wakeIn(this.obj, this, wait);
    } else {
      // they de-extend instantly
      setCondition(this.obj.conditions, 'powerPlantUpgrading', false);
      setCondition(this.obj.conditions, 'powerPlantUpgraded', false);
      this.extended = false;
      this.doneAt = 0;
    }
  }

  update(ctx: UpdateContext): Sleep {
    if (this.doneAt === 0) return SLEEP_FOREVER;
    if (ctx.tick < this.doneAt) return this.doneAt - ctx.tick;
    setCondition(this.obj.conditions, 'powerPlantUpgrading', false);
    setCondition(this.obj.conditions, 'powerPlantUpgraded', true);
    this.doneAt = 0;
    return SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.extended);
    h.f64(this.doneAt);
  }
}

const plantOf = (obj: SimObject): (Component & PowerPlantRuntime) | undefined =>
  obj.components.find((c): c is Component & PowerPlantRuntime => c.type === 'powerPlant' && 'extendRods' in c);

const powerPlantFactory: ComponentFactory = {
  type: 'powerPlant',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const key = ctx.template.components.find((c) => c.type === 'powerPlant')?.key ?? 'powerPlant';
    const cfg = config as Partial<PowerPlantConfig>;
    if (typeof cfg.rodsExtendTimeTicks !== 'number') return { type: 'powerPlant', key, writeHash: () => {} };
    return new PowerPlant(key, obj, cfg as PowerPlantConfig, ctx.world);
  },
};

// ---- control rods (EA PowerPlantUpgrade.cpp) ------------------------------------------------------------------------------

/** Adds the template's `energy.bonus` to the owner when it fires and takes it back when the object goes (`onDelete`). */
const upgradePowerPlantFactory = upgradeFactory<MuxConfig>('upgrade.powerPlant', (obj, _cfg, world) => {
  const st = {
    applied: 0,
    /** What `releaseEconomy` took back, for `reacquireEconomy` after an owner change (Milestone 6b). */
    held: 0,
  };
  const release = (): void => {
    st.held = st.applied;
    while (st.applied > 0) {
      world.services.economy.addPowerBonus(obj, false);
      st.applied--;
    }
  };
  const members: Partial<Component> & EconomyContributor = withState({
    releaseEconomy: release,
    reacquireEconomy(): void {
      for (; st.held > 0; st.held--) {
        world.services.economy.addPowerBonus(obj, true);
        st.applied++;
      }
    },
  }, st);
  return {
    apply(): void {
      world.services.economy.addPowerBonus(obj, true);
      st.applied++;
      plantOf(obj)?.extendRods(true);
    },
    hash: (h) => h.u32(st.applied),
    members,
  };
});

// ---- overcharge (EA OverchargeBehavior.cpp) -------------------------------------------------------------------------------

export interface OverchargeConfig {
  /** Percent of max health drained per second (3 is 3 percent). */
  healthPercentToDrainPerSecond: number;
  /** Fraction of max health below which overcharge turns itself off (`...Percent` in the ruleset, converted by the content compiler). */
  notAllowedWhenHealthBelowFraction?: number;
  notAllowedWhenHealthBelowPercent?: number;
}

export interface OverchargeRuntime {
  readonly active: boolean;
  toggle(): void;
  enable(on: boolean): void;
}

class Overcharge implements Component, OverchargeRuntime, EconomyContributor {
  readonly type = 'overcharge';
  active = false;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: OverchargeConfig, private readonly world: World) {}

  toggle(): void {
    this.enable(!this.active);
  }

  enable(on: boolean): void {
    if (on === this.active) return;
    const economy = this.world.services.economy;
    plantOf(this.obj)?.extendRods(on);
    if (on) {
      economy.addPowerBonus(this.obj, true);
      this.active = true;
      this.world.wake(this.obj, this);
    } else {
      economy.addPowerBonus(this.obj, false);
      this.active = false;
    }
  }

  update(_ctx: UpdateContext): Sleep {
    if (!this.active) return SLEEP_FOREVER;
    const body = this.obj.slots.body;
    if (body === undefined) return 1;
    const info: DamageInfo = {
      source: this.obj.id,
      sourcePlayer: this.obj.owner,
      damageType: 'penalty',
      deathType: 'normal',
      amount: (body.maxHealth * (this.cfg.healthPercentToDrainPerSecond / 100)) / 30,
      weapon: null,
    };
    body.attemptDamage(info);
    const floor = this.cfg.notAllowedWhenHealthBelowFraction ?? (this.cfg.notAllowedWhenHealthBelowPercent ?? 0) / 100;
    if (this.active && body.health < body.maxHealth * floor) this.enable(false);
    return 1;
  }

  releaseEconomy(): void {
    if (!this.active) return;
    this.world.services.economy.addPowerBonus(this.obj, false);
    this.active = false;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.active);
  }
}

const overchargeFactory: ComponentFactory = {
  type: 'overcharge',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const key = ctx.template.components.find((c) => c.type === 'overcharge')?.key ?? 'overcharge';
    const cfg = config as Partial<OverchargeConfig>;
    if (typeof cfg.healthPercentToDrainPerSecond !== 'number') return { type: 'overcharge', key, writeHash: () => {} };
    return new Overcharge(key, obj, cfg as OverchargeConfig, ctx.world);
  },
};

/** The overcharge runtime of an object, if it has the module. */
export function overchargeOf(obj: SimObject): OverchargeRuntime | undefined {
  return obj.components.find((c): c is Component & OverchargeRuntime => c.type === 'overcharge' && 'toggle' in c);
}

// ---- radar (EA RadarUpdate.cpp, RadarUpgrade.cpp) -------------------------------------------------------------------------

export interface RadarConfig { radarExtendTimeTicks: number }

export interface RadarRuntime { extend(): void }

class Radar implements Component, RadarRuntime {
  readonly type = 'radar';
  private doneAt = 0;
  private complete = false;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: RadarConfig, private readonly world: World) {}

  extend(): void {
    setCondition(this.obj.conditions, 'radarExtending', true);
    this.doneAt = this.world.tick + this.cfg.radarExtendTimeTicks;
    this.complete = false;
    this.world.wakeIn(this.obj, this, ticks(this.cfg.radarExtendTimeTicks) + 1);
  }

  update(ctx: UpdateContext): Sleep {
    if (this.doneAt === 0 || this.complete) return SLEEP_FOREVER;
    if (ctx.tick <= this.doneAt) return this.doneAt + 1 - ctx.tick; // EA: `frame > extendDoneFrame`
    this.complete = true;
    this.doneAt = 0;
    setCondition(this.obj.conditions, 'radarExtending', false);
    setCondition(this.obj.conditions, 'radarUpgraded', true);
    return SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.f64(this.doneAt);
    h.bool(this.complete);
  }
}

const radarFactory: ComponentFactory = {
  type: 'radar',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const key = ctx.template.components.find((c) => c.type === 'radar')?.key ?? 'radar';
    const cfg = config as Partial<RadarConfig>;
    if (typeof cfg.radarExtendTimeTicks !== 'number') return { type: 'radar', key, writeHash: () => {} };
    return new Radar(key, obj, cfg as RadarConfig, ctx.world);
  },
};

interface UpgradeRadarConfig extends MuxConfig { disableProof?: boolean; offWhileDisabled?: boolean }

/** Counts one more radar facility for the owner (`Player::addRadar`) and extends the dish; takes it back when the object goes. */
const upgradeRadarFactory = upgradeFactory<UpgradeRadarConfig>('upgrade.radar', (obj, cfg, world) => {
  const mem = {
    applied: false,
    /** The facility was counted for the old owner when `World.changeOwner` released it (Milestone 6b): count it for the new one. */
    held: false,
    /** `offWhileDisabled` only: the object is disabled, so its facility is not counted for the moment. */
    ...(cfg.offWhileDisabled === true ? { suspended: false } : {}),
  } as { applied: boolean; held: boolean; suspended?: boolean };
  const proof = cfg.disableProof === true;
  const members: Partial<Component> & EconomyContributor = withState({
    releaseEconomy(): void {
      if (!mem.applied) return;
      if (mem.suspended !== true) world.services.economy.addRadar(obj.owner, proof, false);
      mem.applied = false;
      mem.held = true;
    },
    reacquireEconomy(): void {
      if (!mem.held) return;
      mem.held = false;
      if (mem.suspended !== true) world.services.economy.addRadar(obj.owner, proof, true);
      mem.applied = true;
    },
    // Null Directive pilot P4: with `offWhileDisabled` a disabled headquarters is not a radar facility until it is enabled again
    ...(cfg.offWhileDisabled === true ? {
      onDisabledEdge(_c: unknown, becomingDisabled: boolean): void {
        if (!mem.applied || mem.suspended === becomingDisabled) return;
        mem.suspended = becomingDisabled;
        world.services.economy.addRadar(obj.owner, proof, !becomingDisabled);
      },
    } : {}),
  }, mem);
  return {
    apply(): void {
      world.services.economy.addRadar(obj.owner, proof, true);
      mem.applied = true;
      const dish = obj.components.find((c): c is Component & RadarRuntime => c.type === 'radar' && 'extend' in c);
      dish?.extend();
    },
    hash: (h) => { h.bool(mem.applied); if (mem.suspended !== undefined) h.bool(mem.suspended); },
    members,
  };
});

export const powerFactories: readonly ComponentFactory[] = [powerPlantFactory, upgradePowerPlantFactory, overchargeFactory, radarFactory, upgradeRadarFactory];

/** Power has no commands of its own: `toggleOvercharge` is registered by `commands/`. */
export function registerPower(_world: World): void {}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(PowerPlant, Overcharge, Radar);
