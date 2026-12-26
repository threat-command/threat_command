// Owner: WP-B (Milestone 6). Continuous fire: the Gattling spin-up (EA `FiringTracker::shotFired`, `update`, `speedUp`, `coolDown`,
// FiringTracker.cpp:84-346). Consecutive shots at the same target move a weapon through three stages, slow (spinning down or not yet
// started), mean and fast; each stage past the first is a weapon bonus condition (`continuousFireMean`, `continuousFireFast`) that the
// weapon's own bonus table turns into a faster rate of fire, and a model condition for the animation. Switching target inside the coast
// time keeps the count; going quiet for longer drops straight to slow and then to nothing.
// Spec: docs/components/continuous-fire.md

import type { HashWriter } from '../contracts';
import type { SimObject } from '../contracts';
import { setCondition } from '../core/status';
import { persistClasses } from '../persist/registry';

/** What the tracker needs from the object that owns it. */
export interface ContinuousFireHost {
  readonly obj: SimObject;
  hasBonusCondition(name: string): boolean;
  setBonusCondition(name: string, on: boolean): void;
}

/** The numbers of the weapon that was just fired. `nextShotTick` is the tick it may fire again (EA `getPossibleNextShotFrame`). */
export interface CfShot { oneShots: number; twoShots: number; coastTicks: number; nextShotTick: number }

/** Ticks between the cool-down steps once the coast time has passed (EA `LOGICFRAMES_PER_SECOND`). */
export const COOL_DOWN_STEP = 30;

export class ContinuousFire {
  shots = 0;
  victim = 0;
  /** Tick after which the count starts to cool down; 0 = no cool-down pending. */
  startCooldown = 0;

  constructor(private readonly host: ContinuousFireHost) {}

  /** 0 = slow or off, 1 = mean, 2 = fast, read from the weapon bonus conditions the tracker owns. */
  get stage(): 0 | 1 | 2 {
    if (this.host.hasBonusCondition('continuousFireFast')) return 2;
    if (this.host.hasBonusCondition('continuousFireMean')) return 1;
    return 0;
  }

  /** EA `FiringTracker::shotFired`. `victimId` is 0 for a shot at the ground. */
  shotFired(now: number, shot: CfShot, victimId: number): void {
    if (victimId === this.victim) {
      this.shots++;
    } else if (now < this.startCooldown) {
      this.shots++; // switching targets inside the coast time is valid and does not spin down
      this.victim = victimId;
    } else {
      this.shots = 1;
      this.victim = victimId;
    }
    this.startCooldown = shot.coastTicks > 0 ? shot.nextShotTick + shot.coastTicks : 0;
    const stage = this.stage;
    if (stage === 1) {
      if (this.shots < shot.oneShots) this.coolDown();
      else if (this.shots > shot.twoShots) this.speedUp();
    } else if (stage === 2) {
      if (this.shots < shot.twoShots) this.coolDown(); // the only way from fast is all the way down
    } else if (this.shots > shot.oneShots) {
      this.speedUp();
    }
  }

  /**
   * EA `FiringTracker::update`: once the coast time has passed, cool down, and again every second until the slow condition is cleared.
   * Returns the ticks until it needs to run again, or null when it has nothing pending.
   */
  update(now: number): number | null {
    if (this.startCooldown !== 0 && now > this.startCooldown) {
      this.startCooldown = now + COOL_DOWN_STEP;
      this.coolDown();
      return COOL_DOWN_STEP;
    }
    if (this.startCooldown === 0) return null;
    return Math.max(1, this.startCooldown - now + 1);
  }

  private speedUp(): void {
    const c = this.host.obj.conditions;
    const stage = this.stage;
    if (stage === 2) return;
    if (stage === 1) {
      this.host.setBonusCondition('continuousFireFast', true); // these flags are exclusive, not cumulative
      setCondition(c, 'continuousFireFast', true);
      this.host.setBonusCondition('continuousFireMean', false);
      setCondition(c, 'continuousFireMean', false);
      setCondition(c, 'continuousFireSlow', false);
    } else {
      this.host.setBonusCondition('continuousFireMean', true);
      setCondition(c, 'continuousFireMean', true);
      this.host.setBonusCondition('continuousFireFast', false);
      setCondition(c, 'continuousFireFast', false);
      setCondition(c, 'continuousFireSlow', false);
    }
  }

  private coolDown(): void {
    const c = this.host.obj.conditions;
    if (this.stage !== 0) {
      // straight to zero from wherever it is, with the spin-down animation
      setCondition(c, 'continuousFireSlow', true);
      this.host.setBonusCondition('continuousFireFast', false);
      this.host.setBonusCondition('continuousFireMean', false);
      setCondition(c, 'continuousFireFast', false);
      setCondition(c, 'continuousFireMean', false);
    } else {
      // we stop, now
      setCondition(c, 'continuousFireFast', false);
      setCondition(c, 'continuousFireMean', false);
      setCondition(c, 'continuousFireSlow', false);
      this.startCooldown = 0;
    }
    this.shots = 0;
    this.victim = 0;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.shots);
    h.u32(this.victim);
    h.f64(this.startCooldown);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(ContinuousFire);
