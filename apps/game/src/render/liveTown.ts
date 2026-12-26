// The living town: what moves or glows on the map props, as pure functions of a prop's uid and the clock. Client render only: nothing here reads or writes the sim, so nothing is in a hash.
//  - Windows: a building's lit share, from its uid. Some buildings are dark (nobody home), some fully lit, most a mix chosen per window. The shader (propTint.ts) reads the code this file packs
//    into the instance colour's alpha and lights the windows of the baked mask (docs/plans/window-lighting.md) whose rank falls below the share.
//  - Traffic lights: green 8 s, amber 2 s, red 10 s (a 20 s cycle, so a light half a cycle behind is red exactly while the other is green or amber).
//  - Rotors: a turbine or windmill's `rotor` part turns about its hub; the angle is a function of time with a phase and speed per uid.
import { hash01 } from './propStandIns';

/** The templates whose walls have lit windows: houses, shops, flats. The four landmarks, barns and warehouses keep their own look. */
export const WINDOWED: ReadonlySet<string> = new Set(
  ['CivCottage', 'CivHouse', 'CivShop', 'CivBlock', 'TownHouse', 'SuburbRanch', 'SuburbHouse', 'RowShop', 'Farmhouse'].map((n) => `u2050.prop.${n}`),
);

export type WindowMode = 'dark' | 'lit' | 'mixed';

/** Shares of the town: 20% of buildings are dark, 18% fully lit, the rest mixed (a quarter to three quarters of the windows lit). */
export const WINDOW_SHARES = { dark: 0.2, lit: 0.18 } as const;

export interface WindowLook { mode: WindowMode; /** 0 to 255: the share of windows lit. */ share: number; /** 0 to 4095: decorrelates the windows of two buildings. */ seed: number }

/** The window pattern of a building, from its uid alone. */
export function windowLook(uid: string): WindowLook {
  const r = hash01(uid, 21);
  const seed = Math.floor(hash01(uid, 22) * 4096);
  if (r < WINDOW_SHARES.dark) return { mode: 'dark', share: 0, seed };
  if (r < WINDOW_SHARES.dark + WINDOW_SHARES.lit) return { mode: 'lit', share: 255, seed };
  return { mode: 'mixed', share: Math.round(255 * (0.25 + 0.5 * hash01(uid, 23))), seed };
}

/** The instance colour alpha that carries a look to the shader: 4 + seed * 256 + share (exact in a float32). Below 4 the instance has no windows. */
export const windowCode = (l: WindowLook): number => 4 + l.seed * 256 + l.share;

/**
 * Whether the window of rank `rank` (0..1, the mask's G channel: tools/skin-art/window_mask.py spreads a building's windows evenly over 0..1) is lit for a building's look: the shader's
 * rule. The building's seed turns the ranks round the circle, so the share s lights those that land in [0, s): a lit building (share 1) lights every window, a dark one (0) none,
 * a mixed one about its share of them, and each window is wholly on or off.
 */
export const windowLit = (rank: number, l: WindowLook): boolean => { const x = rank + fract(l.seed * 0.618034); return x - Math.floor(x) < l.share / 255; };
const fract = (x: number): number => x - Math.floor(x);

// ---------------------------------------------------------------------------------------------------- traffic lights

export const TRAFFIC = { green: 8, amber: 2, red: 10 } as const;
export const TRAFFIC_CYCLE = TRAFFIC.green + TRAFFIC.amber + TRAFFIC.red;
export type SignalPhase = 'green' | 'amber' | 'red';

/** Which lamp is on at `t` seconds for a light whose cycle starts `offset` seconds late. */
export function signalAt(t: number, offset: number): SignalPhase {
  const c = (((t - offset) % TRAFFIC_CYCLE) + TRAFFIC_CYCLE) % TRAFFIC_CYCLE;
  return c < TRAFFIC.green ? 'green' : c < TRAFFIC.green + TRAFFIC.amber ? 'amber' : 'red';
}

/** A light's offset from its uid: one of the two halves of the cycle, so a junction's two directions (uids the map pairs) can be given opposite halves; the in-half spread keeps a whole town from blinking together. */
export function signalOffset(uid: string): number { return hash01(uid, 31) < 0.5 ? 0 : TRAFFIC_CYCLE / 2; }

// ---------------------------------------------------------------------------------------------------- rotors

/** A rotor's angle (radians) at `t` seconds: a phase and a speed per uid. `rpm` is the nominal speed of the template. */
export function rotorAngle(t: number, uid: string, rpm: number): number {
  const speed = (rpm * (0.85 + 0.3 * hash01(uid, 41)) * Math.PI * 2) / 60;
  return hash01(uid, 42) * Math.PI * 2 + speed * t;
}

/** Revolutions per minute of each rotor template (a game's turbine turns faster than a real one, so the turn reads at game zoom). */
export const ROTOR_RPM: Readonly<Record<string, number>> = { 'u2050.prop.WindTurbine': 9, 'u2050.prop.FarmWindmill': 14 };

// ---------------------------------------------------------------------------------------------------- the parts the layer animates

export type PartRole = 'rotor' | 'lamp_red' | 'lamp_amber' | 'lamp_green' | 'lamp_light';

/** The part names of the art contract. A glb part (or a stand-in's) with one of these names, with or without the layer's index suffix, is animated. */
export function roleOfPartName(name: string): PartRole | undefined {
  const m = /^(rotor|lamp_red|lamp_amber|lamp_green|lamp_light)\d*$/.exec(name);
  return m === null ? undefined : (m[1] as PartRole);
}

export type RGB = readonly [number, number, number];
export const LAMP_COLOURS: Readonly<Record<Exclude<PartRole, 'rotor'>, RGB>> = {
  lamp_red: [1, 0.12, 0.08], lamp_amber: [1, 0.62, 0.06], lamp_green: [0.1, 0.9, 0.35], lamp_light: [1, 0.76, 0.38],
};
const DIM = 0.1;

/** The instance colour of a lamp part now: its colour at full strength when on, a tenth of it when off. A street lamp is always on. */
export function lampColour(role: Exclude<PartRole, 'rotor'>, t: number, offset: number): RGB {
  const on = role === 'lamp_light' || signalAt(t, offset) === role.slice('lamp_'.length);
  const k = on ? 1 : DIM;
  const c = LAMP_COLOURS[role];
  return [c[0] * k, c[1] * k, c[2] * k];
}
