// death.* and slowDeath.* (DestroyDie, InstantDeathBehavior, SlowDeathBehavior and its helicopter and jet variants).
// Every die module carries a `DieMuxData` filter; defaults are the module-data constructors'.
import type {
  DeathDestroyConfig, DeathInstantConfig, DeathPhaseConfig, SlowDeathBasicConfig, SlowDeathCommon, SlowDeathHelicopterConfig,
  SlowDeathJetConfig,
} from '@threat-command/packs/sim';
import { SLOW_DEATH_PHASES } from '../names';
import { engineName, report } from '../reader';
import { isNone, scanReal } from '../tokens';
import type { Scope } from './scope';

export function mapDestroy(s: Scope): DeathDestroyConfig {
  return s.dieFilter();
}

/** `FX a b`, `OCL a`, `Weapon a`: every line adds to a list; a dead OCL or weapon name is dropped with a warning. */
export function mapInstant(s: Scope): DeathInstantConfig {
  const filter = s.dieFilter();
  return {
    ...filter,
    fx: s.fxNames(s.tokens('FX')),
    ocl: s.tokens('OCL').map((t) => s.ocl(t, 'OCL')).filter((x): x is string => x !== null),
    weapons: s.tokens('Weapon').map((t) => s.weaponRef(t, 'Weapon')).filter((x): x is string => x !== null),
  };
}

const emptyPhase = (): DeathPhaseConfig => ({ fx: [], ocl: [], weapons: [] });

/** `FX INITIAL a`, `OCL MIDPOINT b`, `Weapon FINAL c` (SlowDeathBehavior.cpp parseFX/parseOCL/parseWeapon). */
function phases(s: Scope): SlowDeathCommon['phases'] {
  const out = { initial: emptyPhase(), midpoint: emptyPhase(), final: emptyPhase() };
  const each = (key: 'FX' | 'OCL' | 'Weapon', add: (p: DeathPhaseConfig, token: string) => void): void => {
    for (const f of s.cur.takeAll(key)) {
      const phase = engineName(SLOW_DEATH_PHASES, f.values[0], s.ctx, s.w, key);
      if (phase === undefined || !(phase in out)) {
        report(s.ctx, s.w, 'error', 'bad-value', `${key} = ${f.values.join(' ')}: "${f.values[0] ?? ''}" is not a slow death phase`);
        continue;
      }
      for (const t of f.values.slice(1)) if (!isNone(t)) add(out[phase as keyof typeof out], t);
    }
  };
  each('FX', (p, t) => p.fx.push(`zh.${t}`));
  each('OCL', (p, t) => { const o = s.ocl(t, 'OCL'); if (o !== null) p.ocl.push(o); });
  each('Weapon', (p, t) => { const x = s.weaponRef(t, 'Weapon'); if (x !== null) p.weapons.push(x); });
  return out;
}

function slowCommon(s: Scope): SlowDeathCommon {
  const r = s.r;
  return {
    ...s.dieFilter(),
    sinkRatePerSec: r.real('SinkRate', 0),
    probabilityModifier: r.int('ProbabilityModifier', 10),
    modifierBonusPerOverkillPercent: r.real('ModifierBonusPerOverkillPercent', 0),
    sinkDelayMs: r.uint('SinkDelay', 0),
    sinkDelayVarianceMs: r.uint('SinkDelayVariance', 0),
    destructionDelayMs: r.uint('DestructionDelay', 0),
    destructionDelayVarianceMs: r.uint('DestructionDelayVariance', 0),
    destructionAltitude: r.real('DestructionAltitude', -10),
    flingForce: r.real('FlingForce', 0),
    flingForceVariance: r.real('FlingForceVariance', 0),
    flingPitchDeg: r.real('FlingPitch', 0),
    flingPitchVarianceDeg: r.real('FlingPitchVariance', 0),
    phases: phases(s),
  };
}

export function mapSlowBasic(s: Scope): SlowDeathBasicConfig {
  return slowCommon(s);
}

export function mapSlowHelicopter(s: Scope): SlowDeathHelicopterConfig {
  const r = s.r;
  const common = slowCommon(s);
  const loc = s.cur.take('AttachParticleLoc');
  const c3 = loc ? coord3(loc.values) : { x: 0, y: 0, z: 0 };
  const name = (key: string): string | null => { const t = s.cur.take(key)?.values[0]; return t === undefined || isNone(t) ? null : `zh.${t}`; };
  return {
    ...common,
    spiralOrbitTurnRateDegPerSec: r.real('SpiralOrbitTurnRate', 0),
    spiralOrbitForwardSpeedPerSec: r.real('SpiralOrbitForwardSpeed', 0),
    spiralOrbitForwardSpeedDamping: r.real('SpiralOrbitForwardSpeedDamping', 1),
    minSelfSpinDegPerSec: r.real('MinSelfSpin', 0),
    maxSelfSpinDegPerSec: r.real('MaxSelfSpin', 0),
    selfSpinUpdateDelayMs: r.real('SelfSpinUpdateDelay', 0),
    selfSpinUpdateAmountDeg: r.real('SelfSpinUpdateAmount', 0),
    fallHowFastPercent: r.real('FallHowFast', 0),
    minBladeFlyOffDelayMs: r.real('MinBladeFlyOffDelay', 0),
    maxBladeFlyOffDelayMs: r.real('MaxBladeFlyOffDelay', 0),
    attachParticle: name('AttachParticle'),
    attachParticleBone: r.word('AttachParticleBone') ?? '',
    attachParticleLoc: c3,
    bladeObjectName: r.word('BladeObjectName') ?? '',
    bladeBoneName: r.word('BladeBoneName') ?? '',
    oclEjectPilot: s.oclKey('OCLEjectPilot'),
    fxBlade: s.fx('FXBlade'),
    oclBlade: s.oclKey('OCLBlade'),
    fxHitGround: s.fx('FXHitGround'),
    oclHitGround: s.oclKey('OCLHitGround'),
    fxFinalBlowUp: s.fx('FXFinalBlowUp'),
    oclFinalBlowUp: s.oclKey('OCLFinalBlowUp'),
    delayFromGroundToFinalDeathMs: r.real('DelayFromGroundToFinalDeath', 0),
    finalRubbleObject: r.word('FinalRubbleObject') ?? '',
    maxBrakingPerSec2: r.real('MaxBraking', 99999),
  };
}

export function mapSlowJet(s: Scope): SlowDeathJetConfig {
  const r = s.r;
  const common = slowCommon(s);
  return {
    ...common,
    fxOnGroundDeath: s.fx('FXOnGroundDeath'),
    oclOnGroundDeath: s.oclKey('OCLOnGroundDeath'),
    fxInitialDeath: s.fx('FXInitialDeath'),
    oclInitialDeath: s.oclKey('OCLInitialDeath'),
    delaySecondaryFromInitialDeathMs: r.uint('DelaySecondaryFromInitialDeath', 0),
    fxSecondary: s.fx('FXSecondary'),
    oclSecondary: s.oclKey('OCLSecondary'),
    fxHitGround: s.fx('FXHitGround'),
    oclHitGround: s.oclKey('OCLHitGround'),
    delayFinalBlowUpFromHitGroundMs: r.uint('DelayFinalBlowUpFromHitGround', 0),
    fxFinalBlowUp: s.fx('FXFinalBlowUp'),
    oclFinalBlowUp: s.oclKey('OCLFinalBlowUp'),
    rollRate: r.real('RollRate', 0),
    rollRateDeltaPercent: r.real('RollRateDelta', 100),
    pitchRate: r.real('PitchRate', 0),
    fallHowFastPercent: r.real('FallHowFast', 0),
  };
}

/** `AttachParticleLoc = X:1 Y:2 Z:3` (parseCoord3D). */
function coord3(values: readonly string[]): { x: number; y: number; z: number } {
  const m = /^X:\s*(\S+)\s+Y:\s*(\S+)\s+Z:\s*(\S+)$/i.exec(values.join(' '));
  const n = (t: string | undefined): number => scanReal(t) ?? 0;
  return m ? { x: n(m[1]), y: n(m[2]), z: n(m[3]) } : { x: 0, y: 0, z: 0 };
}
