// The ring of a Barracks-sized creator, mine by mine: mine k stands at angle k * 36 degrees on the circle of radius sqrt(36^2 + 44^2) + 30 = 86.8507 (GenerateMinefieldBehavior.cpp:378-457),
// and a regenerating mine's virtual-mine count follows its health: floor(8 * health / 100) after healing (MinefieldBehavior.cpp:275-335).
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { mineOf } from '../../src/mines';
import { m6bWorld } from '../fixtures/m6bWorld';

const R = 86.8507;
function ring() {
  const w = m6bWorld();
  const barracks = w.spawn('fx.B.MineBarracks', 1, 600, 600);
  w.world.services.economy.addPlayerUpgrade(1, 'fx.UpgradeMines');
  w.step(2);
  const mines = w.world.objects().filter((o) => o.producer === barracks.id && o.template.id === 'fx.B.RealMine');
  return { w, mines };
}

describe('ring positions', () => {
  const { mines } = ring();
  it('has ten mines', () => expect(mines).toHaveLength(10));
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])('mine %i stands at %i * 36 degrees', (k) => {
    const a = (k * 36 * 3.141592653589793) / 180;
    const x = 600 + R * Math.cos(a);
    const y = 600 + R * Math.sin(a);
    const near = mines.filter((m: SimObject) => Math.abs(m.pos.x - x) < 0.02 && Math.abs(m.pos.y - y) < 0.02);
    expect(near).toHaveLength(1);
  });
});

describe('virtual mines follow health', () => {
  it.each([[5, 0], [15, 1], [25, 2], [37.5, 3], [50, 4], [62.5, 5], [75, 6], [87.5, 7], [99.5, 7], [100, 8]] as const)('healed by %f from 0.1: %i virtual mines', (heal, left) => {
    const { w, mines } = ring();
    const mine = mines[0] as SimObject;
    mineOf(mine)!.disarm();
    mine.slots.body!.heal(heal);
    w.step(2);
    expect(mineOf(mine)!.virtualMinesLeft()).toBe(left);
  });
});
