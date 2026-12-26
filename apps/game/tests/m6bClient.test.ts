// The Milestone 6b client through the real worker host (WP-D): the promotion panel and shortcut bar the sim posts, the facts of a power button (options and the def's targeting
// radius), the targeting verdict, a science purchase, the garrison message and pip data, and the viewer filter for stealth (mutation 27: an enemy stealthed object that is not
// detected is in neither the snapshot nor the events; detected, it arrives flagged).
import { describe, expect, it } from 'vitest';
import { setStatus } from '@threat-command/sim';
import { m6bParts, m6bRuleset } from '../../../packages/sim/tests/fixtures/m6bEngine';
import { clickFor } from '../../../packages/client/src/ui/controlBarModel';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

function wire() {
  let client!: SimClient;
  const host: SimHost = new SimHost({
    fixture: {
      ruleset: m6bRuleset, parts: m6bParts,
      players: () => [
        { index: 1, faction: 'fx.FactionUsa', color: 1, money: 5000, rank: 3, sciences: [], relations: [{ with: 2, relation: 'enemies' as const }] },
        { index: 2, faction: 'fx.FactionChina', color: 2, money: 5000 },
      ],
    },
    now: () => 0,
  }, (m: FromSim, transfer) => { client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim); });
  const worker: WorkerLike = { postMessage: (m: ToSim) => host.handle(structuredClone(m)), addEventListener: () => undefined, terminate: () => undefined };
  client = new SimClient(worker, () => 0);
  return { host, client };
}
const SPAWNS = [
  { template: 'fx.StrikeCenter', owner: 1, x: 300, y: 300, yawDeg: 0 },
  { template: 'fx.Rifleman', owner: 1, x: 360, y: 300, yawDeg: 0 },
];

describe('the panel the sim posts', () => {
  it('the purchase sets by rank carry the science cost and the sim\'s verdict; the shortcut bar carries the power facts with the def\'s radius', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    client.select([]);
    const panel = client.ui!.panel;
    expect(panel.purchase.map((s) => [s.rank, s.commandSet])).toEqual([[1, 'fx.PurchaseRank1'], [3, 'fx.PurchaseRank3']]);
    const strike = panel.purchase[0]!.buttons.find((b) => b.command === 'fx.CmdBuyStrike')!;
    expect(strike.science).toEqual({ id: 'fx.SciStrike', cost: 1, prerequisites: ['fx.SCIENCE_Rank1'] });
    expect(strike.state).toBe('active');
    expect(clickFor(strike)).toEqual({ kind: 'science', science: 'fx.SciStrike' });
    expect(panel.ranks.length).toBeGreaterThanOrEqual(3);
    expect(panel.ranks.map((r) => r.level)).toEqual([...panel.ranks.map((r) => r.level)].sort((a, b) => a - b));

    const def = host.currentWorld!.content.specialPowers.get('fx.PowerStrike')!;
    expect(def.radiusCursorRadius).toBe(100);
    const shortcut = panel.shortcuts.find((b) => b.command === 'fx.CmdStrikeShortcut')!;
    expect(shortcut.power).toEqual({ power: 'fx.PowerStrike', options: ['needTargetPos', 'needSpecialPowerScience'], radius: def.radiusCursorRadius, mode: 'strike', science: 'fx.SciStrike' });
    expect(clickFor(shortcut)).toMatchObject({ kind: 'power', shortcut: true, radius: def.radiusCursorRadius });
  });

  it('a purchaseScience command turns the button into owned and the power becomes available', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    client.select([]);
    client.command({ type: 'purchaseScience', player: 1, science: 'fx.SciStrike' });
    host.stepOnce();
    const strike = client.ui!.panel.purchase[0]!.buttons.find((b) => b.command === 'fx.CmdBuyStrike')!;
    expect(strike).toMatchObject({ state: 'restricted', reason: 'alreadyOwned' });
    expect(client.store.players[1]!.sciences).toContain('fx.SciStrike');
  });

  it('the selected structure\'s power button carries the same facts, and the targeting question is answered by the sim', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    const center = host.currentWorld!.objects().find((o) => o.template.id === 'fx.StrikeCenter')!;
    client.select([center.id]);
    const btn = client.ui!.buttons.find((b) => b.command === 'fx.CmdStrike')!;
    expect(btn.power).toMatchObject({ power: 'fx.PowerStrike', radius: 100 });
    const answers: [number, string | null][] = [];
    client.onPowerTarget = (id, verdict) => answers.push([id, verdict]);
    const ground = client.askPowerTarget({ command: 'fx.CmdStrike', x: 400, y: 400 });
    const nothing = client.askPowerTarget({ command: 'fx.CmdStrike' });
    const unknown = client.askPowerTarget({ command: 'fx.NoSuchButton', x: 1, y: 1 });
    expect(answers).toEqual([[ground, null], [nothing, 'invalidTarget'], [unknown, 'invalidTarget']]);
  });
});

describe('garrison pips', () => {
  it('the snapshot carries the occupant count, the template the capacity, and the worker posts the apparent owner', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: [...SPAWNS, { template: 'fx.Bunker', owner: 1, x: 340, y: 340, yawDeg: 0 }] });
    const bunker = host.currentWorld!.objects().find((o) => o.template.id === 'fx.Bunker')!;
    // the garrison module is WP-B's: stand a slot in that holds two of player 1's units, as the real one reports
    (bunker.slots as { garrison?: unknown }).garrison = { count: () => 2, apparentOwner: () => 1 };
    host.stepOnce();
    expect(client.catalog.get('fx.Bunker')!.garrisonMax).toBe(3);
    expect(client.catalog.get('fx.Rifleman')!.garrisonMax).toBe(0);
    expect(client.store.cur.get(bunker.id)!.garrison).toBe(2);
    expect(client.garrisonOwners.get(bunker.id)).toBe(1);
  });
});

describe('stealth in the viewer\'s snapshot (mutation 27)', () => {
  it('an enemy stealthed object nobody detects is absent from the snapshot and the events; once detected it arrives flagged', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    const world = host.currentWorld!;
    const sneaker = world.create('fx.Sneaker', 2, { x: 372, y: 300, z: 0 }, 0); // beside the rifleman, well inside its sight
    world.buildComplete(sneaker);
    host.stepOnce();
    expect(client.store.cur.has(sneaker.id), 'in sight and not stealthed: drawn').toBe(true);
    client.drainEvents();

    setStatus(sneaker.status, 'stealthed');
    host.stepOnce();
    expect(client.store.cur.has(sneaker.id), 'stealthed and undetected: absent').toBe(false);
    const events = client.drainEvents();
    expect(events.some((e) => JSON.stringify(e).includes(`"${sneaker.id}"`) || (e as { id?: number }).id === sneaker.id)).toBe(false);

    setStatus(sneaker.status, 'detected');
    host.stepOnce();
    const seen = client.store.cur.get(sneaker.id);
    expect(seen?.detected).toBe(true);
    expect(seen?.stealthOpacity).toBe(0); // an enemy's opacity is never sent
  });

  it('the viewer\'s own stealthed object stays in the snapshot with its opacity', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    const own = host.currentWorld!.create('fx.Sneaker', 1, { x: 340, y: 300, z: 0 }, 0);
    host.currentWorld!.buildComplete(own);
    setStatus(own.status, 'stealthed');
    host.stepOnce();
    const p = client.store.cur.get(own.id)!;
    expect(p.stealthOpacity).toBeGreaterThan(0);
    expect(p.stealthOpacity).toBeLessThan(255);
    expect(p.detected).toBe(false);
  });
});
