// What stays on screen when an object dies (see `deathRules.ts` for the timing and the Zero Hour behaviour each style ports). The sim removes a 2050 object the tick it dies, so
// every corpse is a client-side drawable placed from the object's last pose; no sim state, no hash. One `Corpse` per dead object:
//   body       an infantry unit: its own art in the `dying` picture (the fall clip), lying, then sinking and fading.
//   structure  its wreck art collapsing to low rubble with dust, then clearing; also cleared at once when something is built on it.
//   aircraft   an airborne machine falls tumbling, burning and smoking, bursts on the ground and leaves its wreck.
//   vehicle    its wreck art, smoking for a while, then fading.
import { TransformNode, Vector3, type AbstractMesh, type Scene } from '@babylonjs/core';
import { conditionBit } from '@threat-command/packs/sim';
import type { Pose } from '../sim/snapshotStore';
import { SkinInstance, type SkinSwitches, type SkinTemplate } from './skin';
import type { PuffLayer } from './puffs';
import {
  AIRCRAFT_WRECK_LIFE_MS, BODY_LIFE_MS, CLEAR_MS, COLLAPSE_FALL_MS, COLLAPSE_WAIT_MS, RUBBLE_HEIGHT, RUBBLE_LIFE_MS, bodyAt, collapseAt, corpseConditions, crashAt, crashSeconds, deathStyle,
  fadeAlpha, ruinAt, wreckUnderFootprint, type DeathStyle,
} from './deathRules';
import { MAX_WRECKS, WRECK_LIFE_MS } from './wreckRules';

const FIRING = [conditionBit('firingA'), conditionBit('firingB'), conditionBit('firingC')];
const MOVING = conditionBit('moving');
const DYING = conditionBit('dying');
const REALLY = conditionBit('reallyDamaged');
const bit = (c: Uint32Array, i: number): boolean => (((c[i >> 5] ?? 0) >>> (i & 31)) & 1) === 1;

export interface DeathHost {
  skin(template: string): SkinTemplate | undefined;
  switches(): SkinSwitches;
  color(owner: number): string;
  /** Terrain height under a sim point. */
  groundAt(x: number, y: number): number;
  /** Whether the engine-side looks are on (bodies, crashes): off for Zero Hour, whose sim plays its own slow deaths. */
  procedural(): boolean;
}

/** What the unit layer knows of the dead object when it hands it over. */
export interface DeathSpec {
  last: Pose;
  /** The template whose art was drawn (a disguised object draws its disguise). */
  template: string;
  kinds: readonly string[];
  /** Footprint radius and height from the catalog, in world units. */
  radius: number;
  height: number;
  /** Velocity in sim units per second, or null when unknown. */
  vel: { x: number; y: number } | null;
  /**
   * A 2050 wreck object stands where it died and draws the same burnt-out art for the rest of its life: the corpse must not draw that art too. A vehicle's corpse then draws nothing but its
   * smoke; a building still falls as itself and, when the ruin would take its place, hands the picture over to the wreck instead.
   */
  handOver?: boolean;
}

interface Corpse {
  id: number;
  style: DeathStyle;
  root: TransformNode;
  skin: SkinInstance | null;
  /** The pose the skin is drawn from, at the origin. */
  pose: Pose;
  bornMs: number;
  radius: number;
  height: number;
  last: Pose;
  /** Set when something was built on it: the time it started to sink away. */
  clearedAt: number | null;
  acc: { smoke: number; fire: number; dust: number };
  burst: number;
  // aircraft
  crash: { h0: number; speed: number; dx: number; dy: number; spin: number; hitMs: number | null; ground: number } | null;
  /** Wreck-art template key when a different skin is swapped in on landing. */
  wreckTmpl: SkinTemplate | undefined;
  tilt: { pitch: number; roll: number };
  /** The height a corpse rests at when nothing moves it (a vehicle's wreck, a landed aircraft): the base the clearing sink is taken from. */
  restY: number;
  /**
   * A structure drawn as itself while it falls (the 2050 art, whose wreck is a real ruin): at the end of the fall it is swapped for the ruin (`ruined`), which stands at its own
   * size. Without it (Zero Hour, or a template with no art of its own) the wreck art is squashed to rubble height instead, as it always was.
   */
  fallArt: boolean;
  ruined: boolean;
  /** The wreck object draws the ruin: the corpse drops its picture when the ruin would take its place (a vehicle's corpse never had one). */
  handOver: boolean;
}

const rnd = (id: number, k: number): number => {
  let x = (id * 2654435761 + k * 40503) >>> 0;
  x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
  return x / 4294967296;
};

export class DeathLayer {
  private readonly corpses: Corpse[] = [];
  private readonly seen = new Set<number>();

  constructor(private readonly scene: Scene, private readonly host: DeathHost, private readonly puffs: PuffLayer) {}

  /** Whether an object already left something (an object leaves one). */
  has(id: number): boolean { return this.seen.has(id); }

  /**
   * Whether a corpse is still drawing the picture a 2050 wreck at (x, y) of `template` will take over (the falling building): the wreck waits until it is gone, so the two never show
   * together and the ruin appears as the dust hides the fall.
   */
  covers(x: number, y: number, template: string): boolean {
    return this.corpses.some((c) => c.handOver && c.skin !== null && c.last.template === template && Math.hypot(c.last.x - x, c.last.y - y) < 2);
  }

  /** Corpses and wrecks drawn now (for tests and QA). */
  count(): number { return this.corpses.length; }

  /** How many of each style are drawn. */
  countOf(style: DeathStyle): number { return this.corpses.filter((c) => c.style === style).length; }

  /** The owner of an object that left a corpse. */
  ownerOf(id: number): number | undefined { return this.corpses.find((c) => c.id === id)?.last.owner; }

  /** The scene node of a corpse, for tests and QA. */
  rootOf(id: number): TransformNode | null { return this.corpses.find((c) => c.id === id)?.root ?? null; }

  /**
   * Starts a corpse from a spec. `wreckTmpl` is the wreck art of the template (undefined when it has none); `died` is the sim's word that the object died. Returns the style that was
   * started, or 'none'.
   */
  add(spec: DeathSpec, wreckTmpl: SkinTemplate | undefined, nowMs: number): DeathStyle {
    const { last } = spec;
    if (this.seen.has(last.id)) return 'none';
    let style = deathStyle(spec.kinds, wreckTmpl !== undefined);
    if (!this.host.procedural() && (style === 'body')) return 'none';
    if (!this.host.procedural() && style === 'aircraft') style = 'vehicle'; // the plain wreck, as before
    const art = this.host.skin(spec.template);
    let skin: SkinInstance | null = null;
    let crash: Corpse['crash'] = null;
    let fallArt = false;
    const root = new TransformNode(`wreck${last.id}`, this.scene);
    root.position.set(last.x, last.z, -last.y);
    root.rotation.y = last.yaw;
    const mk = (tmpl: SkinTemplate, label: string): SkinInstance => {
      const s = new SkinInstance(tmpl, `${label}:${last.template}#${last.id}`, this.host.switches());
      s.setTeam(this.host.color(last.owner));
      s.root.parent = root;
      return s;
    };
    const at = (conditions: Uint32Array): Pose => ({ ...last, x: 0, y: 0, z: 0, yaw: 0, conditions, dead: false, health: 1, turretYaw: [0, 0], turretPitch: [0, 0], aflame: false });
    let pose = at(new Uint32Array(last.conditions.length));
    if (style === 'body') {
      if (art === undefined || bit(last.conditions, DYING)) return 'none'; // no art, or the sim already played this death (a slow death keeps the object while it falls)
      skin = mk(art, 'body');
      pose = at(corpseConditions(last, { dying: DYING, firing: FIRING, moving: MOVING }));
    } else if (style === 'structure' || style === 'vehicle') {
      if (wreckTmpl === undefined) return 'none';
      if (style === 'structure' && this.host.procedural() && art !== undefined) {
        // the building falls as itself, damaged and no longer firing, then the ruin takes its place under the dust
        fallArt = true;
        skin = mk(art, 'collapse');
        const c = new Uint32Array(last.conditions);
        for (const f of FIRING) c[f >> 5] = ((c[f >> 5] ?? 0) & ~(1 << (f & 31))) >>> 0;
        c[REALLY >> 5] = ((c[REALLY >> 5] ?? 0) | (1 << (REALLY & 31))) >>> 0;
        pose = at(c);
      } else if (spec.handOver === true) {
        // the wreck object draws this art: a vehicle's corpse adds its smoke only, and a building with no art of its own to fall as is left to the wreck
        if (style === 'structure') return 'none';
      } else skin = mk(wreckTmpl, 'wreck');
    } else if (style === 'aircraft') {
      const ground = this.host.groundAt(last.x, last.y);
      const h0 = last.z - ground;
      if (h0 > 8 && art !== undefined) {
        // an aircraft shot down in the air falls as itself, then becomes its wreck on landing
        skin = mk(art, 'crash');
        const sp = spec.vel === null ? 0 : Math.hypot(spec.vel.x, spec.vel.y);
        const dx = sp > 0.01 && spec.vel !== null ? spec.vel.x / sp : Math.cos(last.yaw);
        const dy = sp > 0.01 && spec.vel !== null ? spec.vel.y / sp : Math.sin(last.yaw);
        const c = new Uint32Array(last.conditions);
        pose = at(corpseConditions({ ...last, conditions: c }, { dying: DYING, firing: FIRING, moving: MOVING }));
        pose.conditions[REALLY >> 5] = ((pose.conditions[REALLY >> 5] ?? 0) | (1 << (REALLY & 31))) >>> 0;
        crash = { h0, speed: sp, dx, dy, spin: rnd(last.id, 1) < 0.5 ? -1 : 1, hitMs: null, ground };
      } else if (wreckTmpl !== undefined) {
        skin = mk(wreckTmpl, 'wreck');
      } else return 'none';
    } else return 'none';
    this.seen.add(last.id);
    this.corpses.push({
      id: last.id, style, root, skin, pose, bornMs: nowMs, radius: spec.radius, height: Math.max(6, spec.height), last, clearedAt: null, acc: { smoke: 0, fire: 0, dust: 0 }, burst: 0,
      crash, wreckTmpl, tilt: { pitch: (rnd(last.id, 2) - 0.5) * 0.14, roll: (rnd(last.id, 3) - 0.5) * 0.16 }, restY: last.z, fallArt, ruined: false, handOver: spec.handOver === true,
    });
    while (this.corpses.length > MAX_WRECKS) this.dispose(this.corpses.shift()!);
    return style;
  }

  /** Clears the wrecks under a new structure's footprint: they sink away (EA removes dead objects and rubble when a structure is placed, `clearRemovableForConstruction`). */
  clearUnder(center: { x: number; y: number }, yaw: number, halfX: number, halfY: number, nowMs: number): number {
    let n = 0;
    for (const c of this.corpses) {
      if (c.clearedAt !== null) continue;
      if (wreckUnderFootprint({ x: c.last.x, y: c.last.y }, Math.max(c.radius, 6), center, yaw, halfX, halfY)) { c.clearedAt = nowMs; n++; }
    }
    return n;
  }

  private lifeOf(c: Corpse): number {
    return c.style === 'body' ? BODY_LIFE_MS : c.style === 'structure' ? RUBBLE_LIFE_MS : c.style === 'aircraft' ? AIRCRAFT_WRECK_LIFE_MS : WRECK_LIFE_MS;
  }

  private setAlpha(c: Corpse, a: number): void {
    if (c.skin === null) return;
    const meshes: AbstractMesh[] = c.skin.root.getChildMeshes();
    for (const m of meshes) m.visibility = a;
  }

  /** Advances every corpse; `nowMs` and `dt` (seconds) are the frame's. */
  tick(nowMs: number, dt: number): void {
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i] as Corpse;
      const age = nowMs - c.bornMs;
      if (c.clearedAt !== null && nowMs - c.clearedAt >= CLEAR_MS) { this.dispose(c); this.corpses.splice(i, 1); continue; }
      let alpha = 1;
      if (c.style === 'body') {
        if (age >= BODY_LIFE_MS) { this.dispose(c); this.corpses.splice(i, 1); continue; }
        const b = bodyAt(age);
        alpha = b.alpha;
        c.root.position.y = c.last.z - b.sink * c.height;
      } else if (c.style === 'structure') {
        if (age >= RUBBLE_LIFE_MS) { this.dispose(c); this.corpses.splice(i, 1); continue; }
        alpha = this.structure(c, age, dt);
      } else if (c.style === 'aircraft') {
        const gone = this.aircraft(c, nowMs, dt);
        if (gone) { this.dispose(c); this.corpses.splice(i, 1); continue; }
        alpha = c.crash?.hitMs === null ? 1 : fadeAlpha(nowMs - (c.crash?.hitMs ?? c.bornMs), AIRCRAFT_WRECK_LIFE_MS);
      } else {
        if (age >= WRECK_LIFE_MS) { this.dispose(c); this.corpses.splice(i, 1); continue; }
        alpha = fadeAlpha(age, WRECK_LIFE_MS);
        c.root.position.y = c.restY;
        this.smoulder(c, dt, age, 10_000, 2.2, false);
      }
      if (c.clearedAt !== null) {
        const t = (nowMs - c.clearedAt) / CLEAR_MS;
        alpha = Math.min(alpha, 1 - t);
        c.root.position.y -= t * c.height * 0.25;
      }
      if (c.skin !== null) {
        // reset, then update: the skin puts its own heading and the template turn back (as a live unit's does)
        c.skin.root.position.setAll(0);
        c.skin.root.rotation.setAll(0);
        c.skin.update(c.pose, dt);
        if (c.style === 'structure') this.shudder(c, age);
        if (alpha < 1) this.setAlpha(c, alpha);
      }
    }
  }

  /** The shake of a building that is about to fall and is falling (EA `m_maxShudder`). */
  private shudder(c: Corpse, age: number): void {
    if (c.skin === null) return;
    const s = collapseAt(age).shudder;
    if (s === 0) return;
    c.skin.root.position.x += (Math.random() - 0.5) * 2 * s * c.radius;
    c.skin.root.position.z += (Math.random() - 0.5) * 2 * s * c.radius;
  }

  private structure(c: Corpse, age: number, dt: number): number {
    const s = c.fallArt ? ruinAt(age) : collapseAt(age);
    if (c.fallArt && 'ruin' in s && s.ruin && !c.ruined) {
      if (c.handOver) { c.skin?.dispose(); c.skin = null; } else this.swapSkin(c, c.wreckTmpl, 'wreck');
      c.ruined = true;
    }   // the ruin takes the fallen building's place under the dust
    if (c.ruined) {
      c.root.scaling.set(1, 1, 1);
      c.root.rotation.x = 0;
      c.root.rotation.z = 0;
    } else {
      c.root.scaling.set(s.sxz, s.sy, s.sxz);
      c.root.rotation.x = c.tilt.pitch * s.fell;
      c.root.rotation.z = c.tilt.roll * s.fell;
    }
    c.root.position.y = c.last.z - s.sunk * c.height * RUBBLE_HEIGHT;
    const w = c.root.getWorldMatrix();
    const spot = (): Vector3 => Vector3.TransformCoordinates(new Vector3((Math.random() - 0.5) * c.radius * 1.5, 0, (Math.random() - 0.5) * c.radius * 1.5), w);
    const size = Math.max(10, c.radius * 0.5);
    if (s.phase === 'fall') {
      // dust bursts on a timer while it falls (EA SCPHASE_BURST / SCPHASE_DELAY)
      c.acc.dust += dt * (8 + c.radius / 8);
      while (c.acc.dust >= 1) {
        c.acc.dust -= 1;
        const p = spot();
        this.puffs.emit('dust', p.x, p.y + c.height * s.sy * Math.random(), p.z, { vy: 6 + Math.random() * 10, vx: (Math.random() - 0.5) * 14, vz: (Math.random() - 0.5) * 14, size: size * (0.8 + Math.random()), life: 2.2 });
      }
    }
    if (c.burst === 0 && age >= COLLAPSE_WAIT_MS) {
      c.burst = 1; // the first burst as it lets go
      for (let i = 0; i < 6; i++) { const p = spot(); this.puffs.emit('dust', p.x, p.y + 4, p.z, { vy: 8, size: size * 1.2, life: 2.4 }); }
    }
    if (c.burst === 1 && age >= COLLAPSE_WAIT_MS + COLLAPSE_FALL_MS) {
      c.burst = 2; // and the big one as it lands: a ring of dust and a flash
      this.puffs.emit('flash', c.root.position.x, c.last.z + 6, c.root.position.z, { size: c.radius * 2, life: 0.5, alpha: 0.6 });
      const n = Math.max(10, Math.min(30, Math.round(c.radius / 3)));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        this.puffs.emit('dust', c.root.position.x + Math.cos(a) * c.radius * 0.7, c.last.z + 3, c.root.position.z + Math.sin(a) * c.radius * 0.7, { vx: Math.cos(a) * 18, vz: Math.sin(a) * 18, vy: 5, size: size * 1.1, life: 2.4, keep: 0.5 });
      }
    }
    if (s.phase === 'rubble') this.smoulder(c, dt, age - COLLAPSE_WAIT_MS - COLLAPSE_FALL_MS, 18_000, 1.6, true);
    return s.alpha;
  }

  /** Smoke (and a little fire) from a wreck for the first `forMs` of its life, thinning as it goes. */
  private smoulder(c: Corpse, dt: number, ageMs: number, forMs: number, rate: number, fire: boolean): void {
    if (ageMs < 0 || ageMs > forMs) return;
    const k = 1 - ageMs / forMs;
    c.acc.smoke += dt * rate * (0.4 + 0.6 * k);
    const h = c.height * (c.ruined ? RUBBLE_HEIGHT : c.root.scaling.y);   // a ruin is as high as rubble
    while (c.acc.smoke >= 1) {
      c.acc.smoke -= 1;
      const x = c.root.position.x + (Math.random() - 0.5) * c.radius * 0.8;
      const z = c.root.position.z + (Math.random() - 0.5) * c.radius * 0.8;
      this.puffs.emit('smoke', x, c.root.position.y + h * (0.5 + Math.random() * 0.5), z, { vy: 9 + Math.random() * 6, vx: 3, size: Math.max(6, c.radius * 0.3), life: 3.2 });
      if (fire && Math.random() < 0.35 * k) this.puffs.emit('fire', x, c.root.position.y + h * 0.4, z, { vy: 6, size: Math.max(5, c.radius * 0.2), life: 0.8 });
    }
  }

  /** Returns true when the corpse is over and should be removed. */
  private aircraft(c: Corpse, nowMs: number, dt: number): boolean {
    const cr = c.crash;
    if (cr === null) {
      const age = nowMs - c.bornMs;
      if (age >= AIRCRAFT_WRECK_LIFE_MS) return true;
      c.root.position.y = c.restY;
      this.smoulder(c, dt, age, 12_000, 3, true);
      return false;
    }
    if (cr.hitMs === null) {
      const t = (nowMs - c.bornMs) / 1000;
      const k = crashAt(t, cr.h0, cr.speed, cr.spin);
      const sx = c.last.x + cr.dx * k.forward;
      const sy = c.last.y + cr.dy * k.forward;
      c.root.position.set(sx, cr.ground + k.height, -sy);
      c.root.rotation.set(k.pitch, c.last.yaw + k.yaw, k.roll);
      // the trail: black smoke and flame from the falling machine
      c.acc.smoke += dt * 16;
      while (c.acc.smoke >= 1) {
        c.acc.smoke -= 1;
        this.puffs.emit('smoke', sx, cr.ground + k.height, -sy, { vy: 4, size: Math.max(7, c.radius * 0.5), life: 2.6, vx: -cr.dx * 3, vz: cr.dy * 3 });
        this.puffs.emit('fire', sx, cr.ground + k.height, -sy, { vy: 2, size: Math.max(6, c.radius * 0.4), life: 0.6 });
      }
      if (k.landed || t >= crashSeconds(cr.h0) + 0.2) this.land(c, cr, nowMs, sx, sy);
    }
    if (cr.hitMs !== null) {
      c.root.position.y = c.restY;
      this.smoulder(c, dt, nowMs - cr.hitMs, 12_000, 3, true);
    }
    return cr.hitMs !== null && nowMs - cr.hitMs >= AIRCRAFT_WRECK_LIFE_MS;
  }

  /** The machine hits the ground: a burst of fire, dust and smoke, then it lies as its wreck (the live picture when it has no wreck art), tilted where it came to rest. */
  private land(c: Corpse, cr: NonNullable<Corpse['crash']>, nowMs: number, sx: number, sy: number): void {
    cr.hitMs = nowMs;
    const r = Math.max(8, c.radius);
    this.puffs.emit('flash', sx, cr.ground + 6, -sy, { size: r * 3, life: 0.6 });
    for (let i = 0; i < 9; i++) this.puffs.emit('fire', sx + (Math.random() - 0.5) * r, cr.ground + 3, -sy + (Math.random() - 0.5) * r, { vy: 14 + Math.random() * 16, vx: (Math.random() - 0.5) * 30, vz: (Math.random() - 0.5) * 30, size: r * 0.7, life: 0.9, keep: 0.5 });
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      this.puffs.emit('dust', sx, cr.ground + 2, -sy, { vx: Math.cos(a) * 22, vz: Math.sin(a) * 22, vy: 5, size: r * 0.9, life: 2.2, keep: 0.5 });
    }
    for (let i = 0; i < 5; i++) this.puffs.emit('smoke', sx + (Math.random() - 0.5) * r, cr.ground + 6, -sy + (Math.random() - 0.5) * r, { vy: 12, size: r * 0.8, life: 3.4 });
    c.restY = cr.ground;
    c.root.position.set(sx, cr.ground, -sy);
    // the crashed hulk is modelled lying (rolled, nose crushed, half buried): it takes the heading it fell with and no tilt of its own, or it would rise out of the ground
    c.root.rotation.set(c.wreckTmpl === undefined ? c.tilt.pitch - 0.1 : 0, c.last.yaw + 0.8 * cr.spin * Math.min(1.5, crashSeconds(cr.h0)), c.wreckTmpl === undefined ? c.tilt.roll * 1.6 : 0);
    this.swapSkin(c, c.wreckTmpl, 'wreck');
  }

  /** Replaces what a corpse draws with another art (the wreck on landing, the ruin when a building has fallen), in no condition at all. */
  private swapSkin(c: Corpse, tmpl: SkinTemplate | undefined, label: string): void {
    if (tmpl === undefined || c.skin === null) return;
    c.skin.dispose();
    const s = new SkinInstance(tmpl, `${label}:${c.last.template}#${c.id}`, this.host.switches());
    s.setTeam(this.host.color(c.last.owner));
    s.root.parent = c.root;
    c.skin = s;
    c.pose = { ...c.pose, conditions: new Uint32Array(c.pose.conditions.length) };
  }

  private dispose(c: Corpse): void {
    c.skin?.dispose();
    c.root.dispose(false, false);
  }

  /** Drops every corpse: a new game starts on a clean field. */
  clear(): void {
    for (const c of this.corpses) this.dispose(c);
    this.corpses.length = 0;
    this.seen.clear();
  }
}
