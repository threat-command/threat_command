// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1), filled by WP-A and reworked after the gate: the pool of short point lights for `lightPulse` nuggets (at most 8, the oldest dropped), drawn as EA draws them: as light on the ground.
// EA's `Display::createLightPulse` adds a point light that ramps up for `IncreaseTime` and down for `DecreaseTime` (FXList.cpp:336) and the terrain and the roads add it to their vertex light
// (`HeightMapRenderObjClass::doTheDynamicLight`, `W3DRoadBuffer::loadLit4PtSection`). The first version here drew a flat additive disc just over the ground under the point; the ground's relief
// cut that plane along a contour, so the glow showed only where the ground lay below it: saturated purple and orange blotches with hard edges, a washed lower half of a building, a dark band
// across the nuke (docs/decisions.md, "Look fixes after the gate"). The ground shaders now take the live pulses as uniforms (`lookPulseLight`, `map/pulseLight.ts` is the maths and its twin),
// so there is no mesh and no draw call. Units are not lit by a pulse (EA lights them through the scene's light environment; not ported).
import type { LightPulse } from '@threat-command/client/fx/index';
import type { LookFrame, LookSubsystem } from '@threat-command/client/look/contracts';
import { MAX_GROUND_PULSES, groundPulse, packGroundPulses } from '@threat-command/client/map/pulseLight';
import type { GroundPulse } from '@threat-command/client/map/pulseLight';
import type { LookSceneFactory } from '@threat-command/client/look/worldLook';
import { fxShared } from './fxData';

export { pulseStrength } from '@threat-command/client/map/pulseLight';

class LightPulses implements LookSubsystem {
  readonly id = 'lightPulses' as const;
  private readonly slots: (LightPulse | null)[] = new Array<LightPulse | null>(MAX_GROUND_PULSES).fill(null);
  private packed: { a: number[]; b: number[]; count: number } = packGroundPulses([]);
  private active = 0;
  private started = 0;
  private readonly unbind: () => void;

  constructor(private readonly ctx: Parameters<LookSceneFactory>[0]) {
    this.unbind = ctx.world.addBinder((m) => {
      m.setArray4('lookPulseA', this.packed.a);
      m.setArray4('lookPulseB', this.packed.b);
      m.setFloat('lookPulseCount', this.packed.count);
    });
  }

  update(frame: LookFrame): void {
    const shared = fxShared(this.ctx.scene);
    for (const p of shared.pulses.splice(0)) {
      // a free slot, else the oldest pulse's
      let at = this.slots.indexOf(null);
      if (at < 0) at = this.slots.reduce((best, s, i) => ((s as LightPulse).startTick < ((this.slots[best] as LightPulse).startTick) ? i : best), 0);
      this.slots[at] = p;
      this.started++;
    }
    const now = frame.tick + frame.alpha;
    const live: GroundPulse[] = [];
    for (let i = 0; i < this.slots.length; i++) {
      const p = this.slots[i];
      if (p === null || p === undefined) continue;
      const age = now - p.startTick;
      if (age >= p.increaseTicks + p.decreaseTicks && age > 0) { this.slots[i] = null; continue; }
      const g = groundPulse(p, now);
      if (g !== null) live.push(g);
    }
    this.active = live.length;
    this.packed = packGroundPulses(live);
  }

  mapChanged(): void {
    fxShared(this.ctx.scene).pulses.length = 0;
    this.slots.fill(null);
    this.packed = packGroundPulses([]);
    this.active = 0;
  }

  counters(): Readonly<Record<string, number>> {
    return { active: this.active, started: this.started, queued: fxShared(this.ctx.scene).pulses.length };
  }

  dispose(): void {
    this.unbind();
    this.slots.fill(null);
  }
}

export const createLightPulsesSubsystem: LookSceneFactory = (ctx) => new LightPulses(ctx);
