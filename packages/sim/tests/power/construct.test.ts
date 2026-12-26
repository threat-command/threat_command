// `specialPowerConstruct` (GLA milestone phase 0, decision G-D2; EA GUI_COMMAND_SPECIAL_POWER_CONSTRUCT; docs/components/special-power-construct.md): the button's object is placed like a
// structure, the site is checked with the build assistant, then the power module initiates with `{ pos, yaw }`. The module is the fixture's stand-in (`fxg.sneak`), WP-A's `power.spawn`
// is the real one. Literal values: the power reloads in 3,000 ms = 90 ticks.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../src';
import { constructSiteLegal, powerConstructButton, powerConstructShortcutButton } from '../../src';
import { glaWorld } from '../fixtures/glaWorld';

function setup() {
  const g = glaWorld();
  const cc = g.spawn('fxg.GlaCC', 1, 100, 100);
  g.world.enqueue({ type: 'debug.reveal', player: 1, to: 1 });
  g.step(91); // the module has recharged: ready from tick 90
  return { g, cc };
}
const construct = (g: ReturnType<typeof glaWorld>, cc: { id: number }, pos: { x: number; y: number }, yaw = 0, player = 1) => {
  g.world.enqueue({ type: 'specialPowerConstruct', player, objects: [cc.id], power: 'fxg.PowerSneak', pos, yaw });
  return g.step(1);
};
const rejects = (events: SimEvent[]) => events.filter((e) => e.type === 'commandRejected').map((e) => (e as { reason: string }).reason);
const starts = (g: ReturnType<typeof glaWorld>) => g.world.objects().filter((o) => o.template.id === 'fxg.TunnelStart');

describe('specialPowerConstruct', () => {
  it('places the button\'s object at the position with the heading, fires the power once, and starts the recharge', () => {
    const { g, cc } = setup();
    const events = construct(g, cc, { x: 400, y: 400 }, 1.5);
    expect(rejects(events)).toEqual([]);
    const made = starts(g);
    expect(made).toHaveLength(1);
    expect(made[0]!.owner).toBe(1);
    expect([made[0]!.pos.x, made[0]!.pos.y]).toEqual([400, 400]);
    expect(made[0]!.yaw).toBe(1.5);
    expect(events.filter((e) => e.type === 'specialPowerFired')).toEqual([expect.objectContaining({ player: 1, power: 'fxg.PowerSneak', source: cc.id })]);
    // recharging: refused at once, ready again 90 ticks after the shot
    expect(rejects(construct(g, cc, { x: 500, y: 400 }))).toEqual(['notReady']);
    g.step(88);
    expect(rejects(construct(g, cc, { x: 600, y: 400 }))).toEqual([]);
    expect(starts(g)).toHaveLength(2);
  });

  it('refuses a site on the command centre or off the map (illegalLocation) and fires nothing', () => {
    const { g, cc } = setup();
    expect(rejects(construct(g, cc, { x: 105, y: 105 }))).toEqual(['illegalLocation']);
    expect(rejects(construct(g, cc, { x: -50, y: 400 }))).toEqual(['illegalLocation']);
    expect(rejects(construct(g, cc, { x: 100000, y: 400 }))).toEqual(['illegalLocation']);
    expect(starts(g)).toHaveLength(0);
    // the power was not spent: a legal site works right after
    expect(rejects(construct(g, cc, { x: 400, y: 400 }))).toEqual([]);
  });

  it('refuses ground the player has not seen (the shroud check of the human player)', () => {
    const g = glaWorld();
    const cc = g.spawn('fxg.GlaCC', 1, 100, 100);
    g.step(91);
    expect(rejects(construct(g, cc, { x: 1000, y: 1000 }))).toEqual(['illegalLocation']);
  });

  it('is refused for a source without the button (notInCommandSet) and for one that cannot do the power (invalidTarget)', () => {
    const { g, cc } = setup();
    const rebel = g.spawn('fxg.Rebel', 1, 200, 200);
    g.world.enqueue({ type: 'specialPowerConstruct', player: 1, objects: [rebel.id], power: 'fxg.PowerSneak', pos: { x: 400, y: 400 }, yaw: 0 });
    expect(rejects(g.step(1))).toEqual(['notInCommandSet']);
    g.world.enqueue({ type: 'specialPowerConstruct', player: 1, objects: [cc.id], power: 'fxg.PowerBounty1', pos: { x: 400, y: 400 }, yaw: 0 });
    expect(rejects(g.step(1))).toEqual(['notInCommandSet']);
    expect(starts(g)).toHaveLength(0);
  });

  it('a unit under construction cannot use it (sourceDisabled)', () => {
    const g = glaWorld();
    g.world.enqueue({ type: 'debug.reveal', player: 1, to: 1 });
    const site = g.world.create('fxg.GlaCC', 1, { x: 100, y: 100, z: 0 }, 0, { underConstruction: true });
    g.step(95);
    expect(rejects(construct(g, site, { x: 400, y: 400 }))).toEqual(['sourceDisabled']);
  });
});

describe('specialPowerConstructShortcut', () => {
  it('fires the player\'s most ready module from the faction\'s shortcut bar', () => {
    const { g } = setup();
    g.world.enqueue({ type: 'specialPowerConstructShortcut', player: 1, power: 'fxg.PowerSneak', pos: { x: 400, y: 300 }, yaw: 0 });
    expect(rejects(g.step(1))).toEqual([]);
    expect(starts(g).map((o) => [o.pos.x, o.pos.y])).toEqual([[400, 300]]);
  });

  it('a player whose faction has no shortcut for it is refused (notInCommandSet), and one with no module (invalidTarget)', () => {
    const { g } = setup();
    g.world.enqueue({ type: 'specialPowerConstructShortcut', player: 2, power: 'fxg.PowerSneak', pos: { x: 400, y: 300 }, yaw: 0 });
    expect(rejects(g.step(1))).toEqual(['invalidTarget']);
  });
});

describe('the exported helpers', () => {
  it('find the buttons, and the site test is the build assistant\'s', () => {
    const { g, cc } = setup();
    expect(powerConstructButton(g.world, cc, 'fxg.PowerSneak')?.id).toBe('fxg.CmdSneak');
    expect(powerConstructButton(g.world, cc, 'fxg.PowerBounty1')).toBeUndefined();
    expect(powerConstructShortcutButton(g.world, 1, 'fxg.PowerSneak')?.id).toBe('fxg.CmdSneakShortcut');
    expect(powerConstructShortcutButton(g.world, 2, 'fxg.PowerSneak')).toBeUndefined();
    expect(constructSiteLegal(g.world, cc, 'fxg.TunnelStart', { x: 400, y: 400 }, 0)).toBe(true);
    expect(constructSiteLegal(g.world, cc, 'fxg.TunnelStart', { x: 105, y: 105 }, 0)).toBe(false);
  });
});
