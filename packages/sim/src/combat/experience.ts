// Owner: WP-C. Veterancy: experience points, level thresholds, level changes (EA ExperienceTracker.cpp, Object.cpp:3088).
// Component type `experience` (synthesised from the object's `experience {value, required, trainable}` entry).
// Spec: docs/components/experience.md

import type { Component, ComponentFactory, ContentChange, Ctx, HashWriter, ObjectId, SimObject, VeterancyLevel, World } from '../contracts';
import { VETERANCY_LEVELS } from '../contracts';
import { setCondition } from '../core/status';
import type { CombatRuntime } from './runtime';
import { experienceOf, moduleKey } from './slots';
import type { CombatExperienceSlot } from './slots';
import { persistClasses } from '../persist/registry';

export interface ExperienceConfig {
  /** Experience a killer earns for destroying this object, per level of THIS object (regular, veteran, elite, heroic). */
  value: readonly number[];
  /** Total experience at which each level starts (regular is 0). */
  required: readonly number[];
  trainable: boolean;
}

const WEAPONSET_CONDITION: Record<VeterancyLevel, string | null> = {
  regular: null, veteran: 'weaponsetVeteran', elite: 'weaponsetElite', heroic: 'weaponsetHero',
};

/** EA `getVetUpgradeName`: the level's upgrade as the ruleset's `gameData.hooks` names it. Null for regular, an empty hook, or an id the ruleset does not define. */
function vetUpgradeOf(world: World, level: VeterancyLevel): string | null {
  if (level === 'regular') return null;
  const hooks = world.content.gameData.hooks;
  const id = level === 'veteran' ? hooks.veteranUpgrade : level === 'elite' ? hooks.eliteUpgrade : hooks.heroicUpgrade;
  return id !== null && world.content.upgrades.has(id) ? id : null;
}

class Experience implements Component, CombatExperienceSlot {
  readonly type = 'experience';
  level: VeterancyLevel = 'regular';
  value = 0;
  scalar = 1;
  /** EA `m_experienceSink`: another object (an Overlord) that receives the points this one earns. */
  private sink = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private cfg: ExperienceConfig, private readonly world: World) {}

  /** Milestone 7: `experience.value` / `required` changed live; the table is read when a kill is scored, so the new one is taken from the template. */
  onContentChanged(_ctx: Ctx, change: ContentChange): void {
    if (!change.templates.has(this.obj.template.id)) return;
    const spec = this.obj.template.components.find((c) => c.type === 'experience');
    if (spec !== undefined) this.cfg = spec.config as ExperienceConfig;
  }

  get trainable(): boolean {
    return this.cfg.trainable;
  }

  experienceValue(): number {
    return this.cfg.value[VETERANCY_LEVELS.indexOf(this.level)] ?? 0;
  }

  /** Adds raw points (EA `addExperiencePoints` with `canScaleForBonus` false). Ignored unless the object is trainable. */
  add(amount: number): void {
    if (this.sink !== 0) {
      const target = this.world.get(this.sink);
      if (target !== undefined) {
        experienceOf(target)?.add(amount); // not a fatal failure when the sink is gone: the points are earned here instead
        return;
      }
    }
    if (!this.cfg.trainable) return;
    this.value += Math.trunc(amount);
    this.changeLevel(this.levelForValue(this.value));
  }

  addScaled(amount: number): void {
    this.add(Math.trunc(amount * this.scalar));
  }

  /** Routes everything this object earns to `id` (EA `setExperienceSink`); `null` stops it. */
  setExperienceSink(id: ObjectId | null): void {
    this.sink = id ?? 0;
  }

  /** Sets the level and the experience to that level's minimum (EA `setVeterancyLevel`). */
  setLevel(level: VeterancyLevel): void {
    if (level === this.level) return;
    this.value = this.cfg.required[VETERANCY_LEVELS.indexOf(level)] ?? 0;
    this.changeLevel(level);
  }

  private levelForValue(v: number): VeterancyLevel {
    let idx = 0;
    while (idx + 1 < VETERANCY_LEVELS.length && v >= (this.cfg.required[idx + 1] ?? Number.POSITIVE_INFINITY)) idx++;
    return VETERANCY_LEVELS[idx] as VeterancyLevel;
  }

  private changeLevel(next: VeterancyLevel): void {
    if (next === this.level) return;
    const from = this.level;
    this.level = next;
    for (const lvl of VETERANCY_LEVELS) {
      const c = WEAPONSET_CONDITION[lvl];
      if (c !== null) setCondition(this.obj.conditions, c, lvl === next);
    }
    this.world.emit({ type: 'veterancyChanged', id: this.obj.id, from, to: next });
    this.world.notifyVeterancy(this.obj, next);
    // EA `Object::onVeterancyLevelChanged` (Object.cpp:3092): the level's own object upgrade, which the modules triggered by
    // `Upgrade_Veterancy_ELITE` and friends (a tank's auto-heal) answer to. Named by the ruleset's hooks (`findVeterancyUpgrade` looks it up by name).
    const up = vetUpgradeOf(this.world, next);
    if (up !== null) this.world.giveObjectUpgrade(this.obj, up);
  }

  onCreate(_ctx: Ctx): void {}

  writeHash(h: HashWriter): void {
    h.u8(VETERANCY_LEVELS.indexOf(this.level));
    h.f64(this.value);
    h.f64(this.scalar);
    if (this.sink !== 0) h.u32(this.sink); // written only while a sink is set, so every other state hashes as before
  }
}

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function experienceFactory(rt: CombatRuntime): ComponentFactory {
  return {
    type: 'experience',
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      const c = new Experience(moduleKey(obj, ctx, 'experience'), obj, config as ExperienceConfig, ctx.world);
      obj.slots.experience = c;
      return c;
    },
  };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Experience);
