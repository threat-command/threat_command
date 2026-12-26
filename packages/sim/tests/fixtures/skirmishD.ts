// WP-D's additions to `fixture:skirmish` (Milestone 6 plan 12 phase 0 step 4): templates with literal shroud ranges and victory kinds for the vision and
// victory tests and the `m6-d-*` scenarios. Literal values chosen by hand, never read from Zero Hour data. Ids start `fx.`.
//   fx.Scout    fast unit, ShroudClearingRange 200 (5 cells), no weapon: the looker the vision tests move around
//   fx.Blind    a unit with no shroud range at all (it never looks)
//   fx.Hq       a structure that counts for victory (`mpCountForVictory`), ShroudClearingRange 160
//   fx.Pillbox  a structure that does not count for victory, ShroudClearingRange 100
//   fx.Beacon   a structure with ShroudRevealToAllRange 90 and no ShroudClearingRange of its own
//   fx.Phantom  a unit with an innately stealthed `stealth` component (delay 1,000 ms = 30 ticks; moving or attacking breaks it)
//   fx.Sleeper  a unit with a `stealth` component that is not innate (inert in the gate)

import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const body = (type: 'body.active' | 'body.structure', hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const physics = { key: 'physics', type: 'physics', config: {} };
const aiBasic = { key: 'ai', type: 'ai.basic', config: { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] } };
const mux = { triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false };
const stealth = (innate: boolean) => ({
  key: 'stealth', type: 'stealth',
  config: { ...mux, stealthDelayMs: 1000, stealthForbiddenConditions: ['moving', 'attacking'], moveThresholdSpeed: 0, innateStealth: innate, orderIdleEnemiesToAttackMeUponReveal: false, friendlyOpacityMin: 0.5, friendlyOpacityMax: 1, pulsePhaseRate: 0, disguiseFx: null },
});

const unit = (id: string, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'sphere', majorRadius: 6, minorRadius: 6, height: 6 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: ['fx.ScoutLoco'] }],
  ...extra,
  kinds: ['selectable', ...(extra.kinds ?? ['vehicle'])],
  components: [body('body.active', 100), aiBasic, ...(extra.components ?? []), physics, die],
});

const structure = (id: string, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 20, minorRadius: 20, height: 20 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  buildCompletion: 'placedByPlayer',
  ...extra,
  kinds: ['selectable', 'structure', ...(extra.kinds ?? [])],
  components: [body('body.structure', 500), die],
});

/** Adds the templates this work package's tests need. Applied by skirmishEngine.ts after `fixture:skirmish`; it only adds. */
export function extendWithD(ruleset: RulesetInput): RulesetInput {
  const objects: Obj[] = [
    unit('fx.Scout', { vision: { range: 100, shroudClearRange: 200, revealToAllRange: 0 } }),
    unit('fx.Blind', { vision: { range: 0, shroudClearRange: 0, revealToAllRange: 0 } }),
    structure('fx.Hq', { kinds: ['mpCountForVictory'], vision: { range: 160, shroudClearRange: 160, revealToAllRange: 0 }, geometry: { shape: 'box', majorRadius: 30, minorRadius: 30, height: 20 } }),
    structure('fx.Pillbox', { vision: { range: 100, shroudClearRange: 100, revealToAllRange: 0 } }),
    structure('fx.Beacon', { vision: { range: 0, shroudClearRange: 0, revealToAllRange: 90 } }),
    unit('fx.Phantom', { vision: { range: 100, shroudClearRange: 100, revealToAllRange: 0 }, components: [stealth(true)] }),
    unit('fx.Sleeper', { vision: { range: 100, shroudClearRange: 100, revealToAllRange: 0 }, components: [stealth(false)] }),
  ];
  return {
    ...ruleset,
    objects: [...(ruleset.objects ?? []), ...objects],
    locomotors: [
      ...(ruleset.locomotors ?? []),
      { id: 'fx.ScoutLoco', surfaces: ['ground'], speed: 300, acceleration: 6000, braking: 9000, turnRateDegPerSec: 720, appearance: 'twoLegs', zAxis: 'noZMotiveForce' },
    ],
  };
}
