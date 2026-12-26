// A 2050 base may not hold its own new units at home: the barracks reserve an exit lane, and the AI's base builder refuses a spot that closes the way out of a factory.
import { describe, expect, it } from 'vitest';
import { AiPlayer } from '../../src/aiplayer';
import { keepsExitsOpen } from '../../src/path/exits';
import { u2050World } from '../fixtures/u2050';
import { def } from './harness';

const PLANT = 'u2050.FusionPlant';
/** The structure the AI is told to build in the gap. */
const NEXT = 'u2050.ArgentWall';
const AT = { x: 1200, y: 1200 };
/** Out in the open, well clear of the base. */
const FAR = { x: 2000, y: 2000 };

/**
 * A Muster Point facing +x (lane x 1234..1264) with a plant each side of the lane and one past its end, all outside the lane. The end still has a gap, and a wall across it at `PLUG`
 * closes it: the pocket The Ford's base made of its Command Hub, Fusion Plant and Flight Deck.
 */
const WALLS = [{ x: 1244, y: 1262 }, { x: 1244, y: 1138 }, { x: 1294, y: 1224 }];
const PLUG = { x: 1274, y: 1181 };

function pocket() {
  const w = u2050World(1, undefined, 300, undefined, [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, type: 'computer', relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000 },
  ]);
  const barracks = w.make('u2050.MusterPoint', 1, AT.x, AT.y);
  for (const p of WALLS) w.make(PLANT, 1, p.x, p.y);
  w.run(2);
  /** From the doorstep to open ground. */
  const wayOut = () => w.world.services.pathfinder.reachable({ x: 1245, y: 1200 }, FAR, ['ground']);
  return { w, barracks, wayOut };
}

describe('a 2050 barracks exit', () => {
  it('nothing may be built across the door (the war factory\'s lane)', () => {
    const { w } = pocket();
    const plant = w.world.content.template(PLANT)!;
    for (const id of ['u2050.MusterPoint', 'u2050.DrillYard', 'u2050.Camp', 'u2050.Fabricator']) expect(w.world.content.template(id)!.factoryExitWidth, id).toBe(30);
    // a plant 8 units past the door of a Muster Point standing alone
    const lone = w.make('u2050.MusterPoint', 1, 600, 600);
    expect(w.world.services.buildAssistant.isLegalToBuild(null, plant.id, { x: lone.pos.x + 66, y: lone.pos.y }, 0, ['noOverlap'])).toBe('objectsInTheWay');
  });

  it('the AI builds its next structure somewhere else when the listed spot would seal the barracks in', () => {
    const { w, wayOut } = pocket();
    w.make('u2050.Mason', 1, 1200, 1700);
    expect(wayOut(), 'open before the AI builds').toBe(true);
    const ai = new AiPlayer(1, 'normal', def({ faction: 'u2050.FactionArgent', buildList: [{ template: NEXT, pos: PLUG, angleDeg: 90, rebuilds: 0, initiallyBuilt: false, automatic: true }] }));
    w.world.addController(ai);
    w.run(1);
    // the placement rules alone accept the listed spot: it is outside the lane
    expect(w.world.services.buildAssistant.isLegalToBuild(null, NEXT, PLUG, Math.PI / 2, ['terrain', 'noOverlap'])).toBe('ok');
    expect(w.until(() => w.events.some((e) => e.type === 'constructionPlaced'), 300)).toBe(true);
    w.run(2);
    expect(wayOut(), 'still open once the site is down').toBe(true);
  });

  it('asking changes nothing on the pathfinding grid, and only the sealing spot is refused', () => {
    const { w, wayOut } = pocket();
    const wall = w.world.content.template(NEXT)!;
    const grid = (w.world.services.pathfinder as unknown as { grid: { type: Uint8Array; pinched: Uint8Array; obstacle: Int32Array } }).grid;
    const before = [grid.type.slice(), grid.pinched.slice(), grid.obstacle.slice()];
    expect(keepsExitsOpen(w.world, 1, wall, PLUG, Math.PI / 2)).toBe(false);
    expect(keepsExitsOpen(w.world, 1, wall, FAR, 0)).toBe(true);
    expect(keepsExitsOpen(w.world, 2, wall, PLUG, Math.PI / 2), 'another player\'s barracks is not its concern').toBe(true);
    expect([grid.type, grid.pinched, grid.obstacle]).toEqual(before);
    expect(wayOut()).toBe(true);
  });
});
