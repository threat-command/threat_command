// A 2050 power that needs a rank card (Hardline, Ghost Army) is refused through its shortcut button until the card is taken, though the module has been counting down since the
// host was built. The shortcut commands carry `needSpecialPowerScience` (tools/content), and `powerStatus` reads the power's required science only from a command that does. The rules
// are the committed 2050 pack, the sim is the real one; the order is the command the AI or a replay would send.
import { describe, expect, it } from 'vitest';
import type { CommandRejectReason, PlayerIndex, SimEvent, Vec2 } from '../../src';
import { shortcutStatus } from '../../src/commands/availability';
import { u2050World } from '../fixtures/u2050';

interface Case { name: string; rank: number; player: PlayerIndex; host: string; command: string; power: string; science: string; /** The promotion card the player buys when the power's science comes from one (Argent's card ladders): the card grants `science`. */ card?: string; created: string; aim: { pos: Vec2; to?: Vec2 } }

const CASES: Case[] = [
  { name: 'Hardline (Argent, rank 3)', rank: 3, player: 1, host: 'u2050.CommandHub', command: 'u2050.Cmd_ShortcutHardline', power: 'u2050.Power_Hardline', science: 'u2050.Science_Hardline', card: 'u2050.Science_Card_Standard_R3_Hardline', created: 'u2050.HardlineWall', aim: { pos: { x: 150, y: 0 }, to: { x: 150, y: 300 } } },
  { name: 'Ghost Army (Fray, rank 2)', rank: 2, player: 3, host: 'u2050.Hideout', command: 'u2050.Cmd_ShortcutGhostArmy', power: 'u2050.Power_GhostArmy', science: 'u2050.Science_GhostArmy', card: 'u2050.Science_Card_Standard_R2_GhostArmy', created: 'u2050.Ghost', aim: { pos: { x: 200, y: 200 } } },
];

describe.each(CASES)('the shortcut for $name', (c) => {
  it('carries needSpecialPowerScience, on the shortcut bar and on the host', () => {
    const { commands } = u2050World(1).world.content;
    expect(commands.get(c.command)?.options).toContain('needSpecialPowerScience');
    expect(commands.get(c.command.replace('Cmd_Shortcut', 'Cmd_Power'))?.options).toContain('needSpecialPowerScience');
  });

  it('is hidden and refused at rank 1 with the power charged, and still without the card at the rank; active and accepted once the card is taken', () => {
    const w = u2050World(1);
    w.make(c.host, c.player, 60, 150);
    const cmd = w.world.content.commands.get(c.command)!;
    const charged = (): boolean => w.world.powers.viewOf(c.player).some((v) => v.power === c.power && v.percent >= 100);
    expect(w.until(charged, 6000), 'the module counts down without the card').toBe(true);

    const press = (): SimEvent[] => {
      w.world.enqueue({ type: 'specialPowerShortcut', player: c.player, power: c.power, ...c.aim }, 'ai');
      return w.run(2);
    };
    const rejections = (evs: SimEvent[]): CommandRejectReason[] => evs.flatMap((e) => (e.type === 'commandRejected' ? [e.reason] : []));
    const made = (): boolean => w.events.some((e) => e.type === 'objectCreated' && e.template === c.created);

    // rank 1, no card
    expect(w.world.players[c.player]?.rankLevel).toBe(1);
    expect(shortcutStatus(w.world, c.player, cmd)).toMatchObject({ state: 'hidden', reason: 'noScience' });
    expect(rejections(press())).toEqual(['noScience']);
    w.run(10);
    expect(made(), 'the refused press made nothing').toBe(false);
    expect(charged(), 'the refused press did not spend the charge').toBe(true);

    // the rank is reached, the card is not taken
    w.world.enqueue({ type: 'debug.addSkillPoints', player: c.player, to: c.player, amount: 4000 }, 'player');
    w.run(2);
    expect(w.world.players[c.player]?.rankLevel).toBeGreaterThanOrEqual(c.rank);
    expect(shortcutStatus(w.world, c.player, cmd)).toMatchObject({ state: 'hidden', reason: 'noScience' });
    expect(rejections(press())).toEqual(['noScience']);

    // the card is taken
    w.world.enqueue({ type: 'purchaseScience', player: c.player, science: c.card ?? c.science }, 'player');
    w.run(2);
    expect(w.world.players[c.player]?.sciences.has(c.science)).toBe(true);
    expect(shortcutStatus(w.world, c.player, cmd).state).toBe('active');
    expect(rejections(press())).toEqual([]);
    w.run(10);
    expect(made(), 'the power ran').toBe(true);
    expect(charged(), 'the power is spent and recharging').toBe(false);
  });
});

describe('every 2050 power command', () => {
  it('whose power needs a science carries needSpecialPowerScience (the shortcut and the host button alike)', () => {
    const { commands, specialPowers } = u2050World(1).world.content;
    const needing = [...commands.values()].filter((c) => c.specialPower !== null && specialPowers.get(c.specialPower)?.requiredScience != null);
    expect(needing.length, '50 powers need a card (merge of the Kiln and Fray tracks; generals: Strike Corridor, Total Network and Stand Fast joined the 13; Kiln K11: Firebreak; Kiln K13: Unbroken and Total Mobilisation), each with a host and a shortcut button; generals-null: Rapid Print Surge, Final Notice, Foreclosure and the other Null cards joined').toBe(50); // merge: the Fray card ladders and capstones add their power buttons
    expect(needing.filter((c) => !c.options.includes('needSpecialPowerScience')).map((c) => c.id)).toEqual([]);
  });
});
