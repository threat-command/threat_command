// Effect stand-ins (Milestone 6b plan 7, "Effects stand-ins"): what makes a fired power legible until the look pass brings the real particle systems (`fire` stands down once they are live, see render/fx/fxData.ts `fxLive`). A power that names a
// point gets a bright flash with an expanding ring there and a beam line from the firing structure to it (the particle beam and the laser lines are one line each); the
// sim posts `specialPowerFired` with the source and the point, and that is all this reads. Paradrop parachutes are not drawn: no event says where a parachute goes.
import { Color3, Constants, Mesh, MeshBuilder, StandardMaterial, Vector3, type LinesMesh, type Scene } from '@babylonjs/core';
import { fxLive } from './fx/fxData';

const FLASH_MS = 1100;
const BEAM_MS = 700;

/** The pulse ring's timing: it sweeps out to the reach, holds, then fades; the tube is thin against the reach (the torus scales with it); the area under it is a faint wash. */
export const PULSE = { sweepMs: 450, holdMs: 900, fadeMs: 600, thickness: 0.035, discAlpha: 0.14 };

/** The pulse at `ageMs`: `reach` 0..1 of the radius (eased out) and `alpha` 0..1; null once it is gone. */
export function pulseFrame(ageMs: number): { reach: number; alpha: number } | null {
  const { sweepMs, holdMs, fadeMs } = PULSE;
  if (ageMs >= sweepMs + holdMs + fadeMs) return null;
  const t = Math.min(1, Math.max(0, ageMs / sweepMs));
  const reach = 0.08 + 0.92 * (1 - (1 - t) * (1 - t));
  const alpha = ageMs <= sweepMs + holdMs ? 1 : 1 - (ageMs - sweepMs - holdMs) / fadeMs;
  return { reach, alpha };
}

interface Live { until: number; start: number; flash: Mesh; ring: Mesh; beam: LinesMesh | null; radius: number; mats: StandardMaterial[] }

export class EffectStandIns {
  private readonly live: Live[] = [];
  private readonly flashMat: StandardMaterial;
  private readonly ringMat: StandardMaterial;

  constructor(private readonly scene: Scene, private readonly heightAt: () => (x: number, y: number) => number) {
    const flat = (name: string, c: Color3): StandardMaterial => {
      const m = new StandardMaterial(name, scene);
      m.disableLighting = true;
      m.diffuseColor = Color3.Black();
      m.emissiveColor = c;
      m.backFaceCulling = false;
      return m;
    };
    this.flashMat = flat('fx-flash', new Color3(1, 0.92, 0.65));
    this.flashMat.alphaMode = Constants.ALPHA_ADD;
    this.ringMat = flat('fx-ring', new Color3(1, 0.55, 0.2));
  }

  /** A power fired at `to` from `from` (a world point, or null when the source is not drawn). `radius` is the ring's final size. */
  fire(to: { x: number; y: number }, from: { x: number; y: number; z: number } | null, nowMs: number, radius = 60): void {
    // the look pass (WP-A): when the install's particle systems are live the power's own effects are on screen (the missile, the beam, the shells, their explosions, rings, light and shake come from
    // the objects and weapons the power creates), so the flash, ring and line that stood in for them are not drawn
    if (fxLive(this.scene)) return;
    const z = this.heightAt()(to.x, to.y);
    const flash = MeshBuilder.CreateDisc('fx-flash', { radius: 1, tessellation: 24 }, this.scene);
    flash.rotation.x = Math.PI / 2;
    flash.position.set(to.x, z + 2, -to.y);
    flash.material = this.flashMat;
    flash.isPickable = false;
    const ring = MeshBuilder.CreateTorus('fx-ring', { diameter: 2, thickness: 0.06, tessellation: 40 }, this.scene);
    ring.position.set(to.x, z + 2, -to.y);
    ring.material = this.ringMat;
    ring.isPickable = false;
    const beam = from === null ? null : MeshBuilder.CreateLines('fx-beam', { points: [new Vector3(from.x, from.z + 30, -from.y), new Vector3(to.x, z, -to.y)] }, this.scene);
    if (beam !== null) { beam.color = new Color3(1, 0.8, 0.4); beam.isPickable = false; }
    this.live.push({ start: nowMs, until: nowMs + FLASH_MS, flash, ring, beam, radius, mats: [] });
  }

  /** GLA milestone: a pickup flash (a salvage crate taken): a short tinted burst with a ring at `at`, no beam. */
  flash(at: { x: number; y: number }, hex: string, nowMs: number, radius = 28): void {
    this.fire(at, null, nowMs, radius);
    const e = this.live[this.live.length - 1] as Live;
    const tint = Color3.FromHexString(hex);
    const flashMat = this.flashMat.clone('fx-flash-tint');
    const ringMat = this.ringMat.clone('fx-ring-tint');
    flashMat.emissiveColor = tint;
    ringMat.emissiveColor = tint;
    e.flash.material = flashMat;
    e.ring.material = ringMat;
    e.mats.push(flashMat, ringMat);
  }

  /**
   * A self-centred pulse (the Argent Hush's silence, `pulseRules.ts`): a ring in `hex` that sweeps out to the power's real reach in `PULSE.sweepMs`, holds there so the player can read
   * who it caught, and fades, over a faint disc of the area. No flash, no beam. Drawn whatever `fxLive` says: no particle system of the install draws this power.
   */
  pulse(at: { x: number; y: number }, radius: number, hex: string, nowMs: number): void {
    const z = this.heightAt()(at.x, at.y);
    const tint = Color3.FromHexString(hex);
    const ringMat = this.ringMat.clone('fx-pulse-ring');
    ringMat.emissiveColor = tint;
    const discMat = this.ringMat.clone('fx-pulse-disc');
    discMat.emissiveColor = tint;
    discMat.alpha = PULSE.discAlpha;
    discMat.disableDepthWrite = true;
    const ring = MeshBuilder.CreateTorus('fx-pulse-ring', { diameter: 2, thickness: PULSE.thickness, tessellation: 96 }, this.scene);
    ring.position.set(at.x, z + 3, -at.y);
    ring.material = ringMat;
    ring.isPickable = false;
    ring.renderingGroupId = 1;
    const disc = MeshBuilder.CreateDisc('fx-pulse-disc', { radius: 1, tessellation: 96 }, this.scene);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(at.x, z + 2.5, -at.y);
    disc.material = discMat;
    disc.isPickable = false;
    disc.renderingGroupId = 1;
    this.pulses.push({ start: nowMs, ring, disc, radius, mats: [ringMat, discMat] });
  }

  private readonly pulses: { start: number; ring: Mesh; disc: Mesh; radius: number; mats: StandardMaterial[] }[] = [];

  /** The pulse rings alive now, with their centre and full reach (QA and tests). */
  pulsesShown(): { x: number; y: number; radius: number }[] {
    return this.pulses.map((p) => ({ x: p.ring.position.x, y: -p.ring.position.z, radius: p.radius }));
  }

  /** Animates and retires the effects. */
  update(nowMs: number): void {
    for (let i = this.pulses.length - 1; i >= 0; i--) {
      const p = this.pulses[i]!;
      const f = pulseFrame(nowMs - p.start);
      if (f === null) {
        p.ring.dispose(); p.disc.dispose();
        for (const m of p.mats) m.dispose();
        this.pulses.splice(i, 1);
        continue;
      }
      const r = Math.max(0.1, p.radius * f.reach);
      p.ring.scaling.set(r, 1, r);
      p.disc.scaling.set(r, r, 1);
      (p.mats[0] as StandardMaterial).alpha = f.alpha;
      (p.mats[1] as StandardMaterial).alpha = PULSE.discAlpha * f.alpha;
    }
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i] as Live;
      const t = (nowMs - e.start) / FLASH_MS;
      if (t >= 1) {
        e.flash.dispose(); e.ring.dispose(); e.beam?.dispose();
        for (const m of e.mats) m.dispose();
        this.live.splice(i, 1);
        continue;
      }
      e.flash.scaling.setAll(Math.max(0.1, e.radius * 0.5 * (1 - t)));
      e.ring.scaling.set(Math.max(0.1, e.radius * t), 1, Math.max(0.1, e.radius * t));
      if (e.beam !== null && nowMs - e.start > BEAM_MS) { e.beam.dispose(); e.beam = null; }
    }
  }

  /** Effects alive now (for QA). */
  get active(): number { return this.live.length; }
}
