// The two armed capturable structures of the 2050 game, drawn as landmarks (docs/client/fx.md "Objective structures"). Drawing only: nothing here reaches the sim, and its motion uses no random
// stream at all (each drone's character comes from its number).
//
//  * Drone Tower (`u2050.obj.DroneTower`). The model carries three drones (DRONE01..03 under DRONES, each with its hull and its MUZZLE0n), which its idle clip spins round the mast. Here each
//    drone's hull and muzzle are moved onto a flight node of their own, so the clip no longer carries them, and each flies: it lifts off its slot, flies out to what the tower is shooting,
//    circles it and strafes (the tower's shots cycle over its three muzzles, so barrel n is drone n, and the shot's tracer and flash leave from that drone), moves on when the tower's target
//    changes, and comes home to hover on its slot when it has not fired for a while. The hull keeps the tower's team material, so a captured tower's drones wear the new owner's colour.
//  * Misfire Cannon (`u2050.obj.MisfireCannon`): the barrel recoils into the turret and runs out again on every shot. The shot itself (flash, smoke, the lobbed shell, the blast) is the FX
//    list `gen.fx.Fire.Siege` / `gen.fx.Hit.Siege`; the shell flies for the sim's time (packages/client/src/fx/siegeShell.ts).
import { Matrix, Quaternion, TransformNode, Vector3 } from '@babylonjs/core';
import type { LookEventOf } from '@threat-command/client/look/contracts';
import { SIEGE_WEAPONS } from '@threat-command/client/fx/siegeShell';
import type { LookSceneContext } from '@threat-command/client/look/worldLook';
import type { SkinInstance } from './skin';
import { lookLink } from './lookLink';

const TOWER = 'u2050.obj.DroneTower';
const CANNON = 'u2050.obj.MisfireCannon';
const DRONES = 3;
/** A drone that has not fired for this long goes home. */
const ENGAGE_MS = 2200;
/** Flight: top speed (world units a second), how fast the velocity follows the wish (per second), the arrival gain (per second). */
const MAX_SPEED = 150;
const STEER = 3.2;
const ARRIVE = 2.4;
/** How large a drone is drawn while out (its slot size is 1): the model's drone is 3 units across, a dot from the default camera. */
const FLY_SCALE = 1.7;
/** Barrel recoil: how far back (model units), how quickly it goes back and how long it takes to run out again. */
const RECOIL = 1.5;
const RECOIL_IN_MS = 60;
const RECOIL_OUT_MS = 900;

interface Drone {
  flight: TransformNode;
  /** The slot it hovers on at home, in the parent's space. */
  home: Vector3;
  pos: Vector3;
  vel: Vector3;
  wish: Vector3;
  prevWish: Vector3;
  yaw: number;
  bank: number;
  pitch: number;
  scale: number;
  /** The drone's own circle: its phase, way round, radius and height over the target (from its number, so every drone flies its own path). */
  phase: number;
  turn: 1 | -1;
  radius: number;
  alt: number;
  placed: boolean;
}
interface Shot { target: number | null; at: Vector3; ms: number }
interface TowerRig { kind: 'tower'; skin: SkinInstance; parent: TransformNode; drones: Drone[]; probe: TransformNode }
interface CannonRig { kind: 'cannon'; skin: SkinInstance; barrel: TransformNode; base: Vector3; axis: Vector3; firedMs: number }
type Rig = TowerRig | CannonRig;

const tmpM = new Matrix();
const tmpV = new Vector3();
const tmpF = new Vector3();
const tmpU = new Vector3();
const tmpZ = new Vector3();

export class ObjectiveLook {
  private readonly rigs = new Map<number, Rig>();
  private readonly shots = new Map<number, Shot[]>();
  private readonly seen = new Set<number>();
  private lastMs = -1;
  /** QA counters: drones drawn, of them out of their slot, barrels in recoil. */
  readonly stats = { towers: 0, drones: 0, out: 0, cannons: 0, recoiling: 0 };

  constructor(private readonly ctx: LookSceneContext) {}

  /** A shot of any object; only the two structures' shots matter here. */
  onFired(e: LookEventOf<'weaponFired'>): void {
    const units = lookLink.units;
    if (units === null) return;
    const s = units.skinOf(e.source);
    if (s === null) return;
    if (s.template.id === TOWER) {
      const list = this.shots.get(e.source) ?? Array.from({ length: DRONES }, (): Shot => ({ target: null, at: new Vector3(), ms: -Infinity }));
      this.shots.set(e.source, list);
      const shot = list[((e.barrel % DRONES) + DRONES) % DRONES] as Shot;
      shot.ms = performance.now();
      if (e.target.kind === 'object') { shot.target = e.target.id; const p = this.ctx.poseOf(e.target.id); if (p !== undefined) shot.at.set(p.x, p.z, -p.y); }
      else { shot.target = null; shot.at.set(e.target.pos.x, e.target.pos.z, -e.target.pos.y); }
    } else if (s.template.id === CANNON && SIEGE_WEAPONS.has(e.weapon)) {
      const rig = this.rigs.get(e.source);
      if (rig !== undefined && rig.kind === 'cannon') rig.firedMs = performance.now();
    }
  }

  update(on: boolean): void {
    const units = lookLink.units;
    const now = performance.now();
    const dt = this.lastMs < 0 ? 1 / 60 : Math.min(0.05, Math.max(0, (now - this.lastMs) / 1000));
    this.lastMs = now;
    const st = this.stats;
    st.towers = 0; st.drones = 0; st.out = 0; st.cannons = 0; st.recoiling = 0;
    if (units === null) return;
    this.seen.clear();
    units.forEachSkinned((id, skin, template, root, ghost) => {
      if (template.id !== TOWER && template.id !== CANNON) return;
      this.seen.add(id);
      let rig = this.rigs.get(id);
      const before = rig;
      if (rig !== undefined && (rig.skin !== skin || !this.alive(rig))) { this.drop(rig); rig = undefined; this.rigs.delete(id); }
      if (rig === undefined) {
        const made = template.id === TOWER ? this.towerRig(skin, before) : this.cannonRig(skin);
        if (made === null) return;
        rig = made;
        this.rigs.set(id, rig);
      }
      if (rig.kind === 'tower') { st.towers++; this.fly(rig, id, root, now, dt, on && !ghost); }
      else { st.cannons++; this.recoil(rig, now, on); }
    });
    // a structure out of sight keeps its rig (its drones wait where they were); one whose model is gone loses it
    for (const [id, rig] of this.rigs) if (!this.seen.has(id) && !this.alive(rig)) { this.drop(rig); this.rigs.delete(id); this.shots.delete(id); }
  }

  dispose(): void {
    for (const rig of this.rigs.values()) this.drop(rig);
    this.rigs.clear();
    this.shots.clear();
  }

  // ---- the Drone Tower ----

  private towerRig(skin: SkinInstance, before: Rig | undefined): TowerRig | null {
    const group = skin.boneNode('DRONES');
    const parent = group?.parent as TransformNode | null | undefined;
    if (group === null || parent === null || parent === undefined) return null;
    const drones: Drone[] = [];
    for (let k = 0; k < DRONES; k++) {
      const node = skin.boneNode(`DRONE0${k + 1}`);
      if (node === null) return null;
      const kids = node.getChildren(undefined, true).filter((c): c is TransformNode => c instanceof TransformNode);
      if (kids.length === 0) return null;
      const flight = new TransformNode(`droneFlight:${k}`, parent.getScene());
      flight.parent = parent;
      flight.rotationQuaternion = Quaternion.Identity();
      for (const c of kids) c.parent = flight;
      // the slot: where the model puts the drone at rest, without the clip's spin
      const home = group.position.add(node.position);
      flight.position.copyFrom(home);
      drones.push({
        flight, home, pos: new Vector3(), vel: new Vector3(), wish: new Vector3(), prevWish: new Vector3(), yaw: 0, bank: 0, pitch: 0, scale: 1,
        phase: (k * 2 * Math.PI) / DRONES + 0.4, turn: k % 2 === 0 ? 1 : -1, radius: 30 + 7 * k, alt: 20 + 5 * ((k + 1) % DRONES), placed: false,
      });
    }
    // a rebuilt model (the captured state): the drones fly on from where they were
    if (before !== undefined && before.kind === 'tower') {
      before.drones.forEach((d, k) => {
        const n = drones[k];
        if (n === undefined || !d.placed) return;
        n.pos.copyFrom(d.pos); n.vel.copyFrom(d.vel); n.yaw = d.yaw; n.bank = d.bank; n.pitch = d.pitch; n.scale = d.scale; n.placed = true;
      });
    }
    return { kind: 'tower', skin, parent, drones, probe: group };
  }

  private fly(rig: TowerRig, id: number, root: TransformNode, now: number, dt: number, on: boolean): void {
    const wm = rig.parent.computeWorldMatrix(true);
    wm.invertToRef(tmpM);
    const shots = this.shots.get(id);
    const t = now / 1000;
    const st = this.stats;
    rig.drones.forEach((d, k) => {
      st.drones++;
      const homeW = Vector3.TransformCoordinates(d.home, wm);
      if (!d.placed) { d.pos.copyFrom(homeW); d.yaw = Math.atan2(homeW.z - root.position.z, homeW.x - root.position.x); d.placed = true; }
      const shot = shots?.[k];
      let engaged = on && shot !== undefined && now - shot.ms < ENGAGE_MS;
      let focus: Vector3 | null = null;
      if (engaged && shot !== undefined) {
        if (shot.target !== null) {
          const p = this.ctx.poseOf(shot.target);
          if (p === undefined) engaged = false; // the target is gone: home, unless the tower fires again
          else shot.at.set(p.x, p.z, -p.y);
        }
        focus = shot.at;
      }
      if (engaged && focus !== null) {
        // circle the target, each drone on its own ring, height and way round, with a slow weave
        const a = d.phase + d.turn * 1.45 * t;
        const r = d.radius + 5 * Math.sin(t * 1.7 + k);
        d.wish.set(focus.x + Math.cos(a) * r, focus.y + d.alt + 3 * Math.sin(t * 2.3 + k * 1.3), focus.z + Math.sin(a) * r);
      } else {
        // home: hover on the slot
        d.wish.set(homeW.x, homeW.y + 0.35 * Math.sin(t * 2.1 + k * 2.1), homeW.z);
      }
      // the wish's own motion (the circle) is followed as well as its place, so a drone on station does not lag round its ring
      tmpV.copyFrom(d.wish).subtractInPlace(d.prevWish).scaleInPlace(dt > 0 ? 1 / dt : 0);
      if (tmpV.length() > MAX_SPEED) tmpV.normalize().scaleInPlace(MAX_SPEED);
      d.prevWish.copyFrom(d.wish);
      const to = d.wish.subtract(d.pos);
      const dist = to.length();
      const want = dist > 1e-4 ? to.scale(Math.min(MAX_SPEED, dist * ARRIVE) / dist) : Vector3.Zero();
      want.addInPlace(tmpV);
      d.vel.addInPlace(want.subtract(d.vel).scale(Math.min(1, STEER * dt)));
      if (!on) d.vel.scaleInPlace(0.9);
      d.pos.addInPlace(d.vel.scale(dt));
      // heading: at the target while strafing, else along the flight, else outward on the slot
      const speed = Math.hypot(d.vel.x, d.vel.z);
      let yawWant = d.yaw;
      const near = engaged && focus !== null && Math.hypot(focus.x - d.pos.x, focus.z - d.pos.z) < d.radius * 1.8;
      if (near && focus !== null) yawWant = Math.atan2(focus.z - d.pos.z, focus.x - d.pos.x);
      else if (speed > 10) yawWant = Math.atan2(d.vel.z, d.vel.x);
      else if (!engaged) yawWant = Math.atan2(homeW.z - root.position.z, homeW.x - root.position.x);
      let dy = yawWant - d.yaw;
      while (dy > Math.PI) dy -= 2 * Math.PI;
      while (dy < -Math.PI) dy += 2 * Math.PI;
      const turnRate = Math.max(-6, Math.min(6, dy * 5));
      d.yaw += turnRate * dt;
      // bank into the turn, nose down with speed
      const bankWant = Math.max(-0.65, Math.min(0.65, -turnRate * speed * 0.0035 - (near ? d.turn * 0.25 : 0)));
      d.bank += (bankWant - d.bank) * Math.min(1, 6 * dt);
      const pitchWant = Math.min(0.35, speed * 0.0025);
      d.pitch += (pitchWant - d.pitch) * Math.min(1, 4 * dt);
      const outW = Vector3.Distance(d.pos, homeW) > 12;
      if (outW) st.out++;
      d.scale += ((outW ? FLY_SCALE : 1) - d.scale) * Math.min(1, 3 * dt);
      this.place(d, tmpM);
    });
  }

  /** World pose of a drone to its flight node in the parent's space (the model's drone faces +x with +y up). */
  private place(d: Drone, inv: Matrix): void {
    Vector3.TransformCoordinatesToRef(d.pos, inv, d.flight.position);
    const cy = Math.cos(d.yaw), sy = Math.sin(d.yaw), cp = Math.cos(d.pitch), sp = Math.sin(d.pitch);
    tmpF.set(cy * cp, -sp, sy * cp);
    tmpU.set(cy * sp, cp, sy * sp);
    // bank: the up vector turned round the forward one
    Vector3.CrossToRef(tmpF, tmpU, tmpZ);
    tmpU.scaleInPlace(Math.cos(d.bank)).addInPlace(tmpZ.scaleInPlace(Math.sin(d.bank)));
    const lf = Vector3.TransformNormal(tmpF, inv).normalize();
    const lu = Vector3.TransformNormal(tmpU, inv);
    lu.subtractInPlace(lf.scale(Vector3.Dot(lu, lf))).normalize();
    const lz = Vector3.Cross(lf, lu).normalize();
    Quaternion.RotationQuaternionFromAxisToRef(lf, lu, lz, d.flight.rotationQuaternion as Quaternion);
    d.flight.scaling.setAll(d.scale);
  }

  // ---- the Misfire Cannon ----

  private cannonRig(skin: SkinInstance): CannonRig | null {
    const barrel = skin.boneNode('BARREL_MESH');
    const muzzle = skin.boneNode('MUZZLE01');
    if (barrel === null || muzzle === null || barrel.parent === null || muzzle.parent !== barrel.parent) return null;
    // the barrel runs back along the line from its pivot to the muzzle, in the space both share
    const axis = muzzle.position.clone();
    if (axis.lengthSquared() < 1e-6) return null;
    axis.normalize();
    return { kind: 'cannon', skin, barrel, base: barrel.position.clone(), axis, firedMs: -Infinity };
  }

  private recoil(rig: CannonRig, now: number, on: boolean): void {
    const age = now - rig.firedMs;
    let k = 0;
    if (on && age >= 0 && age < RECOIL_IN_MS + RECOIL_OUT_MS) {
      // a hard kick back, then a slow run out
      k = Math.max(0, Math.min(1, age < RECOIL_IN_MS ? age / RECOIL_IN_MS : 1 - easeInOut((age - RECOIL_IN_MS) / RECOIL_OUT_MS)));
      this.stats.recoiling++;
    }
    rig.barrel.position.set(rig.base.x - rig.axis.x * RECOIL * k, rig.base.y - rig.axis.y * RECOIL * k, rig.base.z - rig.axis.z * RECOIL * k);
  }

  // ---- upkeep ----

  private alive(rig: Rig): boolean {
    return rig.kind === 'tower' ? !rig.parent.isDisposed() && rig.drones.every((d) => !d.flight.isDisposed()) : !rig.barrel.isDisposed();
  }

  private drop(rig: Rig): void {
    if (rig.kind === 'cannon') { if (!rig.barrel.isDisposed()) rig.barrel.position.copyFrom(rig.base); return; }
    // the flight nodes hold the old model's drone hulls: they go with it
    for (const d of rig.drones) if (!d.flight.isDisposed()) d.flight.dispose();
  }
}

const easeInOut = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
