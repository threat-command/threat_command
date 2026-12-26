// `exchange` (FI-6a-12, docs/components/exchange.md) beyond what the scenario `drop-pad-exchange` reaches: the registration gate, the RNG stream, a disabled pad, a capture, and the next-payment tick in a save.
import { describe, expect, it } from 'vitest';
import { compileContent, rulesetFromFiles } from '../../src';
import { partsU2050 } from '../../src/parts/u2050';
import { Exchange } from '../../src/supply/exchange';
import { setStatus } from '../../src/core/status';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const withoutExchange = (files: RulesFiles): void => {
  const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
  for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'exchange');
};

/** Player 1's money, with money set to 0 first so the number is what the pad paid. */
const scene = (seed = 5, edit?: (f: RulesFiles) => void) => {
  const w = u2050World(seed, edit);
  w.world.services.economy.withdraw(1, w.world.players[1]!.money, 'debug');
  w.make('u2050.FusionPlant', 1, 200, 200); // +6
  const pad = w.make('u2050.DropPad', 1, 300, 200); // -1: a surplus of 5
  return { w, pad };
};
const money = (w: ReturnType<typeof u2050World>): number => w.world.players[1]!.money;

describe('the gate', () => {
  it('the 2050 content registers the component; a ruleset without it registers none', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toContain('exchange');
    const files = loadU2050Files();
    withoutExchange(files);
    expect(types(compileContent(rulesetFromFiles(files)))).not.toContain('exchange');
  });
});

describe('the payment', () => {
  it('pays 10 for each point of surplus every 10 seconds, with the reason exchange', () => {
    const { w } = scene();
    const events = w.run(310);
    expect(money(w)).toBe(50);
    const paid = events.filter((e) => e.type === 'moneyChanged' && e.reason === 'exchange');
    expect(paid.map((e) => (e.type === 'moneyChanged' ? e.delta : 0))).toEqual([50]);
  });

  it('pays nothing while the pad is disabled, and pays again the period after it recovers', () => {
    const { w, pad } = scene();
    w.world.powers.setDisabledUntil(pad, 'emp', 400);
    w.run(310);
    expect(money(w)).toBe(0);
    w.run(300); // tick 610: the pad is back at 400, so the payment of tick 600 found it online (its own -1 is back too: a surplus of 5)
    expect(money(w)).toBe(50);
  });

  it('pays nothing with no surplus: a draw that eats the surplus stops the money, and taking it away starts it again', () => {
    const { w } = scene();
    const eaters = [w.make('u2050.Foundry', 1, 500, 200), w.make('u2050.OpsCenter', 1, 600, 200), w.make('u2050.Depot', 1, 700, 200)]; // -5: surplus 0
    w.run(310);
    expect(money(w)).toBe(0);
    for (const e of eaters) w.world.destroy(e.id);
    w.run(300);
    expect(money(w)).toBe(50);
  });

  it('a captured pad pays its new owner after a full period, from the new owner\'s surplus', () => {
    const { w, pad } = scene();
    w.make('u2050.FusionPlant', 2, 800, 800);
    w.run(200);
    const before = w.world.players[2]!.money;
    w.world.changeOwner(pad, 2, 'capture');
    w.run(110); // tick 310: the old period would have ended at 300
    expect(money(w)).toBe(0);
    expect(w.world.players[2]!.money).toBe(before);
    w.run(200); // tick 510: the new period ended at 500; player 2 has +6 and the pad's -1
    expect(money(w)).toBe(0);
    expect(w.world.players[2]!.money).toBe(before + 50);
  });
});

describe('the cap and the single payment (income track B)', () => {
  /** Player 1 with `plants` Fusion Plants (+6 each) and `pads` Drop Pads (-1 each), money zeroed. */
  const farm = (plants: number, pads: number) => {
    const w = u2050World(5);
    w.world.services.economy.withdraw(1, w.world.players[1]!.money, 'debug');
    for (let i = 0; i < plants; i++) w.make('u2050.FusionPlant', 1, 200 + 100 * i, 200);
    for (let i = 0; i < pads; i++) w.make('u2050.DropPad', 1, 200 + 100 * i, 400);
    return w;
  };

  it('two pads with a surplus of 22 pay 130 a period in total (a cap of 13 points at 10), where the old rule paid 1,000', () => {
    const w = farm(4, 2);
    expect(w.world.players[1]!.energyProduction - w.world.players[1]!.energyConsumption).toBe(22);
    w.run(310);
    expect(money(w)).toBe(130);
    w.run(300);
    expect(money(w)).toBe(260);
  });

  it('a surplus of 5 pays 50 whether the player owns one pad or two', () => {
    const one = farm(1, 1);
    one.run(310);
    expect(money(one)).toBe(50);
    const two = farm(1, 2); // +6, -2: a surplus of 4 with two pads
    two.run(310);
    expect(money(two)).toBe(40);
  });

  it('when the lead pad is disabled the next pad pays instead, and the player is paid once', () => {
    const w = farm(4, 2);
    const pads = [...w.world.objects()].filter((o) => o.template.id === 'u2050.DropPad' && o.owner === 1);
    w.world.powers.setDisabledUntil(pads[0]!, 'emp', 1000);
    w.run(310);
    expect(money(w)).toBe(130); // the second pad is now the lead: still one payment, still at the cap
  });
});

describe('the logic RNG stream', () => {
  it('a pad that pays leaves the stream where the same world without the component leaves it', () => {
    const state = (strip: boolean): string => {
      const { w } = scene(9, strip ? withoutExchange : undefined);
      w.run(700);
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
  });
});

describe('the next-payment tick in a save', () => {
  const restored = (saved: unknown) => {
    const b = u2050World(3);
    b.world.restore(saved as never);
    return b;
  };

  it('a checkpoint taken between two payments restores to the same hash and pays on the same tick', () => {
    const { w } = scene(3);
    w.run(450);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = restored(saved);
    expect(b.world.hash()).toBe(w.world.hash());
    w.run(140); // tick 590
    b.run(140);
    expect(money(b)).toBe(money(w));
    w.run(20); // tick 610: the payment of tick 600
    b.run(20);
    expect(money(w)).toBe(100);
    expect(money(b)).toBe(100);
    expect(b.world.hash()).toBe(w.world.hash());
  });

  it('a save that drops the next-payment tick is refused at restore', () => {
    const { w } = scene(3);
    w.run(450);
    const cp = JSON.parse(JSON.stringify(w.world.checkpoint({ omit: { match: (v: object) => v instanceof Exchange, field: 'next' } }))) as ReturnType<typeof w.world.checkpoint>;
    expect(() => restored(cp)).toThrow(/the restored world hashes/);
  });
});

// X0 (docs/plans/2050-long-term-income.md section 6): the toggle every source shares, its `limit` and its `requiresUpgrade` lock. The Chop Shop is the toggled exchange of the shipped content.
describe('the shared toggle: limit and upgrade lock', () => {
  const UNLOCK = 'u2050.Upgrade_TestUnlock';
  const SELL = 'u2050.Ability_ChopShopSellScrap';
  const configure = (extra: Record<string, unknown>) => (files: RulesFiles): void => {
    const objects = files['objects'] as unknown as { entries: { id: string; components: { type: string; config: Record<string, unknown> }[] }[] };
    const shop = objects.entries.find((e) => e.id === 'u2050.ChopShop')!;
    Object.assign(shop.components.find((c) => c.type === 'exchange')!.config, extra);
  };
  const shops = (w: ReturnType<typeof u2050World>, owner: number, n: number): Exchange[] =>
    Array.from({ length: n }, (_, i) => w.make('u2050.ChopShop', owner, 100 + 80 * i, 100 + 100 * owner)).map((o) => o.components.find((c): c is Exchange => c instanceof Exchange)!);
  const press = (e: Exchange): boolean => e.initiate(SELL, { kind: 'none' } as never);

  it('with a limit of 3, a fourth toggle is refused, and is accepted once one is turned off', () => {
    const w = u2050World(2, configure({ limit: 3 }));
    const ex = shops(w, 3, 4);
    expect(ex.map(press)).toEqual([true, true, true, false]);
    expect(ex.map((e) => e.selling())).toEqual([true, true, true, false]);
    expect(press(ex[0]!)).toBe(true); // off again
    expect(press(ex[3]!)).toBe(true);
    expect(ex.map((e) => e.selling())).toEqual([false, true, true, true]);
  });

  it('the limit counts one owner\'s toggles: another player\'s do not use it up', () => {
    const w = u2050World(2, configure({ limit: 1 }));
    const [mine] = shops(w, 3, 1);
    const [theirs] = shops(w, 2, 1);
    expect([press(mine!), press(theirs!)]).toEqual([true, true]);
  });

  it('a dying building\'s toggle does not hold a slot under the limit', () => {
    const w = u2050World(2, configure({ limit: 1 }));
    const objs = [w.make('u2050.ChopShop', 3, 100, 400), w.make('u2050.ChopShop', 3, 180, 400)];
    const [a, b] = objs.map((o) => o.components.find((c): c is Exchange => c instanceof Exchange)!);
    expect(press(a!)).toBe(true);
    expect(press(b!)).toBe(false);
    setStatus(objs[0]!.status, 'dying');
    expect(press(b!)).toBe(true);
  });

  it('without a limit the toggles are not counted', () => {
    const w = u2050World(2);
    expect(shops(w, 3, 5).map(press)).toEqual([true, true, true, true, true]);
  });

  it('a locked toggle is refused until its owner holds the upgrade, and the refusal says why', () => {
    const w = u2050World(2, configure({ requiresUpgrade: UNLOCK }));
    const [shop] = shops(w, 3, 1);
    expect(shop!.refusal()).toBe('locked');
    expect(press(shop!)).toBe(false);
    expect(shop!.selling()).toBe(false);
    w.world.players[3]!.upgrades.add(UNLOCK);
    expect(shop!.refusal()).toBeNull();
    expect(press(shop!)).toBe(true);
    expect(shop!.selling()).toBe(true);
  });

  it('turning a toggle off is never refused, even over the limit or without the upgrade', () => {
    const w = u2050World(2, configure({ limit: 1 }));
    const [shop] = shops(w, 3, 1);
    expect(press(shop!)).toBe(true);
    expect(shop!.refusal()).toBeNull();
    expect(press(shop!)).toBe(true);
    expect(shop!.selling()).toBe(false);
  });
});
