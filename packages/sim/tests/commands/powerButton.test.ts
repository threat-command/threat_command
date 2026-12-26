// `powerButton` with two buttons for one power (Colonel Burton's "plant a remote charge" needs a target, "detonate" needs none; both fire SpecialAbilityColonelBurtonRemoteCharges).
// The earlier first-match rule sent the no-target order through the plant button and refused it `invalidTarget`, so the stock Burton could never detonate (zh scenario m6b-c-tnt-remote-charges).
import { describe, expect, it } from 'vitest';
import type { RulesetInput } from '../../src';
import { powerButton } from '../../src/commands/availability';
import { m6bWorld } from '../fixtures/m6bWorld';

const twoButtons = (r: RulesetInput): RulesetInput => ({
  ...r,
  commands: [
    ...(r.commands ?? []),
    { id: 'fx.CmdStrikeDetonate', action: 'specialPower', object: null, upgrade: null, specialPower: 'fx.PowerStrike', sciences: [], weaponSlot: null, options: ['needSpecialPowerScience'] },
  ] as never,
  commandSets: (r.commandSets ?? []).map((s) => (s.id === 'fx.StrikeCenterSet' ? { ...s, slots: [...s.slots, { slot: 6, command: 'fx.CmdStrikeDetonate' }] } : s)),
});

describe('powerButton with two buttons for one power', () => {
  it('a command with a target goes through the button that wants one, a command without through the one that wants none', () => {
    const w = m6bWorld({ ruleset: twoButtons });
    const center = w.spawn('fx.StrikeCenter', 1, 100, 100);
    expect(powerButton(w.world, center, 'fx.PowerStrike', true)?.id).toBe('fx.CmdStrike');
    expect(powerButton(w.world, center, 'fx.PowerStrike', false)?.id).toBe('fx.CmdStrikeDetonate');
    expect(powerButton(w.world, center, 'fx.PowerStrike')?.id).toBe('fx.CmdStrike'); // no hint: the first, as before
  });

  it('with only one button the hint changes nothing', () => {
    const w = m6bWorld();
    const center = w.spawn('fx.StrikeCenter', 1, 100, 100);
    expect(powerButton(w.world, center, 'fx.PowerStrike', false)?.id).toBe('fx.CmdStrike');
    expect(powerButton(w.world, center, 'fx.PowerStrike', true)?.id).toBe('fx.CmdStrike');
  });
});
