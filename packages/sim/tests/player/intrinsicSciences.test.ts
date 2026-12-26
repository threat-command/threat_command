// Intrinsic sciences (Milestone 6b integration): EA `Player::resetSciences` copies the PlayerTemplate's `IntrinsicSciences` into the new player
// (Player.cpp), so `SCIENCE_AMERICA` and its siblings, the prerequisite of nearly every purchasable science, are owned from tick 0 with no help
// from the game setup. Values by hand from `fixture:m6b`: fx.FactionUsa lists fx.SCIENCE_Faction, fx.FactionChina lists nothing.
import { describe, expect, it } from 'vitest';
import type { RulesetInput } from '../../src';
import { m6bWorld } from '../fixtures/m6bWorld';

const gated = (r: RulesetInput): RulesetInput => ({
  ...r,
  sciences: [...(r.sciences ?? []), { id: 'fx.SciNeedsFaction', prerequisites: ['fx.SCIENCE_Faction', 'fx.SCIENCE_Rank1'], purchaseCost: 1, grantable: true }],
});

describe('intrinsic sciences', () => {
  it('a player starts with its faction\'s intrinsic sciences and a faction without any starts with none from it', () => {
    const w = m6bWorld();
    expect([...(w.world.players[1]?.sciences ?? [])]).toContain('fx.SCIENCE_Faction');
    expect(w.world.players[2]?.sciences.has('fx.SCIENCE_Faction')).toBe(false);
    expect(w.world.players[0]?.sciences.has('fx.SCIENCE_Faction')).toBe(false);
  });

  it('the setup\'s own sciences are added on top without a duplicate', () => {
    const w = m6bWorld({ sciences: ['fx.SciStrike', 'fx.SCIENCE_Faction'] });
    const owned = [...(w.world.players[1]?.sciences ?? [])];
    expect(owned.filter((s) => s === 'fx.SCIENCE_Faction')).toHaveLength(1);
    expect(owned).toContain('fx.SciStrike');
  });

  it('a science that needs the intrinsic one can be bought from a plain setup', () => {
    const w = m6bWorld({ ruleset: gated });
    w.world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SciNeedsFaction' });
    const events = w.step(1);
    expect(events.filter((e) => e.type === 'sciencePurchased' && e.player === 1)).toHaveLength(1);
    expect(w.world.players[1]?.sciences.has('fx.SciNeedsFaction')).toBe(true);
  });

  it('the same purchase by the faction with no intrinsic science is refused for its prerequisites', () => {
    const w = m6bWorld({
      ruleset: gated,
      players: [
        { index: 1, faction: 'fx.FactionUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
        { index: 2, faction: 'fx.FactionChina', color: 2, money: 5000 },
      ],
    });
    (w.world.players[2] as { sciencePurchasePoints: number }).sciencePurchasePoints = 3;
    w.world.enqueue({ type: 'purchaseScience', player: 2, science: 'fx.SciNeedsFaction' });
    const events = w.step(1);
    expect(events.some((e) => e.type === 'sciencePurchased' && e.player === 2)).toBe(false);
    expect(w.world.players[2]?.sciences.has('fx.SciNeedsFaction')).toBe(false);
  });
});
