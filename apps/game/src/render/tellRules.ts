// Superweapon tells and the Rabble crowd, as rules (no Babylon): what the picture does is a function of what the sim already publishes, nothing is decided here that the sim decides.
//
//  * Charge state of a superweapon structure: the owner's `publicTimers` row (`readyTick`, `paused`, `unpowered`, `percent`, sent in every player block so an enemy's structure shows it too).
//    The row stays while the module is paused: `unpowered` is a brown-out, `paused && !unpowered` is an EMP, a hack or a subdue ("disabled"); no row means no timer yet (or it is gone).
//    The Orbital Lance also publishes its EA `PUCStatus` and its live beam through `PlayerBlock.uplinks` (see `uplinkLook`, `beamWidth`).
//  * Target marker: the `specialPowerFired` event (public: "a superweapon launch is announced to everyone") gives the point. It is a launch flash of about a second: from then on the power's own
//    look is on the ground and a marker would only cover it. Two are held while the danger is still to come: the Lance's, until its uplink status leaves firing/postfire (`uplinkMarker`), and a
//    line strike's (`StrikeFacts`), a lane from A along the aircraft's track that clears behind the last of them. A power that makes decoys marks nothing for the players it is meant to fool.
//  * Crowd: how many figures a Rabble draws and how each one mills about, from the nexus's health and a seed (its id).
import { canonicalComponentType } from '@threat-command/packs/sim';
import type { UplinkStatus } from '@threat-command/sim';

// ---- charge state -------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** `unpowered`: the module is paused because the structure has no power. `disabled`: paused by EMP, hack or subdue. */
export type ChargeState = 'charging' | 'ready' | 'unpowered' | 'disabled';
export interface TimerFacts { readyTick: number; paused: boolean; unpowered: boolean; percent: number }
/** `fraction` is 0..1, frozen at the sim's percent while unpowered or disabled. */
export interface Charge { state: ChargeState; fraction: number }

/** The state of a structure from its timer row. A paused row keeps its percent as the frozen fill. `ready`: not paused and the tick has come. Otherwise charging by the sim's own percent. */
export function chargeOf(timer: TimerFacts, tick: number): Charge {
  const fraction = clamp01(timer.percent / 100);
  if (timer.unpowered) return { state: 'unpowered', fraction };
  if (timer.paused) return { state: 'disabled', fraction };
  if (timer.readyTick <= tick) return { state: 'ready', fraction: 1 };
  return { state: 'charging', fraction };
}

/** A paused module (unpowered or disabled): nothing builds up. */
export const isPaused = (c: Charge): boolean => c.state === 'unpowered' || c.state === 'disabled';

export interface UplinkLook {
  /** What the structure shows while the cannon is in this status; null: the status says nothing, the timer row does (idle, and packing while it recharges). */
  charge: Charge | null;
  /** The ring runs the fast firing chase (prefire, firing, postfire). */
  firing: boolean;
  /** The outer nodes are opening: the ring spins up. */
  raising: boolean;
}
const LOOKS: Record<UplinkStatus, UplinkLook> = {
  idle: { charge: null, firing: false, raising: false },
  charging: { charge: { state: 'charging', fraction: 0.25 }, firing: false, raising: false },
  preparing: { charge: { state: 'charging', fraction: 0.5 }, firing: false, raising: true },
  almostReady: { charge: { state: 'charging', fraction: 0.75 }, firing: false, raising: true },
  readyToFire: { charge: { state: 'ready', fraction: 1 }, firing: false, raising: false },
  prefire: { charge: null, firing: true, raising: false },
  firing: { charge: null, firing: true, raising: false },
  postfire: { charge: null, firing: true, raising: false },
  packing: { charge: null, firing: false, raising: false },
};
/** The Orbital Lance's structure look from its EA `PUCStatus` (`PlayerBlock.uplinks[].status`): charging, preparing, almost ready and ready to fire fill and light the ring in steps, prefire to postfire run it fast. */
export function uplinkLook(status: UplinkStatus): UplinkLook { return LOOKS[status]; }

/** The statuses in which the beam's ground point `(x, y)` is the beam's, not the structure's own place. */
export const uplinkAims = (status: UplinkStatus): boolean => status === 'prefire' || status === 'firing' || status === 'postfire';
/** An order in progress: from the shot being ordered to the end of the burn (`packing` is the long recharge after it). */
export const uplinkBusy = (status: UplinkStatus): boolean => status !== 'idle' && status !== 'packing';

/** How long an ordered Lance may still read idle before its marker gives up (the order and the status travel in the same snapshot, so this is slack). */
export const UPLINK_GRACE_MS = 3000;
/**
 * What a Lance marker does this frame, from its uplink: `follow` the live point, `hold` at the fired point (the cannon is still arming), or `end`: the cannon is gone, it has left
 * firing/postfire (`packing` or `idle` after the order was under way), or the order never began within `UPLINK_GRACE_MS`.
 */
export function uplinkMarker(status: UplinkStatus | undefined, seenBusy: boolean, ageMs: number): 'follow' | 'hold' | 'end' {
  if (status === undefined) return 'end';
  if (uplinkAims(status)) return 'follow';
  if (uplinkBusy(status)) return 'hold';
  return seenBusy || ageMs > UPLINK_GRACE_MS ? 'end' : 'hold';
}

export const PIPS = 24;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export interface PipLook {
  /** 0..1 brightness of pip `i` (pip 0 is at the top, they fill clockwise). */
  level: number;
  /** The pip is the cold flicker of a disabled structure (EMP, hack, subdue). */
  glitch: boolean;
}

/** 0..1, the slow swell the broken ring and the no-power sign share. It never goes near dark: the state has to be there at any glance. */
export const noPowerPulse = (nowMs: number): number => 0.82 + 0.18 * Math.sin(nowMs * 0.003);

/** The no-power sign's size on screen in CSS pixels: in step with the structure (`radiusPx`, its ring on screen) between the smallest that reads as a bolt and the largest that is still a mark. */
export const noPowerSignPx = (radiusPx: number): number => Math.min(44, Math.max(26, radiusPx * 0.42));

/**
 * Pip `i` of the ring round a structure. Charging fills the ring in order by the sim's percent (the last, partly filled pip is fractional and the leading one breathes); ready lights
 * every pip with a slow chase round the ring; `firing` runs the chase fast at full brightness. An unpowered structure lights none: its ring is broken (`tells.ts`), and the timer
 * list has the frozen time. A disabled one keeps its frozen fill, flickering cold and fast like a bad signal.
 */
export function pipLook(i: number, charge: Charge, nowMs: number, firing: boolean, raising = false): PipLook {
  if (firing) return { level: 0.8 + 0.2 * Math.sin(nowMs * 0.02 - i * 0.7), glitch: false };
  if (charge.state === 'unpowered') return { level: 0, glitch: false };
  const filled = charge.fraction * PIPS;
  if (charge.state === 'disabled') {
    const base = i + 1 <= filled ? 0.7 : i < filled ? (filled - i) * 0.7 : 0;
    return { level: hash(i * 31 + Math.floor(nowMs / 90)) > 0.4 ? base : base * 0.08, glitch: true };
  }
  if (charge.state === 'ready') return { level: 0.72 + 0.28 * Math.sin(nowMs * 0.004 - i * (Math.PI * 2 / PIPS) * 2), glitch: false };
  if (i + 1 <= filled) return { level: raising ? 0.8 : 0.5, glitch: false };
  if (i < filled) return { level: (filled - i) * (0.5 + 0.2 * Math.sin(nowMs * 0.008)), glitch: false };
  return { level: i < filled + 1 ? 0.06 : 0.0, glitch: false };
}

/** The ring's spin in radians per second: still while charging or paused, slow when ready, fast while the Lance raises or any structure fires. */
export function ringSpin(charge: Charge, firing: boolean, raising: boolean): number {
  if (firing) return 2.4;
  if (raising) return 1.2;
  return charge.state === 'ready' ? 0.25 : 0;
}

/** 0..1 strength of the light column over the structure: none when unpowered or disabled, a faint idle glow that grows with the charge, a pulsing beacon when ready, full while firing. */
export function beaconLevel(charge: Charge, nowMs: number, firing: boolean): number {
  if (firing) return 1;
  if (isPaused(charge)) return 0;
  if (charge.state === 'ready') return 0.6 + 0.2 * Math.sin(nowMs * 0.005);
  return 0.04 + 0.1 * charge.fraction * charge.fraction;
}

// ---- target marker ------------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface TellProfile {
  /** The power's own radius (`radiusCursorRadius`), the size of the marker. */
  radius: number;
  /** An orbital beam power (the Lance, which has a `particleUplinkCannon` module): its marker follows and ends with the uplink status, and its beam comes from `PlayerBlock.uplinks`. */
  orbital: boolean;
  /** The sim tells when this power is done: an object it sends out has a `death.powerCompletion` module for it (`specialPowerCompleted`). A field or view power has no such end. */
  completes: boolean;
  /** How long the beam takes to widen (and to narrow after the burn), from the module; 0 for a power with no beam. */
  growMs: number;
  /**
   * The power has no area of its own (no `radiusCursorRadius`) and is not an orbital beam: a unit's ability (High Draw, a Ripper's leap, a capture) or an order to the player's own side. It gets no
   * marker. Neither does a line of objects (`power.lineSpawn`: smoke, fire, wall): it is on the ground within half a second, and a ring at its first point would mark the wrong place.
   */
  unmarked?: true;
  /** A line strike (`power.strikeCorridor`): aircraft cross the map to A and bomb from there to B. The marker is a lane and holds until the last of them has passed. */
  strike?: StrikeFacts;
  /** The power makes decoys (an object of kind `ghost`): its marker would tell the enemy where they are, so only the caster's own side sees it. */
  decoy?: true;
}
/** What the client reads of a `power.strikeCorridor` module: which aircraft, how many, how far apart they are made, and the longest line. */
export interface StrikeFacts { template: string; count: number; stepTicks: number; maxLength: number }
export const DEFAULT_RADIUS = 100;
/** A marker whose end never came (no `specialPowerCompleted`, no uplink status change) is dropped after this long. Not a duration: the sim says when a power is done. */
export const SAFETY_NET_MS = 180000;
/** A power that leaves only a field or view object has no end event (and no duration in the data the client reads yet): its marker is dropped after this long. */
export const NO_END_SIGNAL_MS = 20000;
/** A launch flash: the ring has closed on the radius after this long, and the flash fades from there (`FADE_OUT_MS`). The structure keeps its firing light until the sim says the power is done. */
export const ANNOUNCE_MS = 330;
/** Whether the danger is still on its way when the marker is put down: only then is the marker held; any other is a launch flash. */
export const markerHolds = (p: Pick<TellProfile, 'orbital' | 'strike'>): boolean => p.orbital || p.strike !== undefined;
/** The longest a marker of this power stays when its end never comes. */
export const markerNetMs = (p: Pick<TellProfile, 'orbital' | 'completes'>): number => (p.orbital || p.completes ? SAFETY_NET_MS : NO_END_SIGNAL_MS);

interface RulesLike { [kind: string]: { entries: unknown[] } | undefined }
interface PowerModule { specialPower?: string | null; widthGrowMs?: number; template?: string; count?: number; stepTicks?: number; maxLength?: number; ocl?: string }
/** The object creation lists that make a decoy unit (template kind `ghost`). */
function decoyLists(rules: RulesLike): Set<string> {
  const ghosts = new Set<string>();
  for (const o of (rules['objects']?.entries ?? []) as { id: string; kinds?: string[] }[]) if (o.kinds?.includes('ghost')) ghosts.add(o.id);
  const out = new Set<string>();
  for (const l of (rules['objectCreationLists']?.entries ?? []) as { id: string; steps?: { objects?: string[] }[] }[]) if (l.steps?.some((s) => s.objects?.some((t) => ghosts.has(t)))) out.add(l.id);
  return out;
}
/** The marker profile of every special power in a ruleset: the radius from `specialPowers`, whether the sim announces its end (a `death.powerCompletion` module), and, for a power whose structure has a `particleUplinkCannon` module, that it is orbital and how fast its beam widens. */
export function tellProfiles(rules: RulesLike): Map<string, TellProfile> {
  const out = new Map<string, TellProfile>();
  for (const e of (rules['specialPowers']?.entries ?? []) as { id: string; radiusCursorRadius?: number }[]) {
    out.set(e.id, { radius: e.radiusCursorRadius && e.radiusCursorRadius > 0 ? e.radiusCursorRadius : DEFAULT_RADIUS, orbital: false, completes: false, growMs: 0 });
  }
  const decoys = decoyLists(rules);
  for (const o of (rules['objects']?.entries ?? []) as { components?: { type: string; config: PowerModule }[] }[]) {
    for (const c of o.components ?? []) {
      if (c.type === 'death.powerCompletion' && c.config.specialPower != null) { const q = out.get(c.config.specialPower); if (q !== undefined) q.completes = true; continue; }
      const p = c.config.specialPower == null ? undefined : out.get(c.config.specialPower);
      if (p === undefined) continue;
      if (c.type === 'power.strikeCorridor') p.strike = { template: c.config.template ?? '', count: c.config.count ?? 1, stepTicks: c.config.stepTicks ?? 0, maxLength: c.config.maxLength ?? 600 };
      if (c.type === 'power.lineSpawn') p.unmarked = true;
      if (c.type === 'power.spawn' && decoys.has(c.config.ocl ?? '')) p.decoy = true;
      if (canonicalComponentType(c.type) !== 'particleUplinkCannon') continue;
      p.orbital = true;
      p.growMs = c.config.widthGrowMs ?? 0;
    }
  }
  // the marker shows the area a strike covers: a power with none has nothing to mark
  for (const e of (rules['specialPowers']?.entries ?? []) as { id: string; radiusCursorRadius?: number }[]) {
    const p = out.get(e.id)!;
    if (!(e.radiusCursorRadius! > 0) && !p.orbital && !p.completes) p.unmarked = true;
  }
  return out;
}

export interface MarkerFrame {
  /** Overall opacity 0..1. */
  alpha: number;
  /** Scale of the converging outer ring, as a multiple of the power's radius: a flash closes once, 1.7 to 1, and stays; a held marker closes and starts again. */
  converge: number;
  /** Spin of the chevrons, radians. */
  spin: number;
}
const FADE_IN_MS = 90;
export const FADE_OUT_MS = 420;
const CONVERGE_MS = 1300;
/** `endAgeMs`: the age at which the marker was told to end (null while it runs); it fades out over `FADE_OUT_MS` from there. `held`: the ring keeps closing instead of closing once. */
export function markerFrame(ageMs: number, endAgeMs: number | null, held = true): MarkerFrame {
  const inA = clamp01(ageMs / FADE_IN_MS);
  const outA = endAgeMs === null ? 1 : clamp01(1 - (ageMs - endAgeMs) / FADE_OUT_MS);
  const u = held ? (ageMs % CONVERGE_MS) / CONVERGE_MS : 1 - (1 - clamp01(ageMs / ANNOUNCE_MS)) ** 3;
  return { alpha: Math.min(inA, outA), converge: 1.7 - 0.7 * u, spin: ageMs * (held ? 0.0012 : 0.003) };
}

// ---- the lane of a line strike ------------------------------------------------------------------------------------------------------------------------------------------------------

/** The strip a line strike will bomb: from A along the unit vector `(dx, dy)` for `length`. `known`: B is known (the player's own order); otherwise only the direction is, read off an aircraft in view. */
export interface Lane { x: number; y: number; dx: number; dy: number; length: number; known: boolean }
/** What a lane is read off: an aircraft of the strike as the viewer's own snapshot shows it. */
export interface Striker { x: number; y: number; yaw: number }

/** The lane of an order the viewer gave (A to B). Null for a line of no length. */
export function laneOf(a: { x: number; y: number }, to: { x: number; y: number }): Lane | null {
  const length = Math.hypot(to.x - a.x, to.y - a.y);
  return length < 1 ? null : { x: a.x, y: a.y, dx: (to.x - a.x) / length, dy: (to.y - a.y) / length, length, known: true };
}
/** How far off the lane's axis an aircraft of the strike may be and still be on it (they fly it straight; two strikes at once are told apart by this). */
const TRACK_WIDTH = 12;
/**
 * The lane an aircraft in view gives away: they fly the line straight from the map edge, so one whose track runs through A shows the direction. How far they will bomb is not told to anyone but the
 * caster, so the lane is as long as the power allows and `known` is false (it is drawn thinning out). Null when this aircraft's track does not pass through A.
 */
export function laneFromStriker(a: { x: number; y: number }, s: Striker, maxLength: number): Lane | null {
  const dx = Math.cos(s.yaw), dy = Math.sin(s.yaw);
  const off = Math.abs((a.x - s.x) * dy - (a.y - s.y) * dx);
  return off > TRACK_WIDTH ? null : { x: a.x, y: a.y, dx, dy, length: maxLength, known: false };
}
/** How far along the lane an aircraft is (negative: still coming); null when it is not on this lane. */
export function laneProgress(l: Lane, s: Striker): number | null {
  const rx = s.x - l.x, ry = s.y - l.y;
  return Math.abs(rx * l.dy - ry * l.dx) > TRACK_WIDTH ? null : rx * l.dx + ry * l.dy;
}
/** Opacity of the lane at `s` along it: gone behind the last aircraft (`clear`), and thinning toward the far end when nobody told the viewer where it ends. */
export function laneAlpha(l: Lane, s: number, clear: number): number {
  const passed = clamp01((s - clear) / 40 + 0.5);
  return passed * (l.known ? 1 : clamp01(1 - s / l.length) ** 0.7);
}

/**
 * 0..1 width of an orbital beam: it widens over `growMs` from the moment the sim says the beam is down (`beamAgeMs`, `UplinkView.beam`), and narrows over the same time once the status is
 * `postfire` (`postfireAgeMs`, null before). The sim's `beam` flag is the only thing that says the beam exists; this only shapes it.
 */
export function beamWidth(beamAgeMs: number, postfireAgeMs: number | null, growMs: number): number {
  const grow = growMs > 0 ? growMs : 1;
  const inW = clamp01(beamAgeMs / grow);
  const outW = postfireAgeMs === null ? 1 : clamp01(1 - postfireAgeMs / grow);
  return Math.min(inW, outW);
}

// ---- the crowd ----------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Figures a full-strength Rabble draws round its nexus (the sim's ten members are drawn on top, as themselves). */
export const CROWD_FULL = 14;
export const CROWD_MIN = 4;
/** The crowd's radius round the nexus, in sim units, and the figure's height as a multiple of the base model scale. */
export const CROWD_RADIUS = 26;

/** The mob thins with the nexus's health (it carries the aggregate health of its members), never below a handful while it lives. */
export function crowdSize(health: number): number {
  return Math.max(CROWD_MIN, Math.round(CROWD_FULL * (0.3 + 0.7 * clamp01(health))));
}

const hash = (n: number): number => { let h = (n | 0) * 374761393 + 668265263; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export interface CrowdSlot { dx: number; dy: number; phase: number; speed: number; scale: number; tone: number; waver: number }
/** Slot `i` of the crowd of nexus `seed`: a sunflower spread over the radius (even, never a ring), with its own rhythm, size and clothing tone. Deterministic in (seed, i). */
export function crowdSlot(seed: number, i: number): CrowdSlot {
  const a = i * 2.399963 + hash(seed) * Math.PI * 2;
  const r = CROWD_RADIUS * Math.sqrt((i + 0.5) / CROWD_FULL) * (0.85 + 0.3 * hash(seed * 31 + i));
  return {
    dx: Math.cos(a) * r, dy: Math.sin(a) * r, phase: hash(seed * 17 + i * 3 + 1) * Math.PI * 2, speed: 0.7 + 0.8 * hash(seed * 13 + i * 5 + 2),
    scale: 0.82 + 0.3 * hash(seed * 7 + i * 11 + 3), tone: hash(seed * 5 + i * 19 + 4), waver: 2 + 4 * hash(seed * 3 + i * 23 + 5),
  };
}

export interface CrowdPose { dx: number; dy: number; lift: number; yaw: number; armUp: number }
/** Where figure `slot` is at `nowMs`: it mills about its slot, hops, turns, and now and then throws an arm up; a moving nexus (`moving` 0..1) makes the hops quicker and shallower, like a march. */
export function crowdPose(slot: CrowdSlot, nowMs: number, moving: number, heading: number): CrowdPose {
  const t = nowMs * 0.001 * slot.speed + slot.phase;
  const hopRate = 1 + 2.2 * moving;
  const hop = Math.abs(Math.sin(t * 3.1 * hopRate));
  return {
    dx: slot.dx + Math.sin(t * 0.9) * slot.waver, dy: slot.dy + Math.cos(t * 0.7 + slot.phase) * slot.waver,
    lift: hop * (1.6 - 0.8 * moving), yaw: heading * moving + Math.sin(t * 0.6) * (1 - moving) * 1.2 + slot.phase,
    armUp: clamp01(Math.sin(t * 1.3 + slot.phase * 2) * 2.2 - 0.9),
  };
}

/** The templates that are a mob: an object with a `spawn` module whose members share its health (`aggregateHealth`), such as the Rabble. */
export function crowdTemplates(rules: RulesLike): Set<string> {
  const out = new Set<string>();
  for (const o of (rules['objects']?.entries ?? []) as { id: string; components?: { type: string; config: { aggregateHealth?: boolean; spawnNumber?: number } }[] }[]) {
    if (o.components?.some((c) => c.type === 'spawn' && c.config.aggregateHealth === true && (c.config.spawnNumber ?? 0) > 1)) out.add(o.id);
  }
  return out;
}
