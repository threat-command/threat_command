// Superweapon tells (2050 game): what a player sees before and while a superweapon works, drawn from what the sim already publishes (render/tellRules.ts has the rules).
//
//  * On the structure: a ring of 24 pips on the ground round it that fills with the charge (the sim's `publicTimers` percent), a faint column of light that grows with it, and, once ready,
//    every pip lit and chasing round the ring under a pulsing beacon. A paused timer keeps its row: an unpowered structure's ring is broken into four red arcs, and
//    the structure wears the no-power sign (a red bolt on a dark disc, of the family of the hidden and silence cues); a disabled one (EMP, hack, subdue) shows its frozen fill flickering cold; no row means no timer yet and nothing is drawn. The Orbital Lance's ring follows its uplink status (`PlayerBlock.uplinks`).
//    Everyone sees an enemy structure's state: the timer rows, the uplinks and the structure's pose are in every snapshot.
//  * On the map: from `specialPowerFired` (public) a target marker, red for an enemy's launch and the owner's colour for your own. It is a launch flash of a second (a ring closing on the power's
//    own radius, four chevrons, a column of light) and then gets out of the way of the power's own look. A line strike holds it as a lane along the strip that will be bombed, which clears behind
//    the last aircraft; the Lance holds it until its uplink status leaves firing/postfire, and it follows the live beam point. A decoy power's marker is only for the caster's side. The Lance's beam is drawn at the uplink's `(x, y)` while the sim says `beam`, widening from the sky and narrowing in postfire.
// Thin-instance batches (pips, rings, chevrons, columns, the broken rings and signs of structures with no power) and four shared materials: no per-structure mesh, material or texture, no render target, no extra pass, and nothing that is not a
// plain buffer, so a lost context rebuilds it with the scene.
import { Color3, Constants, StandardMaterial, type Scene } from '@babylonjs/core';
import { InstanceBatch, NO_POWER_RED, arcData, columnData, noPowerData, quadData, ringData, triangleData } from './instanceBatch';
import {
  ANNOUNCE_MS, DEFAULT_RADIUS, FADE_OUT_MS, NO_END_SIGNAL_MS, PIPS, beaconLevel, beamWidth, chargeOf, isPaused, laneAlpha, laneFromStriker, laneOf, laneProgress, markerFrame, markerHolds, markerNetMs,
  noPowerPulse, noPowerSignPx, pipLook, ringSpin, uplinkBusy, uplinkLook, uplinkMarker, type Charge, type Lane, type TellProfile,
} from './tellRules';
import type { UplinkStatus } from '@threat-command/sim';
import type { Pose } from '../sim/snapshotStore';

/** The rows of a player block the tells read (`PlayerBlock.publicTimers`, `PlayerBlock.uplinks`). */
export interface TimerRow { power: string; source: number; readyTick: number; paused: boolean; unpowered: boolean; percent: number }
export interface UplinkRow { source: number; status: UplinkStatus; x: number; y: number; beam: boolean }
export interface TimerBlock { publicTimers: readonly TimerRow[]; uplinks: readonly UplinkRow[] }

export interface FiredTell { source: number; power: string; pos: { x: number; y: number }; /** B of a line strike, when the viewer gave the order himself (nobody else is told). */ to?: { x: number; y: number } }

export interface TellHost {
  heightAt(): (x: number, y: number) => number;
  /** The owner's colour as a `#rrggbb` string. */
  ownerHex(owner: number): string | null;
  /** Footprint radius of a template (the larger half-extent of its geometry). */
  radiusOf(template: string): number;
  profileOf(power: string): TellProfile | undefined;
  local: number;
  /** The top of what is drawn of an object as a world height, and the world units a CSS pixel covers there. Null while it is not drawn. */
  topOf?(id: number): { y: number; wpp: number } | null;
  /** Whether this player is on the viewer's own side (a decoy power's marker is only for them). */
  friend?(owner: number): boolean;
}

interface Marker { source: number; power: string; x: number; y: number; z: number; bornMs: number; /** When it was told to end (it fades from there); null while it runs. */ endMs: number | null; /** The uplink has been seen busy since the order. */ seenBusy: boolean; profile: TellProfile; owner: number; /** The strip of a line strike, once it is known. */ lane: Lane | null; /** Behind this far along the lane everything has been bombed. */ clear: number; /** An aircraft of the strike has been in view. */ seenStriker: boolean; bornTick: number }

const MAX_MARKERS = 8;
const MAX_STRUCTURES = 16;
const MAX_BEAMS = 8;
/** A lane is drawn in steps this long, each at its own ground height, so it follows a slope. */
const LANE_STEP = 30;
const MAX_LANES = 6;
const LANE_STEPS = 21;
/** One running chevron of a lane every this many units, and how fast they run toward B (units a second). */
const LANE_CHEVRON = 60;
const LANE_SPEED = 95;
/** The widening time of a beam whose power the ruleset has no profile for. */
const BEAM_GROW_FALLBACK_MS = 2000;
/** A pip's piece of the ring: a little thicker than the line it sits on, and this much of its share of the circle. */
const PIP_INNER = 0.925;
const PIP_OUTER = 1.045;
const PIP_FILL = 0.74;
/** How high over the ground the rings lie: just clear of the ground cover, which cut a ring laid at its feet into loose scraps. */
const RING_LIFT = 5.5;
/** The broken ring of a structure with no power: four arcs this wide (radians), the gaps between them wide enough to see from the highest camera. */
const BROKEN_ARC = 1.05;
const BROKEN_INNER = 0.95;
const BROKEN_OUTER = 1.03;
/** The no-power sign sits on the structure's body, this far up it: over the roof it would read as the next building's. */
const SIGN_AT = 0.6;
const GLITCH: readonly [number, number, number] = [0.75, 0.9, 1];
const ENEMY: readonly [number, number, number] = [1, 0.28, 0.1];

const rgbOf = (hex: string | null): [number, number, number] => {
  if (hex === null) return [0.6, 0.85, 1];
  const c = Color3.FromHexString(hex.length === 7 ? hex : '#99d9ff');
  // lifted toward white: a pip is light, not paint
  return [c.r * 0.7 + 0.3, c.g * 0.7 + 0.3, c.b * 0.7 + 0.3];
};

export class SuperweaponTells {
  private readonly pips: InstanceBatch;
  private readonly rings: InstanceBatch;
  private readonly chevrons: InstanceBatch;
  private readonly columns: InstanceBatch;
  private readonly structureMat: StandardMaterial;
  private readonly markerMat: StandardMaterial;
  private markers: Marker[] = [];
  private readonly spin = new Map<number, number>();
  /** The uplinks of the last frame by structure, and when each beam came down and its cannon went into postfire (ms). */
  private uplinks = new Map<number, UplinkRow>();
  private readonly beamSince = new Map<number, number>();
  private readonly postfireSince = new Map<number, number>();
  private lastMs = 0;
  /** What the last frame drew (QA and the tests). */
  readonly last = {
    structures: 0, litPips: 0, markers: 0, ready: 0, charging: 0, unpowered: 0, disabled: 0, beams: 0,
    /** The widest beam drawn (0..1), and where each marker and beam was put. */
    beamWidth: 0, markerAt: [] as { source: number; x: number; y: number }[], beamAt: [] as { source: number; x: number; y: number }[],
  };

  constructor(private readonly scene: Scene, private readonly host: TellHost) {
    const additive = (name: string, depthAlways: boolean): StandardMaterial => {
      const m = new StandardMaterial(name, scene);
      m.disableLighting = true;
      m.diffuseColor = Color3.Black();
      m.emissiveColor = Color3.White();
      m.specularColor = Color3.Black();
      m.backFaceCulling = false;
      m.disableDepthWrite = true;
      m.alphaMode = Constants.ALPHA_ADD;
      // blending is on for a material with alpha below one; the instance colour carries the real brightness
      m.alpha = 0.999;
      if (depthAlways) m.depthFunction = Constants.ALWAYS;
      return m;
    };
    this.structureMat = additive('tell-structure', false);
    // a marker must read over a slope or a roof, so it ignores depth
    this.markerMat = additive('tell-marker', true);
    this.pips = new InstanceBatch(scene, 'tell-pips', arcData(PIP_INNER, PIP_OUTER, ((Math.PI * 2) / PIPS) * PIP_FILL), MAX_STRUCTURES * PIPS);
    this.rings = new InstanceBatch(scene, 'tell-rings', ringData(0.93), MAX_STRUCTURES * 2 + MAX_MARKERS * 3);
    this.chevrons = new InstanceBatch(scene, 'tell-chevrons', triangleData(), MAX_MARKERS * 4);
    this.columns = new InstanceBatch(scene, 'tell-columns', columnData(), MAX_STRUCTURES + MAX_MARKERS * 2);
    for (const b of [this.pips, this.rings, this.chevrons, this.columns]) { b.mesh.material = this.structureMat; b.mesh.renderingGroupId = 0; }
    // the marker's own pieces use the depth-ignoring material; the batches are shared, so the marker's rings and chevrons go in their own batches
    this.markerRings = new InstanceBatch(scene, 'tell-marker-rings', ringData(0.955), MAX_MARKERS * 3 + MAX_BEAMS + MAX_LANES * 2);
    this.markerChevrons = new InstanceBatch(scene, 'tell-marker-chevrons', triangleData(), MAX_MARKERS * 4 + MAX_LANES * 12);
    this.markerColumns = new InstanceBatch(scene, 'tell-marker-columns', columnData(), MAX_MARKERS * 2 + MAX_BEAMS);
    this.laneQuads = new InstanceBatch(scene, 'tell-lanes', quadData(), MAX_LANES * LANE_STEPS * 3);
    for (const b of [this.markerRings, this.markerChevrons, this.markerColumns, this.laneQuads]) b.mesh.material = this.markerMat;
    this.markerRings.mesh.renderingGroupId = 1;
    this.markerChevrons.mesh.renderingGroupId = 1;
    this.markerColumns.mesh.renderingGroupId = 1;
    this.laneQuads.mesh.renderingGroupId = 1;
    // no power is not light: its ring and sign are painted over the picture, so they keep the HUD's red on any ground (added to grass it turned orange, the supply docks' colour)
    this.brokenMat = additive('tell-broken-ring', false);
    this.signMat = additive('tell-no-power', true);
    this.brokenMat.alphaMode = this.signMat.alphaMode = Constants.ALPHA_COMBINE;
    this.broken = new InstanceBatch(scene, 'tell-broken-rings', arcData(BROKEN_INNER, BROKEN_OUTER, BROKEN_ARC, 14, 4), MAX_STRUCTURES);
    this.broken.mesh.material = this.brokenMat;
    this.signs = new InstanceBatch(scene, 'tell-no-power', noPowerData(), MAX_STRUCTURES);
    this.signs.mesh.material = this.signMat;
    this.signs.mesh.renderingGroupId = 2; // with the other marks over units
    this.broken.mesh.hasVertexAlpha = this.signs.mesh.hasVertexAlpha = true;
    for (const b of this.all()) b.end();
  }

  private readonly brokenMat: StandardMaterial;
  private readonly signMat: StandardMaterial;
  private readonly broken: InstanceBatch;
  private readonly signs: InstanceBatch;
  private readonly markerRings: InstanceBatch;
  private readonly markerChevrons: InstanceBatch;
  private readonly markerColumns: InstanceBatch;
  private readonly laneQuads: InstanceBatch;
  private all(): InstanceBatch[] { return [this.pips, this.rings, this.chevrons, this.columns, this.markerRings, this.markerChevrons, this.markerColumns, this.laneQuads, this.broken, this.signs]; }

  /** A power fired at a point (`specialPowerFired`): its marker. A power with no point has none, and neither has one with no area of its own (`TellProfile.unmarked`) or an enemy's decoys. */
  fired(e: FiredTell, owner: number, nowMs: number, tick = 0): void {
    const profile = this.host.profileOf(e.power) ?? { radius: DEFAULT_RADIUS, orbital: false, completes: false, growMs: 0 };
    if (profile.unmarked === true) return;
    if (profile.decoy === true && !(this.host.friend?.(owner) ?? owner === this.host.local)) return;
    const z = this.host.heightAt()(e.pos.x, e.pos.y);
    this.markers.push({ source: e.source, power: e.power, x: e.pos.x, y: e.pos.y, z, bornMs: nowMs, endMs: null, seenBusy: false, profile, owner, lane: profile.strike !== undefined && e.to !== undefined ? laneOf(e.pos, e.to) : null, clear: -Infinity, seenStriker: false, bornTick: tick });
    if (this.markers.length > MAX_MARKERS) this.markers.shift();
  }

  /** The sim says the power is done (`specialPowerCompleted`): the marker fades from now, and the structure stops firing. */
  completed(source: number, power: string, nowMs: number): void {
    for (const m of this.markers) if (m.source === source && m.power === power && m.endMs === null) m.endMs = nowMs;
  }

  /** Whether `source` is firing now: a Lance by its uplink status (prefire to postfire), any other power while its marker is live. */
  firing(source: number): boolean {
    const up = this.uplinks.get(source);
    if (up !== undefined) return uplinkLook(up.status).firing;
    return this.markers.some((m) => m.source === source && m.endMs === null);
  }

  update(nowMs: number, tick: number, players: readonly TimerBlock[], cur: ReadonlyMap<number, Pose>): void {
    const dt = this.lastMs === 0 ? 0 : Math.min(0.1, (nowMs - this.lastMs) / 1000);
    this.lastMs = nowMs;
    const heightAt = this.host.heightAt();
    const view = this.scene.activeCamera?.getViewMatrix().m;

    this.uplinks = new Map();
    const timers = new Map<number, TimerRow>();
    for (const block of players) {
      for (const u of block.uplinks) this.uplinks.set(u.source, u);
      for (const t of block.publicTimers) timers.set(t.source, t);
    }

    // the markers: a Lance's follows its uplink and ends when the status leaves firing/postfire, a line strike's when its last aircraft has passed; a flash is over by itself and its entry only
    // keeps the structure's firing light, until `specialPowerCompleted` (the safety net only catches an end that never came)
    for (const m of this.markers) {
      if (m.endMs !== null) continue;
      if (m.profile.strike !== undefined) { if (this.strikeOver(m, tick, nowMs, cur)) m.endMs = nowMs; continue; }
      if (nowMs - m.bornMs >= markerNetMs(m.profile)) { m.endMs = nowMs; continue; }
      if (!m.profile.orbital) continue;
      const up = this.uplinks.get(m.source);
      if (up !== undefined && uplinkBusy(up.status)) m.seenBusy = true;
      const verdict = uplinkMarker(up?.status, m.seenBusy, nowMs - m.bornMs);
      if (verdict === 'end') m.endMs = nowMs;
      else if (verdict === 'follow' && up !== undefined) { m.x = up.x; m.y = up.y; m.z = heightAt(up.x, up.y); }
    }
    this.markers = this.markers.filter((m) => m.endMs === null || nowMs - m.endMs < FADE_OUT_MS);

    for (const b of this.all()) b.begin();
    const last = this.last;
    last.structures = 0; last.litPips = 0; last.ready = 0; last.charging = 0; last.unpowered = 0; last.disabled = 0; last.beams = 0; last.beamWidth = 0; last.markerAt = []; last.beamAt = [];

    // a structure with a timer row or an uplink; one with neither has no timer yet (or it is gone) and is not drawn
    const sources = new Set<number>([...timers.keys(), ...this.uplinks.keys()]);
    for (const source of sources) {
      const p = cur.get(source);
      if (p === undefined || p.ghost || p.masked || p.dead || p.construction !== -1) continue;
      if (last.structures >= MAX_STRUCTURES) break;
      const row = timers.get(source);
      const up = this.uplinks.get(source);
      let charge: Charge | null = row === undefined ? null : chargeOf(row, tick);
      let firing = up === undefined ? this.firing(source) : false;
      let raising = false;
      if (up !== undefined) {
        // the Lance's own status drives its look while an order is under way; a paused module keeps its paused look
        const look = uplinkLook(up.status);
        firing = look.firing;
        if (look.charge !== null && !(charge !== null && isPaused(charge))) { charge = look.charge; raising = look.raising; }
      }
      if (charge === null) charge = { state: 'charging', fraction: 0 };
      const spin = (this.spin.get(p.id) ?? 0) + ringSpin(charge, firing, raising) * dt;
      this.spin.set(p.id, spin);
      const rgb = rgbOf(this.host.ownerHex(p.owner));
      const R = this.host.radiusOf(p.template) * 1.25;
      const y = heightAt(p.x, p.y) + RING_LIFT;
      for (let i = 0; i < PIPS; i++) {
        const look = pipLook(i, charge, nowMs, firing, raising);
        if (look.level <= 0.001) continue;
        const a = spin + (i / PIPS) * Math.PI * 2;
        const l = look.level;
        const c = look.glitch ? GLITCH : rgb;
        // clockwise from the top as the camera sees it: sim y is up on screen, which is the piece's own -z
        this.pips.push(p.x, y, -p.y, -a, R, 1, R, c[0] * l, c[1] * l, c[2] * l);
        if (l > 0.4) last.litPips++;
      }
      if (charge.state === 'unpowered' && !firing) {
        const k = noPowerPulse(nowMs);
        this.broken.push(p.x, y, -p.y, Math.PI / 4, R, 1, R, NO_POWER_RED[0], NO_POWER_RED[1], NO_POWER_RED[2], 0.9 * k);
        const top = view === undefined ? null : this.host.topOf?.(source) ?? null;
        if (top !== null && view !== undefined) {
          const ground = y - RING_LIFT;
          this.signs.pushFacing(p.x, ground + (top.y - ground) * SIGN_AT, -p.y, view, (noPowerSignPx(R / top.wpp) / 2) * top.wpp, k, k, k);
        }
      } else {
        // the ring they sit on: dim always, bright when ready
        const ringL = charge.state === 'ready' || firing ? 0.55 : charge.state === 'charging' ? 0.24 + 0.14 * charge.fraction : 0.08;
        this.rings.push(p.x, y - 0.2, -p.y, 0, R * 1.02, 1, R * 1.02, rgb[0] * ringL, rgb[1] * ringL, rgb[2] * ringL);
      }
      const beacon = beaconLevel(charge, nowMs, firing);
      if (beacon > 0.01) {
        const h = (40 + 160 * beacon) * (this.host.radiusOf(p.template) / 40);
        this.columns.push(p.x, y, -p.y, 0, R * 0.16, h, R * 0.16, rgb[0] * beacon * 0.6, rgb[1] * beacon * 0.6, rgb[2] * beacon * 0.6);
      }
      last.structures++;
      if (charge.state === 'ready') last.ready++; else if (charge.state === 'charging') last.charging++; else if (charge.state === 'unpowered') last.unpowered++; else last.disabled++;
    }

    // the target markers
    last.markers = 0;
    for (const m of this.markers) {
      const held = markerHolds(m.profile);
      const endMs = held ? m.endMs : Math.min(m.endMs ?? Infinity, m.bornMs + ANNOUNCE_MS);
      const f = markerFrame(nowMs - m.bornMs, endMs === null ? null : endMs - m.bornMs, held);
      if (f.alpha <= 0 && nowMs > m.bornMs) continue; // flashed and gone: the power's own look is on the ground
      const own = m.owner === this.host.local;
      const c = own ? rgbOf(this.host.ownerHex(m.owner)) : ENEMY;
      const R = m.profile.radius;
      const y = m.z + 2;
      const a = f.alpha * Math.min(1, 130 / m.profile.radius); // the ring's line widens with its radius: a wide one is dimmed, or it would be the loudest thing in the strike
      last.markers++;
      last.markerAt.push({ source: m.source, x: m.x, y: m.y });
      if (m.lane !== null && nowMs - m.bornMs > ANNOUNCE_MS) { this.drawLane(m, m.lane, nowMs, a, c, heightAt); continue; }
      this.markerRings.push(m.x, y, -m.y, 0, R, 1, R, c[0] * a * 0.9, c[1] * a * 0.9, c[2] * a * 0.9);
      this.markerRings.push(m.x, y, -m.y, 0, R * f.converge, 1, R * f.converge, c[0] * a * 0.45, c[1] * a * 0.45, c[2] * a * 0.45);
      this.markerRings.push(m.x, y, -m.y, 0, R * 0.1, 1, R * 0.1, c[0] * a, c[1] * a, c[2] * a);
      for (let k = 0; k < 4; k++) {
        const ang = f.spin + (k * Math.PI) / 2;
        // a chevron on the ring pointing at the centre (the triangle's tip is toward -z, so it is turned to face inward)
        this.markerChevrons.push(m.x + Math.sin(ang) * R * 1.08, y, -(m.y + Math.cos(ang) * R * 1.08), Math.PI - ang, Math.min(R, 120) * 0.16, 1, Math.min(R, 120) * 0.2, c[0] * a, c[1] * a, c[2] * a);
      }
      // the designator column, thin
      const rod = Math.max(1.2, R * 0.012);
      this.markerColumns.push(m.x, y, -m.y, 0, rod, 420, rod, c[0] * a * 0.7, c[1] * a * 0.7, c[2] * a * 0.7);
    }

    // the orbital beams: at the uplink's live point, only while the sim says the beam is down (not on the status: `packing` lasts a hundred seconds after the shot)
    for (const [source, up] of this.uplinks) {
      if (!up.beam) { this.beamSince.delete(source); this.postfireSince.delete(source); continue; }
      if (last.beams >= MAX_BEAMS) break;
      const since = this.beamSince.get(source) ?? nowMs;
      this.beamSince.set(source, since);
      // once narrowing has begun it stays narrowing until the beam is gone (the status moves on to packing while the last of it fades)
      if (up.status === 'postfire' && !this.postfireSince.has(source)) this.postfireSince.set(source, nowMs);
      const post = this.postfireSince.get(source);
      const profile = this.host.profileOf(timers.get(source)?.power ?? '');
      const R = profile?.radius ?? DEFAULT_RADIUS;
      const w = beamWidth(nowMs - since, post === undefined ? null : nowMs - post, profile?.growMs || BEAM_GROW_FALLBACK_MS);
      if (w <= 0.001) continue;
      const y = heightAt(up.x, up.y) + 2;
      const half = R * (0.05 + 0.1 * w);
      this.markerColumns.push(up.x, y, -up.y, 0, half, 1400, half, 0.7 * w, 0.88 * w, 1 * w);
      this.markerRings.push(up.x, y, -up.y, 0, R * (0.12 + 0.18 * w), 1, R * (0.12 + 0.18 * w), 0.7 * w, 0.88 * w, 1 * w);
      last.beams++;
      last.beamWidth = Math.max(last.beamWidth, w);
      last.beamAt.push({ source, x: up.x, y: up.y });
    }
    for (const source of [...this.beamSince.keys()]) if (!this.uplinks.has(source)) { this.beamSince.delete(source); this.postfireSince.delete(source); }
    for (const b of this.all()) b.end();
  }

  /** Reads a line strike off the aircraft in view: which way it runs (when the viewer did not order it), how much of the strip is behind the last of them, and whether it is over. */
  private strikeOver(m: Marker, tick: number, nowMs: number, cur: ReadonlyMap<number, Pose>): boolean {
    const st = m.profile.strike;
    if (st === undefined) return false;
    let rear = Infinity;
    for (const p of cur.values()) {
      if (p.template !== st.template || p.owner !== m.owner || p.ghost || p.masked || p.dead) continue;
      if (m.lane === null) m.lane = laneFromStriker(m, p, st.maxLength);
      const at = m.lane === null ? null : laneProgress(m.lane, p);
      if (at === null) continue;
      m.seenStriker = true;
      rear = Math.min(rear, at);
    }
    if (tick - m.bornTick <= (st.count - 1) * st.stepTicks) return false; // some have still to set off
    if (m.lane !== null && rear !== Infinity) m.clear = Math.max(m.clear, rear);
    if (rear === Infinity) return m.seenStriker || nowMs - m.bornMs >= NO_END_SIGNAL_MS;
    return m.lane !== null && rear > m.lane.length;
  }

  /** The strip a line strike will bomb: a glowing floor between two rails, chevrons running from A to B, a ring at each end that is known. */
  private drawLane(m: Marker, l: Lane, nowMs: number, a: number, c: readonly [number, number, number], heightAt: (x: number, y: number) => number): void {
    const R = m.profile.radius;
    const yaw = Math.atan2(l.dy, l.dx); // the quad's long side (x) along the lane: sim (x, y) is Babylon (x, -z)
    const nx = -l.dy, ny = l.dx;
    const pulse = 0.82 + 0.18 * Math.sin(nowMs * 0.006);
    const steps = Math.min(LANE_STEPS, Math.ceil(l.length / LANE_STEP));
    const step = l.length / steps;
    for (let i = 0; i < steps; i++) {
      const at = (i + 0.5) * step;
      const k = a * laneAlpha(l, at, m.clear);
      if (k <= 0.01) continue;
      const x = l.x + l.dx * at, y = l.y + l.dy * at;
      this.laneQuads.push(x, heightAt(x, y) + 2, -y, yaw, step, 1, R * 2, c[0] * k * 0.13 * pulse, c[1] * k * 0.13 * pulse, c[2] * k * 0.13 * pulse);
      for (const side of [-1, 1]) {
        const ex = x + nx * R * side, ey = y + ny * R * side;
        this.laneQuads.push(ex, heightAt(ex, ey) + 2, -ey, yaw, step, 1, 4, c[0] * k * 0.8, c[1] * k * 0.8, c[2] * k * 0.8);
      }
    }
    const n = Math.max(1, Math.floor(l.length / LANE_CHEVRON));
    const run = ((nowMs / 1000) * LANE_SPEED) / l.length;
    for (let i = 0; i < n; i++) {
      const u = (i / n + run) % 1;
      const at = u * l.length;
      const k = a * laneAlpha(l, at, m.clear) * Math.min(1, u * 8, (1 - u) * 8);
      if (k <= 0.01) continue;
      const x = l.x + l.dx * at, y = l.y + l.dy * at;
      // the triangle's tip is toward -z, which is +y in the sim: turned so it points to B
      this.markerChevrons.push(x, heightAt(x, y) + 2.5, -y, yaw - Math.PI / 2, R * 0.85, 1, R * 0.5, c[0] * k * 0.85, c[1] * k * 0.85, c[2] * k * 0.85);
    }
    const first = a * laneAlpha(l, 0, m.clear);
    if (first > 0.01) this.markerRings.push(l.x, m.z + 2, -l.y, 0, R, 1, R, c[0] * first, c[1] * first, c[2] * first);
    if (!l.known) return;
    const bx = l.x + l.dx * l.length, by = l.y + l.dy * l.length;
    const end = a * laneAlpha(l, l.length, m.clear);
    if (end > 0.01) this.markerRings.push(bx, heightAt(bx, by) + 2, -by, 0, R, 1, R, c[0] * end, c[1] * end, c[2] * end);
  }

  stats(): { pips: number; rings: number; chevrons: number; columns: number; markerRings: number; markerColumns: number; lanes: number; broken: number; signs: number } {
    return { pips: this.pips.count, rings: this.rings.count, chevrons: this.markerChevrons.count, columns: this.columns.count, markerRings: this.markerRings.count, markerColumns: this.markerColumns.count, lanes: this.laneQuads.count, broken: this.broken.count, signs: this.signs.count };
  }

  dispose(): void {
    for (const b of this.all()) b.dispose();
    this.structureMat.dispose();
    this.markerMat.dispose();
    this.brokenMat.dispose();
    this.signMat.dispose();
  }
}
