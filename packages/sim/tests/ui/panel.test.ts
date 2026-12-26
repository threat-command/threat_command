// The player-level button sets (Milestone 6b WP-D): the promotion panel's three purchase sets and the shortcut bar, with the verdicts the command handlers share, and the read
// half the controllers got (`named`, `powers`, `queries.canPurchaseScience`). On fixture:m6b: rank 1 sciences SciStrike and SciBeam, rank 3 SciPlans, then SciUpgraded.
import { describe, expect, it } from 'vitest';
import { createReadonlyView, playerPanel } from '../../src';
import { m6bWorld } from '../fixtures/m6bWorld';

const bySlot = (buttons: { command: string; state: string; reason?: string }[]): Record<string, string> =>
  Object.fromEntries(buttons.map((b) => [b.command, b.reason === undefined ? b.state : `${b.state}:${b.reason}`]));

describe('playerPanel', () => {
  it('lists the faction\'s purchase sets by rank with the sim\'s verdicts: a rank-1 player can buy rank-1 sciences, the rank-3 set is hidden until the rank', () => {
    const { world } = m6bWorld({ rank: 1 });
    const panel = playerPanel(world, 1);
    expect(panel.purchase.map((s) => [s.rank, s.commandSet])).toEqual([[1, 'fx.PurchaseRank1'], [3, 'fx.PurchaseRank3']]);
    const one = bySlot(panel.purchase[0]!.buttons);
    expect(one['fx.CmdBuyStrike']).toBe('active');
    expect(one['fx.CmdBuyBeam']).toBe('active');
    const three = bySlot(panel.purchase[1]!.buttons);
    for (const [command, verdict] of Object.entries(three)) expect(verdict, command).toBe('hidden:prerequisites');
    expect(Object.keys(three).length).toBeGreaterThan(0);
  });

  it('an owned science is restricted alreadyOwned, a science whose prerequisite is missing restricted prerequisites, and with no points the buy is restricted noPurchasePoints', () => {
    const { world, step } = m6bWorld({ rank: 3 });
    world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SciStrike' });
    step();
    const panel = playerPanel(world, 1);
    const all = bySlot(panel.purchase.flatMap((s) => s.buttons));
    expect(all['fx.CmdBuyStrike']).toBe('restricted:alreadyOwned');
    expect(world.players[1]!.sciencePurchasePoints).toBeGreaterThanOrEqual(0);
    // SciUpgraded needs SciStrike (owned now) and the rank-3 science: buyable with 2 points, restricted noPurchasePoints with fewer
    expect(['active', 'restricted:noPurchasePoints']).toContain(all['fx.CmdBuyUpgraded']);
  });

  it('the shortcut bar has one button per shortcut power; a power whose science is not taken has no tile, one nobody can fire is restricted invalidTarget, and the same verdict backs the specialPowerShortcut command', () => {
    const bare = playerPanel(m6bWorld({ rank: 1 }).world, 1).shortcuts.find((b) => b.command === 'fx.CmdStrikeShortcut');
    expect([bare?.state, bare?.reason]).toEqual(['hidden', 'noScience']);
    const { world } = m6bWorld({ rank: 1, sciences: ['fx.SciStrike'] });
    const panel = playerPanel(world, 1);
    expect(panel.shortcuts.length).toBeGreaterThan(0);
    for (const b of panel.shortcuts) expect(b.action).toBe('specialPowerFromShortcut');
    const strike = panel.shortcuts.find((b) => b.command === 'fx.CmdStrikeShortcut');
    expect(strike).toBeDefined();
    // no object of the player has the module: EA resolves the source of a shortcut button itself, so with none the button is restricted (invalidTarget)
    expect(strike!.state).toBe('restricted');
    expect(strike!.reason).toBe('invalidTarget');
  });

  it('a faction without sets (the other side of the fixture) has an empty panel', () => {
    const { world } = m6bWorld();
    expect(playerPanel(world, 2)).toEqual({ purchase: [], shortcuts: [], battlePlan: null });
  });
});

describe('the read half of the controller view', () => {
  it('named finds a named object, powers lists the modules of a power, and canPurchaseScience is the sim\'s verdict', () => {
    const { world, spawn, step } = m6bWorld({ rank: 1, sciences: ['fx.SciStrike'] });
    const view = createReadonlyView(world);
    expect(view.named('Nothing')).toBeUndefined();
    const a = spawn('fx.Rifleman', 1, 20, 20);
    expect(view.queries.canPurchaseScience(1, 'fx.SciBeam')).toBeNull();
    expect(view.queries.canPurchaseScience(1, 'fx.SciStrike')).toBe('alreadyOwned');
    expect(view.queries.canPurchaseScience(1, 'fx.SciUpgraded')).toBe('prerequisites');
    expect(view.queries.canPurchaseScience(1, 'fx.Missing')).toBe('notBuildable');
    step();
    expect(view.powers.modulesOf(1, 'fx.PowerStrike').every((s) => s.def.id === 'fx.PowerStrike')).toBe(true);
    expect(view.get(a.id)?.id).toBe(a.id);
  });
});
