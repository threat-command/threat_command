// The rank view the host sends the page (`panelState.ranks`) follows the local player's faction: five ranks for Argent and the Null Directive, three for Kiln and Fray, and the promotion
// panel's "next rank at" numbers are read from it. Run through the real worker host on the committed 2050 rules.
import { describe, expect, it } from 'vitest';
import { realParts, rulesetFromFiles } from '@threat-command/sim';
import { buildPromotion } from '@threat-command/client/ui/promotionModel';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import { loadU2050Files } from '../../../packages/sim/tests/fixtures/u2050';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

async function panelOf(faction: string, enemy: string, skill = 0) {
  let client!: SimClient;
  const host: SimHost = new SimHost({
    fixture: {
      ruleset: () => rulesetFromFiles(loadU2050Files()),
      parts: realParts,
      players: () => [
        { index: 1, faction, color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' as const }] },
        { index: 2, faction: enemy, color: 2, money: 5000 },
      ],
    },
    debugCommands: true, now: () => 0,
  }, (m: FromSim, transfer) => { client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim); });
  const worker: WorkerLike = { postMessage: (m: ToSim) => host.handle(structuredClone(m)), addEventListener: () => undefined, terminate: () => undefined };
  client = new SimClient(worker, () => 0);
  await client.init({ kind: 'fixture', seed: 1, spawns: [] });
  if (skill > 0) {
    client.command({ type: 'debug.addSkillPoints', player: 1, to: 1, amount: skill });
    host.stepOnce();
  }
  client.select([]);
  return { host, client, panel: client.ui!.panel };
}

const rows = (p: { ranks: { level: number; skillPointsNeeded: number }[] }): number[][] => p.ranks.map((r) => [r.level, r.skillPointsNeeded]);

describe('the rank view the host sends', () => {
  it('an Argent player is sent the five ranks', async () => {
    const { panel } = await panelOf('u2050.FactionArgent', 'u2050.FactionKiln');
    expect(rows(panel)).toEqual([[1, 0], [2, 80], [3, 260], [4, 580], [5, 1200]]);
  });

  it('a Kiln player is sent the five ranks too (K12), whoever it plays against', async () => {
    const { panel } = await panelOf('u2050.FactionKiln', 'u2050.FactionArgent');
    expect(rows(panel)).toEqual([[1, 0], [2, 33], [3, 245], [4, 860], [5, 1650]]);
  });

  // generals-fray F7: Fray has its own five ranks; F14 tuned them to 0/80/500/1150/1900 (measured about 3:20, 5:54, 8:30 and 12:24)
  it('a Fray player is sent the five ranks, whoever it plays against', async () => {
    const { panel } = await panelOf('u2050.FactionFray', 'u2050.FactionArgent');
    expect(rows(panel)).toEqual([[1, 0], [2, 80], [3, 500], [4, 1150], [5, 1900]]);
  });

  it('a Null Directive player is sent the five ranks too (N8), whoever it plays against', async () => {
    const { panel } = await panelOf('u2050.FactionNullDirective', 'u2050.FactionArgent');
    expect(rows(panel)).toEqual([[1, 0], [2, 20], [3, 410], [4, 1150], [5, 1750]]);
  });

  it('the promotion panel reads its next rank from that view', async () => {
    const book = new CameoBook({ images: { images: [] }, cameos: { cameos: [] }, strings: { strings: [] } } as unknown as ConstructorParameters<typeof CameoBook>[0]);
    const argent = await panelOf('u2050.FactionArgent', 'u2050.FactionKiln', 130);
    const a = buildPromotion(argent.panel, { rank: 2, skillPoints: 130, sciencePurchasePoints: 1 }, book);
    expect([a.from, a.next]).toEqual([80, 260]);
    const kiln = await panelOf('u2050.FactionKiln', 'u2050.FactionArgent', 130);
    const k = buildPromotion(kiln.panel, { rank: 1, skillPoints: 130, sciencePurchasePoints: 0 }, book);
    expect([k.from, k.next]).toEqual([0, 33]);
    const top = buildPromotion(kiln.panel, { rank: 5, skillPoints: 1650, sciencePurchasePoints: 2 }, book);
    expect([top.from, top.next, top.fraction]).toEqual([1650, null, 1]);
  });
});
