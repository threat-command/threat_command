// E10 proof (docs/plans/environment-look.md): bigger explosions and lasting scorch marks for the 2050 game, behind `?blasts=big`. Without the flag (and always in the Zero Hour game, which plays
// its own effects) nothing here runs and the generic pack's effects draw as before. With it, `applyBlastLook` returns the FX documents with extra particle systems and three effects
// replaced (a structure's collapse, an artillery shell's blast), `particlePush` lifts large sprites clear of the ground, and the scorch layer keeps its marks.
import type { FxDocs } from '@threat-command/client/fx/index';
import type { FxListV0, FxNuggetV0, ParticleSystemV0 } from '@threat-command/packs';

let cached: boolean | null = null;

/** `?game=2050&blasts=big`. Read once: the page's URL does not change under a running game. */
export function blastLookOn(search?: string): boolean {
  if (search === undefined && cached !== null) return cached;
  const s = search ?? (typeof location === 'undefined' ? '' : location.search);
  const p = new URLSearchParams(s);
  const on = p.get('game') === '2050' && p.get('blasts') === 'big';
  if (search === undefined) cached = on;
  return on;
}

/** How far a large sprite is lifted, in sprite sizes times 0.45: enough that its lower edge is above the ground it stands on (0 draws as before; `&blastpush=` overrides it for QA). */
export const BLAST_PUSH = typeof location === 'undefined' ? 1 : Number(new URLSearchParams(location.search).get('blastpush') ?? 1);

/** The scorch layer's style under the flag: marks stay for a long game, and there is room for a big fight's worth of them. */
export const BLAST_SCORCH = { holdSeconds: 1800, fadeSeconds: 600, maxMarks: 120 } as const;

type R2 = [number, number];
const R = (a: number, b = a): R2 => [a, b];
const key = (alpha: number, frame: number): { range: R2; frame: number } => ({ range: R(alpha), frame });
const col = (r: number, g: number, b: number, frame: number): { rgb: [number, number, number]; frame: number } => ({ rgb: [r, g, b], frame });
const tex = (name: string): { particleName: string; texture: string } => ({ particleName: `${name}.png`, texture: `textures/${name}.png` });

/** A system with every field set, as the generic pack's own `sys` does (tools/world/make-generic-look.ts); ticks are 1/30 s, sizes world units (a cell is 10). */
function sys(id: string, o: Partial<ParticleSystemV0>): ParticleSystemV0 {
  return {
    id, priority: 'weaponExplosion', oneShot: false, blend: 'alpha', kind: 'particle', particleName: '', texture: null,
    angleZ: R(0, 6.28), angularRateZ: R(0), angularDamping: R(1), velocityDamping: R(1), lifetime: R(20), systemLifetime: 1,
    size: R(10), startSizeRate: R(0), sizeRate: R(0), sizeRateDamping: R(1), colorScale: R(0),
    burstDelay: R(1), burstCount: R(1), initialDelay: R(0), gravity: 0, drift: [0, 0, 0], alphaKeys: [], colorKeys: [],
    velocity: { kind: 'none' }, volume: { kind: 'point' }, hollow: false, groundAligned: false, emitAboveGroundOnly: false, particleUpTowardsEmitter: false,
    slaveSystem: null, slaveOffset: [0, 0, 0], attachedSystem: null,
    wind: { motion: 'unused', angleChange: R(0), pingPongStart: R(0), pingPongEnd: R(0) },
    ...o,
  };
}

const particle = (system: string, offset: [number, number, number] = [0, 0, 0], o: Partial<Extract<FxNuggetV0, { type: 'particles' }>> = {}): FxNuggetV0 => ({
  type: 'particles', system, count: 1, offset, radius: R(0), height: R(0), delay: R(0), rotate: [0, 0, 0],
  orientToObject: false, ricochet: false, attachToObject: false, createAtGroundHeight: false, useCallersRadius: false, ...o,
});
const pulse = (color: [number, number, number], radius: number, inc: number, dec: number): FxNuggetV0 => ({ type: 'lightPulse', color, radius, radiusAsPercentOfObjectSize: 0, increaseTicks: inc, decreaseTicks: dec });
const scorch = (radius: number): FxNuggetV0 => ({ type: 'terrainScorch', scorch: 'random', radius });

/** The size classes: a shell, a small building, a building, a superweapon. */
const SIZES = [['S', 1], ['M', 2], ['B', 3.2], ['H', 4.8], ['L', 7.5]] as const;
type Size = (typeof SIZES)[number][0];

/** The systems of the big blasts, by size class `k` (1 = a shell, 2 = a building, 4 = a superweapon). Every sprite is one of the generic pack's own textures: no texture is added. */
function blastSystems(): ParticleSystemV0[] {
  const out: ParticleSystemV0[] = [];
  for (const [name, k] of SIZES) {
    const id = (s: string): string => `gen.Big${name}.${s}`;
    out.push(
      // the white-out: one huge soft flash that is gone in a few ticks
      sys(id('Flash'), { ...tex('generic-spark'), blend: 'additive', oneShot: true, priority: 'deathExplosion', lifetime: R(8 + k), size: R(11 * k, 14 * k), sizeRate: R(0.7 * k), sizeRateDamping: R(0.88), alphaKeys: [key(0, 0), key(1, 1), key(0, 8 + k)], colorKeys: [col(255, 250, 235, 0), col(255, 190, 90, 8 + k)] }),
      // the fireball: a few huge flame sprites that billow up and cool through orange to red
      sys(id('Fire'), { ...tex('generic-fire'), blend: 'additive', oneShot: true, priority: 'deathExplosion', lifetime: R(26, 44), size: R(13 * k, 21 * k), sizeRate: R(0.4 * k), sizeRateDamping: R(0.95), burstCount: R(6 + 2 * k, 9 + 3 * k),
        volume: { kind: 'sphere', radius: 7 * k }, velocity: { kind: 'spherical', speed: R(0.3 * k, 1.2 * k) }, velocityDamping: R(0.92), gravity: -0.03 * Math.sqrt(k),
        alphaKeys: [key(0, 0), key(0.8, 4), key(0.6, 22), key(0, 44)], colorKeys: [col(255, 225, 140, 0), col(255, 120, 36, 12), col(190, 50, 20, 28), col(70, 26, 16, 44)] }),
      // the dark smoke: sooty, rising, in no hurry (alpha blended, so it reads as dark against the lit ground)
      sys(id('Smoke'), { ...tex('generic-puff'), oneShot: true, priority: 'deathExplosion', initialDelay: R(7), lifetime: R(150, 260), size: R(12 * k, 19 * k), sizeRate: R(0.16 * k), sizeRateDamping: R(0.985), burstCount: R(4 + k, 6 + 2 * k),
        volume: { kind: 'sphere', radius: 5 * k }, velocity: { kind: 'hemispherical', speed: R(0.3 * k, 0.8 * k) }, velocityDamping: R(0.965), gravity: -0.03,
        alphaKeys: [key(0, 0), key(0.55, 14), key(0.5, 150), key(0, 260)], colorKeys: [col(52, 44, 38, 0), col(78, 70, 64, 90), col(130, 124, 118, 260)] }),
      // the column: a stream of dark puffs from the blast point that climbs for seconds
      sys(id('Column'), { ...tex('generic-puff'), oneShot: true, priority: 'deathExplosion', initialDelay: R(6), systemLifetime: 60 + 12 * k, burstDelay: R(3), burstCount: R(1, 2), lifetime: R(130, 220), size: R(7 * k, 12 * k), sizeRate: R(0.22 * k), sizeRateDamping: R(0.98),
        volume: { kind: 'sphere', radius: 2.5 * k }, velocity: { kind: 'spherical', speed: R(0.1, 0.25) }, velocityDamping: R(0.99), gravity: -0.04 - 0.012 * k, drift: [0.012, 0.004, 0],
        alphaKeys: [key(0, 0), key(0.6, 10), key(0.5, 120), key(0, 220)], colorKeys: [col(60, 52, 46, 0), col(86, 80, 74, 70), col(134, 128, 122, 220)] }),
      // glowing ground: a flat patch of fire that lies under the blast and fades slowly
      sys(id('Glow'), { ...tex('generic-fire'), blend: 'additive', oneShot: true, groundAligned: true, lifetime: R(60 + 10 * k, 90 + 20 * k), size: R(7 * k, 10 * k), sizeRate: R(0.04 * k), sizeRateDamping: R(0.97),
        alphaKeys: [key(0, 0), key(0.8, 3), key(0.5, 30), key(0, 90 + 20 * k)], colorKeys: [col(255, 170, 70, 0), col(230, 80, 25, 30), col(110, 30, 12, 90 + 20 * k)] }),
      // the shock: a ring of light that races across the ground
      sys(id('Ring'), { ...tex('generic-ring'), blend: 'additive', oneShot: true, groundAligned: true, lifetime: R(16 + 2 * k), size: R(3 * k), sizeRate: R(1.7 * k), sizeRateDamping: R(0.94), alphaKeys: [key(0.9, 0), key(0, 16 + 2 * k)], colorKeys: [col(255, 235, 200, 0), col(255, 150, 70, 16 + 2 * k)] }),
      // embers and fragments thrown up and out
      sys(id('Debris'), { ...tex('generic-debris'), oneShot: true, priority: 'debrisTrail', lifetime: R(36, 70), size: R(3 * Math.sqrt(k), 6 * Math.sqrt(k)), burstCount: R(6 + 4 * k, 10 + 5 * k), velocity: { kind: 'spherical', speed: R(1.2 * Math.sqrt(k), 3.6 * Math.sqrt(k)) }, gravity: -0.12, angularRateZ: R(-0.3, 0.3), alphaKeys: [key(1, 0), key(1, 30), key(0, 70)] }),
      sys(id('Embers'), { ...tex('generic-spark'), blend: 'additive', oneShot: true, priority: 'debrisTrail', lifetime: R(30, 60), size: R(3, 5), burstCount: R(8 + 4 * k, 14 + 6 * k), velocity: { kind: 'spherical', speed: R(0.8 * Math.sqrt(k), 2.8 * Math.sqrt(k)) }, gravity: -0.06,
        alphaKeys: [key(1, 0), key(0, 60)], colorKeys: [col(255, 220, 140, 0), col(255, 110, 40, 30)] }),
    );
  }
  // a wreck that burns on: flame and smoke that last for seconds after the building is gone
  out.push(
    sys('gen.BigBurn.Fire', { ...tex('generic-fire'), blend: 'additive', oneShot: true, priority: 'critical', systemLifetime: 360, burstDelay: R(5), burstCount: R(1, 2), lifetime: R(22, 36), size: R(11, 17), sizeRate: R(0.12), volume: { kind: 'sphere', radius: 10 },
      velocity: { kind: 'spherical', speed: R(0.05, 0.2) }, gravity: -0.03, alphaKeys: [key(0, 0), key(0.9, 5), key(0, 36)], colorKeys: [col(255, 200, 100, 0), col(240, 100, 30, 14), col(90, 30, 14, 36)] }),
    sys('gen.BigBurn.Smoke', { ...tex('generic-puff'), oneShot: true, priority: 'critical', systemLifetime: 420, burstDelay: R(7), burstCount: R(1), lifetime: R(100, 150), size: R(10, 16), sizeRate: R(0.2), sizeRateDamping: R(0.985), volume: { kind: 'sphere', radius: 8 },
      velocity: { kind: 'spherical', speed: R(0.05, 0.15) }, gravity: -0.05, drift: [0.01, 0.003, 0], alphaKeys: [key(0, 0), key(0.65, 12), key(0.5, 90), key(0, 150)], colorKeys: [col(44, 40, 38, 0), col(84, 80, 76, 80), col(130, 126, 122, 150)] }),
  );
  return out;
}

interface BlastOpts { burn?: boolean; shake?: 'subtle' | 'normal' | 'strong' | 'severe'; light: [number, number, number]; lightRadius: number; scorchRadius: number }

/** The blast itself: the white-out, the fireball, the ring, fragments and embers, a pulse of light and the shake. */
function blastFlash(name: Size, k: number, o: BlastOpts): FxNuggetV0[] {
  const s = (x: string): string => `gen.Big${name}.${x}`;
  return [
    particle(s('Flash'), [0, 0, 14 * k]),
    particle(s('Fire'), [0, 0, 8 * k]),
    particle(s('Ring'), [0, 0, 2]),
    particle(s('Debris'), [0, 0, 6 * k]),
    particle(s('Embers'), [0, 0, 6 * k]),
    pulse(o.light, o.lightRadius, 1, 22),
    ...(o.shake === undefined ? [] : [{ type: 'viewShake', shake: o.shake } as FxNuggetV0]),
  ];
}

/** What it leaves: the dark smoke and its column, the glowing ground, a wreck that burns on, and a scorch that stays (two marks, the smaller over the larger, so the middle is darker). */
function blastAfter(name: Size, k: number, o: BlastOpts): FxNuggetV0[] {
  const s = (x: string): string => `gen.Big${name}.${x}`;
  return [
    particle(s('Smoke'), [0, 0, 12 * k]),
    particle(s('Column'), [0, 0, 8 * k]),
    particle(s('Glow'), [0, 0, 1]),
    ...(o.burn === true ? [particle('gen.BigBurn.Fire', [0, 0, 2]), particle('gen.BigBurn.Smoke', [0, 0, 6])] : []),
    scorch(o.scorchRadius), scorch(o.scorchRadius * 0.7), scorch(o.scorchRadius * 0.45),
  ];
}

/** The FX lists this look replaces, by id. A 2050 structure's initial, middle and final phases all play when it dies, so the blast is the first and its aftermath the last. */
function replacedLists(): FxListV0[] {
  const bld: BlastOpts = { burn: true, shake: 'normal', light: [255, 160, 70], lightRadius: 160, scorchRadius: 30 };
  const shell: BlastOpts = { shake: 'subtle', light: [255, 180, 100], lightRadius: 100, scorchRadius: 20 };
  const strike: BlastOpts = { burn: true, shake: 'severe', light: [255, 190, 110], lightRadius: 400, scorchRadius: 70 };
  return [
    { id: 'gen.fx.CollapseInitial', nuggets: blastFlash('H', 4.8, bld) },
    { id: 'gen.fx.CollapseMiddle', nuggets: [particle('gen.BigM.Fire', [0, 0, 12], { radius: R(0, 14) }), particle('gen.BigM.Debris', [0, 0, 8]), pulse([255, 170, 90], 60, 2, 14)] },
    { id: 'gen.fx.CollapseFinal', nuggets: [...blastAfter('H', 4.8, bld), { type: 'sound', event: 'gen.sound.Die.Structure' }] },
    // an artillery shell
    { id: 'gen.fx.Hit.Artillery', nuggets: [...blastFlash('B', 3.2, shell), ...blastAfter('B', 3.2, shell)] },
    // the superweapon's strike: the largest blast the set has, the white-out and the ring once more a few ticks later
    { id: 'gen.fx.BigStrike', nuggets: [...blastFlash('L', 7.5, strike), particle('gen.BigL.Ring', [0, 0, 3], { delay: R(6) }), particle('gen.BigL.Fire', [0, 0, 24], { delay: R(5) }), ...blastAfter('L', 7.5, strike)] },
  ];
}

/** `docs` with the big blasts in: new particle systems, the lists above replaced (and `gen.fx.BigStrike` added), and the strike's object row. Never changes its argument. */
export function applyBlastLook(docs: FxDocs): FxDocs {
  if (docs.particles === null || docs.fxLists === null) return docs;
  const known = new Set(docs.particles.systems.map((p) => p.id));
  const fresh = blastSystems().filter((p) => !known.has(p.id));
  const replaced = replacedLists();
  const byId = new Map(replaced.map((l) => [l.id, l]));
  const lists = docs.fxLists.lists.map((l) => byId.get(l.id) ?? l);
  const have = new Set(lists.map((l) => l.id));
  for (const l of replaced) if (!have.has(l.id)) lists.push(l);
  return { ...docs, particles: { ...docs.particles, systems: [...docs.particles.systems, ...fresh] }, fxLists: { ...docs.fxLists, lists } };
}
