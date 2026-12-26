// `dynamicShroudClearingRange` (EA `DynamicShroudClearingRangeUpdate`, DynamicShroudClearingRangeUpdate.cpp:89-286). Spec: docs/components/dynamic-shroud-range.md.
//
// The Spy Satellite ping, the Spy Drone and the Radar Van ping reveal ground in a circle whose radius grows, holds and shrinks on a fixed timeline instead of staying at the template's
// `ShroudClearingRange`. The module counts `stateCountDown` down from `ShrinkDelay + ShrinkTime` once per tick and derives the phase from three deadlines on that countdown:
//     not started: countdown above growStart   (the first `GrowDelay` ticks; the circle is whatever the template says until the first change)
//     growing:     growStart >= countdown > sustain  (range += native / GrowTime per tick, up to native)
//     sustaining:  sustain >= countdown > shrinkStart (range = native)
//     shrinking:   shrinkStart >= countdown > 0  (range -= (native - FinalVision) / ShrinkTime per tick)
//     done:        countdown 0 (or the failsafe tick passed): range = FinalVision, one last publish, then sleeping
//   growStart = total - GrowDelay, sustain = growStart - GrowTime, shrinkStart = total - ShrinkDelay.
// The range is only PUBLISHED (`setShroudClearingRange`) when the change-interval countdown runs out: every `GrowInterval` ticks while growing, every `ChangeInterval` otherwise, the first
// time on the first update. `native` is the object's shroud range when the module was created. The grid decals are presentation and are not ported.

import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext } from '../contracts';
import { moduleKey } from '../combat/slots';
import { setShroudOverride, shroudRangeOf } from './lookRange';
import { persistClasses } from '../persist/registry';

export interface DynamicRangeRuntimeConfig {
  finalVision: number;
  changeIntervalTicks: number;
  shrinkDelayTicks: number;
  shrinkTimeTicks: number;
  growDelayTicks: number;
  growTimeTicks: number;
  growIntervalTicks: number;
}

type Phase = 'notStarted' | 'growing' | 'sustaining' | 'shrinking' | 'done' | 'sleeping';
const PHASES: readonly Phase[] = ['notStarted', 'growing', 'sustaining', 'shrinking', 'done', 'sleeping'];

class DynamicRange implements Component {
  readonly type = 'dynamicShroudClearingRange';
  private phase: Phase = 'notStarted';
  private stateCountDown: number;
  private readonly shrinkStartDeadline: number;
  private readonly growStartDeadline: number;
  private readonly sustainDeadline: number;
  private readonly doneForeverTick: number;
  private changeIntervalCountdown = 0;
  private current = 0;
  private readonly native: number;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: DynamicRangeRuntimeConfig, now: number) {
    this.stateCountDown = cfg.shrinkDelayTicks + cfg.shrinkTimeTicks;
    this.shrinkStartDeadline = this.stateCountDown - cfg.shrinkDelayTicks;
    this.growStartDeadline = this.stateCountDown - cfg.growDelayTicks;
    this.sustainDeadline = this.growStartDeadline - cfg.growTimeTicks;
    this.doneForeverTick = now + this.stateCountDown; // "a failsafe to force a shutdown on schedule"
    this.native = shroudRangeOf(obj); // captured before the module changes it
  }

  update(ctx: UpdateContext): Sleep {
    if (this.phase === 'sleeping') return SLEEP_FOREVER;
    const cfg = this.cfg;
    if (this.stateCountDown <= 0 || ctx.tick > this.doneForeverTick) this.phase = 'done';
    else if (this.stateCountDown <= this.shrinkStartDeadline) this.phase = 'shrinking';
    else if (this.stateCountDown <= this.sustainDeadline) this.phase = 'sustaining';
    else if (this.stateCountDown <= this.growStartDeadline) this.phase = 'growing';

    switch (this.phase) {
      case 'growing':
        this.current += this.native / Math.max(1, cfg.growTimeTicks);
        if (this.current >= this.native) this.phase = 'sustaining';
        break;
      case 'sustaining':
        this.current = this.native;
        break;
      case 'shrinking':
        this.current -= (this.native - cfg.finalVision) / Math.max(1, cfg.shrinkTimeTicks);
        break;
      case 'done':
        this.current = cfg.finalVision;
        break;
      default:
        break;
    }
    if (this.stateCountDown > 0) this.stateCountDown--;

    if (this.changeIntervalCountdown > 0) {
      this.changeIntervalCountdown--;
    } else {
      this.changeIntervalCountdown = this.phase === 'growing' ? cfg.growIntervalTicks : cfg.changeIntervalTicks;
      setShroudOverride(this.obj, this.current);
      if (this.phase === 'done') this.phase = 'sleeping';
    }
    return this.phase === 'sleeping' ? SLEEP_FOREVER : 1;
  }

  writeHash(h: HashWriter): void {
    h.u8(PHASES.indexOf(this.phase));
    h.i32(this.stateCountDown);
    h.u32(this.changeIntervalCountdown);
    h.f64(this.current);
    h.f64(this.native);
  }
}

export const dynamicRangeFactory: ComponentFactory = {
  type: 'dynamicShroudClearingRange',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new DynamicRange(moduleKey(obj, ctx, 'dynamicShroudClearingRange'), obj, config as DynamicRangeRuntimeConfig, ctx.tick);
  },
};

export const dynamicRangeFactories: readonly ComponentFactory[] = [dynamicRangeFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(DynamicRange);
