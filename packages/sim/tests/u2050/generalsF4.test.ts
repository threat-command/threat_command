// 2050 Fray, slice F4 (docs/plans/2050-generals-fray-build.md section 3): a template with a `scrapPrice` is bought with scrap and no money. Short of scrap it is refused; with enough it queues and takes
// the price; a cancel gives the scrap back. A money-priced unit (the Longbow, here with no scrap price) queues, cancels and refunds as before.
// The scrap-priced unit is the Longbow with `scrapPrice: 500` added by the rules edit, so the test needs no Fray content.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
type Entry = Record<string, unknown> & { id: string; components: unknown[] };
const priceLongbow = (files: RulesFiles): void => {
  const t = (files['objects']!.entries as Entry[]).find((e) => e.id === 'u2050.Longbow')!;
  t.components.push({ key: 'scrapPrice', type: 'scrapPrice', config: { scrap: 500 }, unmapped: [] });
};

function scene(edit?: (files: RulesFiles) => void, scrap = 0) {
  const w: U2050World = u2050World(1, edit);
  w.make('u2050.OpsCenter', ARGENT, 200, 200);
  const foundry = w.make('u2050.Foundry', ARGENT, 400, 400);
  const player = w.world.players[ARGENT]!;
  player.money = 5000;
  if (scrap > 0) player.scrap = scrap;
  const queued = (): number => (foundry.slots.production as unknown as { queue: unknown[] }).queue.length;
  const train = (): void => { w.world.enqueue({ type: 'train', player: ARGENT, objects: [foundry.id], template: 'u2050.Longbow', count: 1 } as never); w.run(2); };
  const cancel = (): void => { w.world.enqueue({ type: 'cancel', player: ARGENT, objects: [foundry.id], entry: 1 } as never); w.run(2); };
  return { w, foundry, player, queued, train, cancel };
}

describe('scrap-priced production', () => {
  it('with 400 scrap a 500-scrap unit is refused: nothing queued, nothing taken', () => {
    const s = scene(priceLongbow, 400);
    s.train();
    expect(s.queued()).toBe(0);
    expect(s.player.scrap).toBe(400);
    expect(s.player.money).toBe(5000);
  });

  it('with 600 scrap it queues, leaves 100 scrap and takes no money; the cancel gives back 500', () => {
    const s = scene(priceLongbow, 600);
    s.train();
    expect(s.queued()).toBe(1);
    expect(s.player.scrap).toBe(100);
    expect(s.player.money).toBe(5000);
    s.cancel();
    expect(s.queued()).toBe(0);
    expect(s.player.scrap).toBe(600);
    expect(s.player.money).toBe(5000);
  });

  it('a player who holds no scrap at all is refused too', () => {
    const s = scene(priceLongbow);
    s.train();
    expect(s.queued()).toBe(0);
    expect(s.player.money).toBe(5000);
  });

  it('a money-priced unit is unchanged: money charged and refunded, scrap untouched', () => {
    const s = scene(undefined, 600);
    s.train();
    expect(s.queued()).toBe(1);
    expect(s.player.money).toBe(5000 - 1350);
    expect(s.player.scrap).toBe(600);
    s.cancel();
    expect(s.player.money).toBe(5000);
    expect(s.player.scrap).toBe(600);
  });
});
