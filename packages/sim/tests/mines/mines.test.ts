// Mines (docs/components/mines.md; vectors tests/vectors/mines.json) with the stock ChinaStandardMine block and a Barracks-sized creator. Numbers are typed by hand from the EA rules
// (MinefieldBehavior.cpp, GenerateMinefieldBehavior.cpp); the ring arithmetic is worked out in the vector file.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { hasCondition, hasStatus } from '../../src/core/status';
import { mineOf } from '../../src/mines';
import { affectedByUpgrade } from '../../src/commands/availability';
import vectors from '../vectors/mines.json';
import { m6bWorld } from '../fixtures/m6bWorld';
import type { M6bWorld } from '../fixtures/m6bWorld';

const KILL = { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null } as const;
const health = (o: SimObject): number => o.slots.body?.health ?? 0;
/** The collide pass runs for objects whose position changed: move one by hand so the test does not depend on the pathfinder. */
const put = (o: SimObject, x: number, y: number): void => { o.pos.x = x; o.pos.y = y; };
const minesOf = (w: M6bWorld, creator: SimObject): SimObject[] => w.world.objects().filter((o) => o.producer === creator.id && o.template.id === 'fx.B.RealMine' && !hasStatus(o.status, 'destroyed'));

function field(w: M6bWorld, at = { x: 600, y: 600 }): { barracks: SimObject; mines: SimObject[] } {
  const barracks = w.spawn('fx.B.MineBarracks', 1, at.x, at.y);
  w.world.services.economy.addPlayerUpgrade(1, 'fx.UpgradeMines');
  w.step(2);
  return { barracks, mines: minesOf(w, barracks) };
}

describe('generateMinefield', () => {
  it('MN1 the upgrade lays one ring: ceil(2 PI r / 60) mines on a circle of radius 56.85 + 30, owned by the creator\'s player, each made by it', () => {
    const w = m6bWorld();
    const { barracks, mines } = field(w);
    expect(mines).toHaveLength(vectors.ring.count);
    for (const m of mines) {
      expect(m.owner).toBe(1);
      expect(m.producer).toBe(barracks.id);
      const d = Math.hypot(m.pos.x - barracks.pos.x, m.pos.y - barracks.pos.y);
      expect(d).toBeCloseTo(vectors.ring.radius, 2);
    }
    // evenly spread: the angles of the ten, sorted, are 36 degrees apart
    const angles = mines.map((m) => Math.atan2(m.pos.y - barracks.pos.y, m.pos.x - barracks.pos.x)).map((a) => (a + 2 * Math.PI) % (2 * Math.PI)).sort((a, b) => a - b);
    for (let i = 1; i < angles.length; i++) expect((angles[i] as number) - (angles[i - 1] as number)).toBeCloseTo((2 * Math.PI) / vectors.ring.count, 4);
    // it runs once: a second upgrade event does nothing more
    w.world.giveObjectUpgrade(barracks, 'fx.UpgradeMines');
    w.step(2);
    expect(minesOf(w, barracks)).toHaveLength(vectors.ring.count);
  });

  it('MN2 no mine goes on a structure, in water or on a cliff: a barracks between two others loses the mines that would lie under them', () => {
    const w = m6bWorld();
    // the 72 degree mine of the ring sits at (600 + 86.85 cos 72, 600 + 86.85 sin 72) = (626.84, 682.60): a bunker on that spot takes only that one
    w.spawn('fx.Bunker', 1, 626.84, 682.6);
    const { mines } = field(w);
    expect(mines).toHaveLength(vectors.ring.count - 1);
  });

  it('MN3 a creator that is not built to make mines (no upgrade yet) makes none', () => {
    const w = m6bWorld();
    const barracks = w.spawn('fx.B.MineBarracks', 1, 600, 600);
    w.step(20);
    expect(minesOf(w, barracks)).toHaveLength(0);
  });
});

describe('generateMinefield upgraded stage', () => {
  it('MN-EMP the second object upgrade is still takeable once the first has laid the field, and not before; after it the field is replaced and nothing takes it again', () => {
    // a two-stage minefield (Kiln Blockhouse shape): the first object upgrade lays the field, the second swaps in the upgraded mines
    const w = m6bWorld({
      ruleset: (r) => {
        const base = r.objects.find((o) => o.id === 'fx.B.MineBarracks')!;
        const comps = base.components!.map((c) => c.type === 'generateMinefield' ? { ...c, config: { ...(c.config as object), upgradable: true, upgradedMineName: 'fx.B.RealMine', upgradedTriggeredBy: ['fx.UpgradeDrones'], triggeredBy: ['fx.UpgradeUnlock'] } } : c);
        return { ...r, objects: [...r.objects, { ...base, id: 'fx.B.EmpBarracks', components: comps }] };
      },
    });
    const b = w.spawn('fx.B.EmpBarracks', 1, 600, 600);
    w.step(2);
    // before the field: the upgraded stage has nothing to upgrade
    expect(affectedByUpgrade(w.world, b, 'fx.UpgradeDrones')).toBe(false);
    expect(b.components.some((c) => c.awaitsUpgrade?.('fx.UpgradeDrones') === true)).toBe(true); // the bar says a requirement is missing, not "already researched"
    expect(affectedByUpgrade(w.world, b, 'fx.UpgradeUnlock')).toBe(true);
    w.world.giveObjectUpgrade(b, 'fx.UpgradeUnlock');
    w.step(2);
    expect(minesOf(w, b).length).toBeGreaterThan(0);
    // the mux has fired, yet EMP Mines is takeable (this is what greyed the button)
    expect(affectedByUpgrade(w.world, b, 'fx.UpgradeUnlock')).toBe(false);
    expect(affectedByUpgrade(w.world, b, 'fx.UpgradeDrones')).toBe(true);
    expect(b.components.some((c) => c.awaitsUpgrade?.('fx.UpgradeDrones') === true)).toBe(false);
    const first = minesOf(w, b).map((m) => m.id);
    w.world.giveObjectUpgrade(b, 'fx.UpgradeDrones');
    w.step(3);
    const after = minesOf(w, b).map((m) => m.id);
    expect(after.length).toBe(first.length);
    expect(after.some((id) => first.includes(id))).toBe(false); // replaced, not kept
    expect(affectedByUpgrade(w.world, b, 'fx.UpgradeDrones')).toBe(false);
  });
});

describe('minefield', () => {
  it('MN4 an enemy tank crossing a mine sets off one virtual mine: 100 landMine damage, 7 left, health 87.5, one `mineDetonated`; staying put sets off no more; 5 units on does', () => {
    const w = m6bWorld();
    const { mines } = field(w);
    const mine = mines[0] as SimObject;
    expect(mineOf(mine)!.virtualMinesLeft()).toBe(8);
    const tank = w.spawn('fx.Tank', 2, mine.pos.x + 200, mine.pos.y);
    w.step(1);
    const hp = health(tank);
    put(tank, mine.pos.x, mine.pos.y); // it drives onto the mine: the collide pass of the tick finds the overlap
    let events: SimEvent[] = w.step(1);
    expect(events.filter((e) => e.type === 'mineDetonated' && e.victim === tank.id)).toHaveLength(1);
    expect(health(tank)).toBe(hp - vectors.mine.damage);
    expect(mineOf(mine)!.virtualMinesLeft()).toBe(7);
    expect(health(mine)).toBeCloseTo(vectors.mine.healthAfterOne, 6);
    // moving 3 (under the threshold of 5) from where it set one off: nothing more
    put(tank, mine.pos.x + 3, mine.pos.y);
    events = events.concat(w.step(1));
    expect(events.filter((e) => e.type === 'mineDetonated')).toHaveLength(1);
    expect(mineOf(mine)!.virtualMinesLeft()).toBe(7);
    // moving 10 from it: the next virtual mine goes
    put(tank, mine.pos.x + 10, mine.pos.y);
    events = events.concat(w.step(1));
    expect(events.filter((e) => e.type === 'mineDetonated')).toHaveLength(2);
    expect(mineOf(mine)!.virtualMinesLeft()).toBe(6);
  });

  it('MN5 an ally driving onto a mine does not set it off; the same move by an enemy does', () => {
    const w = m6bWorld();
    const { mines } = field(w);
    const mine = mines[0] as SimObject;
    const friend = w.spawn('fx.Tank', 1, mine.pos.x + 200, mine.pos.y);
    w.step(1);
    put(friend, mine.pos.x, mine.pos.y);
    const events: SimEvent[] = w.step(10);
    expect(events.filter((e) => e.type === 'mineDetonated')).toHaveLength(0);
    // the same move by an enemy does set it off, so the test above can fail
    const foe = w.spawn('fx.Tank', 2, mine.pos.x + 200, mine.pos.y + 100);
    w.step(1);
    put(foe, mine.pos.x, mine.pos.y);
    expect(w.step(1).filter((e) => e.type === 'mineDetonated')).toHaveLength(1);
    expect(mineOf(mine)!.virtualMinesLeft()).toBe(7);
  });

  it('MN6 a mine that regenerates rearms as it heals: 7 left at 87.5 health, 8 again at full', () => {
    const w = m6bWorld();
    const { mines } = field(w);
    const mine = mines[0] as SimObject;
    mineOf(mine)!.disarm(); // spends every virtual mine, health 0.1
    expect(mineOf(mine)!.virtualMinesLeft()).toBe(0);
    expect(health(mine)).toBeCloseTo(0.1, 6);
    expect(hasCondition(mine.conditions, 'rubble')).toBe(true);
    expect(hasStatus(mine.status, 'masked')).toBe(true);
    mine.slots.body!.heal(40); // 40.1 of 100: floor(8 * 0.401) = 3
    w.step(2);
    expect(mineOf(mine)!.virtualMinesLeft()).toBe(3);
    mine.slots.body!.heal(100);
    w.step(2);
    expect(mineOf(mine)!.virtualMinesLeft()).toBe(8);
    expect(hasCondition(mine.conditions, 'rubble')).toBe(false);
    expect(hasStatus(mine.status, 'masked')).toBe(false);
  });

  it('MN7 the creator dies: its mines rot away at 3.33 percent of their health a second, about 30 s (900 ticks), then they are gone', () => {
    const w = m6bWorld();
    const { barracks, mines } = field(w);
    const mine = mines[0] as SimObject;
    w.world.kill(barracks.id, KILL);
    let gone = -1;
    const start = w.world.tick;
    for (let i = 0; i < 1100 && gone < 0; i++) {
      w.step(1);
      if (w.world.get(mine.id) === undefined) gone = w.world.tick - start;
    }
    expect(gone).toBeGreaterThanOrEqual(vectors.drain.minTicks);
    expect(gone).toBeLessThanOrEqual(vectors.drain.maxTicks);
    expect(minesOf(w, barracks).length).toBe(0);
  });

  it('MN8 a mine does not detonate while it scoots to its place (1,000 ms = 30 ticks), and does once it is there', () => {
    const w = m6bWorld();
    const mine = w.spawn('fx.B.ScootMine', 1, 500, 500);
    const tank = w.spawn('fx.Tank', 2, 700, 700);
    w.step(1);
    mineOf(mine)!.setScootParms({ x: 400, y: 500, z: 0 }, { x: 500, y: 500, z: 0 });
    put(tank, mine.pos.x, mine.pos.y);
    expect(w.step(1).filter((e) => e.type === 'mineDetonated')).toHaveLength(0);
    w.step(40);
    expect(mine.pos.x).toBeCloseTo(500, 0);
    put(tank, 700, 700);
    w.step(1);
    put(tank, mine.pos.x, mine.pos.y);
    expect(w.step(1).filter((e) => e.type === 'mineDetonated')).toHaveLength(1);
  });
});

describe('mine clearing', () => {
  it('MN9 (mutation 11) the dozer\'s detector finds the stealthed mines (ExtraRequiredKindOf mine); the fire-weapon button puts it on its clearing weapon set, and it disarms the mine at its feet without setting it off', () => {
    const w = m6bWorld();
    const { mines } = field(w);
    const mine = mines[0] as SimObject;
    // the field is the enemy's (player 2); the clearing dozer is player 1's
    w.world.changeOwner(mine, 2, 'script');
    const dozer = w.spawn('fx.B.ClearDozer', 1, mine.pos.x + 80, mine.pos.y);
    w.step(60);
    expect(hasStatus(mine.status, 'stealthed')).toBe(true);
    expect(hasStatus(mine.status, 'detected')).toBe(true); // found by the dozer's detector
    let events: SimEvent[] = [];
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [dozer.id], slot: 'primary', pos: { x: mine.pos.x, y: mine.pos.y } });
    for (let i = 0; i < 600 && mineOf(mine)!.virtualMinesLeft() > 0; i++) events = events.concat(w.step(1));
    expect(mineOf(mine)!.virtualMinesLeft()).toBe(0);
    expect(events.filter((e) => e.type === 'mineDetonated')).toHaveLength(0); // clearing mines are immune
    expect(health(dozer)).toBe(200);
    expect(hasStatus(mine.status, 'masked')).toBe(true);
  });
});
