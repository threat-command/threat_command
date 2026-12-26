// The shot sound of a 2050 weapon by its kind (rifle, machinegun, cannon, rocket, missile, artillery, laser, flak, sniper, flame, bomb, pulse, rail).
//
// `content/packs/engine-generic/weapon-kinds.json` says which kind each weapon is (the same file makes the weapon's FX, tools/world/make-generic-look.ts). A `fire` cue plays the audio catalogue's
// own sound for the weapon or its unit when there is one (`<Unit>Weapon` in the 2050 audio pack); when there is none, the player plays the stand-in of the weapon's kind from here, so a rifle,
// a cannon, a rocket and a laser no longer share one burst of noise. The stand-ins are synthesised from nothing but a seeded noise source and sine sweeps (our own, no recording, nothing from any
// game), in the layers the 2050 synth recipes use (`tools/audio/synth.py`): a sharp transient, a body thump, a tail, and for energy weapons a falling sine. A pure function of (kind, take, rate).

/** Weapon id (lower case) to kind. Empty until a 2050 game installs its look. */
let kinds: ReadonlyMap<string, string> = new Map();

export const WEAPON_SOUND_KINDS = ['rifle', 'machinegun', 'cannon', 'rocket', 'missile', 'artillery', 'laser', 'flak', 'sniper', 'flame', 'bomb', 'pulse', 'rail'] as const;
export type WeaponSoundKind = (typeof WEAPON_SOUND_KINDS)[number];

/** Registers the weapon-kinds document (`gen.weapon-kinds/0`); anything that is not a map of known kinds is ignored row by row. Returns how many weapons were registered. */
export function setWeaponKinds(doc: unknown): number {
  const out = new Map<string, string>();
  const weapons = typeof doc === 'object' && doc !== null ? (doc as { weapons?: unknown }).weapons : undefined;
  if (typeof weapons === 'object' && weapons !== null) {
    for (const [id, kind] of Object.entries(weapons)) if (typeof kind === 'string' && (WEAPON_SOUND_KINDS as readonly string[]).includes(kind)) out.set(id.toLowerCase(), kind);
  }
  kinds = out;
  return out.size;
}

/** The kind of a weapon, or undefined for a weapon the document does not list (a Zero Hour weapon). */
export function weaponKindOf(weaponId: string | undefined): WeaponSoundKind | undefined {
  return weaponId === undefined ? undefined : (kinds.get(weaponId.toLowerCase()) as WeaponSoundKind | undefined);
}

/** Takes of each kind (a fast weapon fires often and wants variety). */
export const WEAPON_TAKES = 3;

// ---- building blocks -----------------------------------------------------------------------------------------------------------------------------------------

function rng(seed: number): () => number {
  let s = seed | 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 8) / 8388608 - 1; };
}

const decay = (t: number, tau: number): number => Math.exp(-t / tau);

/** One-pole low-pass of a noise run; `cut` in Hz. */
function lowpass(x: Float32Array, cut: number, rate: number): Float32Array {
  const a = 1 - Math.exp((-2 * Math.PI * cut) / rate);
  const y = new Float32Array(x.length);
  let v = 0;
  for (let i = 0; i < x.length; i++) { v += a * ((x[i] as number) - v); y[i] = v; }
  return y;
}

const highpass = (x: Float32Array, cut: number, rate: number): Float32Array => {
  const lp = lowpass(x, cut, rate);
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = (x[i] as number) - (lp[i] as number);
  return y;
};

/** A sine whose frequency falls (or rises) from f0 to f1 over `seconds` along an exponential curve. */
function sweep(f0: number, f1: number, seconds: number, rate: number, curve = 5): Float32Array {
  const n = Math.floor(seconds * rate);
  const y = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const k = (1 - Math.exp((-curve * i) / n)) / (1 - Math.exp(-curve));
    phase += (2 * Math.PI * (f0 + (f1 - f0) * k)) / rate;
    y[i] = Math.sin(phase);
  }
  return y;
}

/** Adds `src * gain` into `dst` starting `at` seconds in (what falls past the end is dropped). */
function mix(dst: Float32Array, src: ArrayLike<number>, at: number, gain: number, rate: number): void {
  const o = Math.floor(at * rate);
  for (let i = 0; i < src.length && o + i < dst.length; i++) dst[o + i] = (dst[o + i] as number) + (src[i] as number) * gain;
}

/** Noise shaped by an exponential decay, `attack` seconds in. */
function burst(random: () => number, seconds: number, tau: number, rate: number, attack = 0.0005): Float32Array {
  const n = Math.floor(seconds * rate);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / rate; y[i] = random() * decay(t, tau) * Math.min(1, t / attack); }
  return y;
}

function shaped(x: Float32Array, rate: number, tau: number, attack = 0.0005): Float32Array {
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { const t = i / rate; y[i] = (x[i] as number) * decay(t, tau) * Math.min(1, t / attack); }
  return y;
}

/** A delayed, duller, quieter copy: the slap from the buildings around. */
function echo(x: Float32Array, rate: number, delay: number, gain: number, cut: number): Float32Array {
  const extra = Math.floor(delay * rate);
  const y = new Float32Array(x.length + extra);
  y.set(x);
  const tap = lowpass(x, cut, rate);
  for (let i = 0; i < tap.length; i++) y[i + extra] = (y[i + extra] as number) + (tap[i] as number) * gain;
  return y;
}

// ---- recipes -------------------------------------------------------------------------------------------------------------------------------------------------

type Recipe = (random: () => number, rate: number, take: number) => Float32Array;

const crack = (random: () => number, rate: number, tau: number): Float32Array => highpass(burst(random, tau * 8, tau, rate, 0.0002), 1800, rate);

const RECIPES: Record<WeaponSoundKind, Recipe> = {
  // a rifle: one sharp crack, a short chest thump, a little room
  rifle(random, rate, take) {
    const out = new Float32Array(Math.floor(0.3 * rate));
    mix(out, crack(random, rate, 0.012), 0, 1, rate);
    mix(out, shaped(sweep(220 - take * 20, 90, 0.12, rate), rate, 0.045), 0, 0.5, rate);
    mix(out, shaped(lowpass(burst(random, 0.25, 0.07, rate), 1400, rate), rate, 0.07), 0.004, 0.45, rate);
    return echo(out, rate, 0.09, 0.22, 1800);
  },
  // a machine gun: a fast burst of three lighter cracks
  machinegun(random, rate, take) {
    const out = new Float32Array(Math.floor(0.4 * rate));
    const gap = 0.085 - take * 0.005;
    for (let i = 0; i < 3; i++) {
      mix(out, crack(random, rate, 0.008), i * gap, 0.8 - i * 0.08, rate);
      mix(out, shaped(sweep(300, 130, 0.07, rate), rate, 0.03), i * gap, 0.45, rate);
    }
    mix(out, shaped(lowpass(burst(random, 0.2, 0.06, rate), 1600, rate), rate, 0.06), 2 * gap, 0.3, rate);
    return out;
  },
  // a tank cannon: a crack, a low boom that falls in pitch, a long rumbling tail
  cannon(random, rate, take) {
    const out = new Float32Array(Math.floor(0.8 * rate));
    mix(out, crack(random, rate, 0.01), 0, 0.8, rate);
    mix(out, shaped(sweep(150 - take * 10, 42, 0.5, rate, 4), rate, 0.13), 0, 1, rate);
    mix(out, shaped(lowpass(burst(random, 0.6, 0.12, rate), 700, rate), rate, 0.13), 0.002, 0.8, rate);
    return echo(out, rate, 0.14, 0.3, 900);
  },
  // an unguided rocket: a launch thump, then a rushing whoosh that swells and fades
  rocket(random, rate, take) {
    const out = new Float32Array(Math.floor(0.9 * rate));
    mix(out, shaped(sweep(120, 55, 0.2, rate), rate, 0.06), 0, 0.8, rate);
    const n = Math.floor(0.8 * rate);
    const hiss = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / rate; hiss[i] = random() * Math.min(1, t / 0.12) * decay(Math.max(0, t - 0.12), 0.28); }
    mix(out, lowpass(highpass(hiss, 400, rate), 2600 + take * 300, rate), 0.01, 0.9, rate);
    return out;
  },
  // a guided missile: a soft pop, a thinner hiss that moves away, a seeker blip
  missile(random, rate, take) {
    const out = new Float32Array(Math.floor(1.0 * rate));
    mix(out, shaped(sweep(180, 80, 0.15, rate), rate, 0.04), 0, 0.6, rate);
    const n = Math.floor(0.9 * rate);
    const hiss = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / rate; hiss[i] = random() * Math.min(1, t / 0.2) * decay(Math.max(0, t - 0.2), 0.3); }
    mix(out, lowpass(highpass(hiss, 1500, rate), 5200, rate), 0.02, 0.55, rate);
    mix(out, shaped(sweep(2400 + take * 150, 1900, 0.07, rate, 2), rate, 0.04), 0.0, 0.25, rate);
    return out;
  },
  // artillery: a deep thump that falls to nothing, a heavy tail, a slow echo off the hills
  artillery(random, rate, take) {
    const out = new Float32Array(Math.floor(1.4 * rate));
    mix(out, crack(random, rate, 0.014), 0, 0.5, rate);
    mix(out, shaped(sweep(95 - take * 5, 28, 0.9, rate, 3.5), rate, 0.28), 0, 1.1, rate);
    mix(out, shaped(lowpass(burst(random, 1.0, 0.25, rate), 380, rate), rate, 0.3), 0.005, 0.9, rate);
    return echo(out, rate, 0.31, 0.38, 500);
  },
  // an energy weapon: a bright sine that falls fast, a sizzle on top, no body at all
  laser(random, rate, take) {
    const out = new Float32Array(Math.floor(0.35 * rate));
    const f0 = 3400 + take * 200;
    mix(out, shaped(sweep(f0, 260, 0.26, rate, 5), rate, 0.09, 0.002), 0, 0.9, rate);
    mix(out, shaped(sweep(f0 * 1.5, 520, 0.2, rate, 5), rate, 0.05, 0.002), 0, 0.3, rate);
    mix(out, shaped(highpass(burst(random, 0.15, 0.03, rate), 4000, rate), rate, 0.03), 0, 0.25, rate);
    return echo(out, rate, 0.037, 0.35, 3000);
  },
  // flak: a sharp pop and a ragged second burst, a puff of low noise
  flak(random, rate, take) {
    const out = new Float32Array(Math.floor(0.5 * rate));
    mix(out, crack(random, rate, 0.012), 0, 1, rate);
    mix(out, shaped(sweep(160, 70, 0.15, rate), rate, 0.05), 0, 0.6, rate);
    mix(out, crack(random, rate, 0.016), 0.07 + take * 0.01, 0.7, rate);
    mix(out, shaped(lowpass(burst(random, 0.3, 0.09, rate), 1100, rate), rate, 0.1), 0.07, 0.5, rate);
    return out;
  },
  // a sniper rifle: one very sharp crack, a ringing ping, a long tail echoing back from far off
  sniper(random, rate, take) {
    const out = new Float32Array(Math.floor(1.1 * rate));
    mix(out, crack(random, rate, 0.006), 0, 1, rate);
    mix(out, shaped(sweep(2600 + take * 100, 700, 0.3, rate, 4), rate, 0.07, 0.0008), 0, 0.3, rate);
    mix(out, shaped(sweep(160, 70, 0.2, rate), rate, 0.06), 0, 0.45, rate);
    mix(out, shaped(lowpass(burst(random, 0.6, 0.18, rate), 1200, rate), rate, 0.2), 0.004, 0.3, rate);
    return echo(out, rate, 0.34, 0.3, 1400);
  },
  // a flame thrower: a hiss with a ragged, crackling edge
  flame(random, rate, take) {
    const n = Math.floor(0.6 * rate);
    const out = new Float32Array(n);
    const hiss = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / rate; hiss[i] = random() * Math.min(1, t / 0.04) * decay(Math.max(0, t - 0.08), 0.22) * (0.65 + 0.35 * random()); }
    mix(out, lowpass(highpass(hiss, 500, rate), 3400, rate), 0, 1, rate);
    mix(out, shaped(sweep(75 + take * 5, 45, 0.4, rate), rate, 0.15, 0.01), 0, 0.55, rate);
    return out;
  },
  // a microwave or EMP pulse (the Hush, the Pulse Battery): a rising electric whine over a low hum, a crackle of discharge
  pulse(random, rate, take) {
    const out = new Float32Array(Math.floor(0.6 * rate));
    mix(out, shaped(sweep(220 + take * 20, 880, 0.45, rate), rate, 0.18, 0.01), 0, 0.7, rate);
    mix(out, shaped(sweep(440 + take * 40, 1760, 0.45, rate), rate, 0.18, 0.01), 0, 0.25, rate);
    mix(out, shaped(lowpass(burst(random, 0.4, 0.2, rate), 2500, rate), rate, 0.2), 0.05, 0.3, rate);
    return echo(out, rate, 0.05, 0.3, 2000);
  },
  // a bomb leaving its rack: a clunk, then a falling whistle
  bomb(random, rate, take) {
    const out = new Float32Array(Math.floor(1.0 * rate));
    mix(out, shaped(sweep(140, 60, 0.12, rate), rate, 0.04), 0, 0.8, rate);
    mix(out, crack(random, rate, 0.008), 0, 0.3, rate);
    mix(out, shaped(sweep(2000 + take * 100, 650, 0.8, rate, 2.5), rate, 0.4, 0.05), 0.08, 0.28, rate);
    return out;
  },
  // a railgun: a rising electric whine for a few hundredths of a second, then one hard sonic crack and a thump with a short ringing tail
  rail(random, rate, take) {
    const out = new Float32Array(Math.floor(0.9 * rate));
    mix(out, shaped(sweep(900 + take * 60, 4200, 0.06, rate, 1.5), rate, 0.05, 0.004), 0, 0.35, rate);
    mix(out, crack(random, rate, 0.005), 0.055, 1, rate);
    mix(out, shaped(sweep(130, 48, 0.25, rate), rate, 0.07), 0.055, 0.6, rate);
    mix(out, shaped(sweep(3300 + take * 120, 1500, 0.22, rate, 3), rate, 0.06, 0.0008), 0.055, 0.2, rate);
    return echo(out, rate, 0.21, 0.28, 1800);
  },
};

/** The stand-in shot sound of a weapon kind, mono at `rate`, peak 0.8. `take` (0..WEAPON_TAKES-1) varies the noise and a few settings. */
export function weaponStandIn(kind: WeaponSoundKind, rate: number, take = 0): Float32Array {
  const seed = 0x2050 + WEAPON_SOUND_KINDS.indexOf(kind) * 7919 + take * 104729;
  const x = RECIPES[kind](rng(seed), rate, take % WEAPON_TAKES);
  // a 1 ms fade-in and a 20 ms fade-out keep every file from clicking, then the peak is set
  const fin = Math.floor(0.001 * rate);
  const fout = Math.floor(0.02 * rate);
  let peak = 0;
  for (let i = 0; i < x.length; i++) {
    let g = 1;
    if (i < fin) g *= i / fin;
    if (x.length - i < fout) g *= (x.length - i) / fout;
    x[i] = (x[i] as number) * g;
    peak = Math.max(peak, Math.abs(x[i] as number));
  }
  const scale = peak > 0 ? 0.8 / peak : 1;
  for (let i = 0; i < x.length; i++) x[i] = (x[i] as number) * scale;
  return x;
}

/**
 * The stand-in for a cue the catalogue has no sound for: a `fire` cue of a weapon whose kind is known gets the shot of its kind (key and a maker of the samples), anything else gets null and the player's plain
 * stand-in. The key is the cache key of the buffer.
 */
export function kindStandIn(cueName: string, variant: string | undefined, rate: number, take: number): { key: string; make(): Float32Array } | null {
  if (cueName !== 'fire') return null;
  const kind = weaponKindOf(variant);
  if (kind === undefined) return null;
  const t = take % WEAPON_TAKES;
  return { key: `stand-in:fire:${kind}:${t}`, make: () => weaponStandIn(kind, rate, t) };
}
