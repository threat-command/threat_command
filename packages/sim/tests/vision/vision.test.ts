// The vision service (Milestone 6 plan 3.5, 7.4; docs/components/vision.md). Expectations are arithmetic from the rules in the spec: the radius in cells is
// ceil(range / 40), a look covers EA's DiscreteCircle of that radius (tests/vectors/vision.json), a left look is undone 150 ticks later (a cell is clear
// through the 150th tick after the look was dropped and fogged on the 151st), allies share, reveal-to-all is for everyone else. The partition cell of
// world (x, y) on the 1,200-unit fixture map is (floor(x / 40), floor(y / 40)).
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject, World } from '../../src';
import { createHashWriter, createVisionService, flat, visionCells } from '../../src';
import { makeContent, makeWorld } from '../fixtures/core';
import { skirmishWorld } from '../fixtures/skirmishDWorld';
import type { SkirmishWorld } from '../fixtures/skirmishDWorld';

const cellOf = (v: number): number => Math.floor(v / 40);
const THREE: PlayerSetup[] = [
  { index: 1, faction: 'fx.FactionUsa', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'allies' }] },
  { index: 2, faction: 'fx.FactionChina', color: 2, money: 0, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'fx.FactionUsa', color: 3, money: 0 },
];
const move = (o: SimObject, x: number, y: number): void => {
  o.pos.x = x;
  o.pos.y = y;
};
const kill = (sw: SkirmishWorld, o: SimObject): void => {
  sw.world.enqueue({ type: 'debug.kill', player: 1, objects: [o.id] });
};
const clear = (w: World, p: number, x: number, y: number): boolean => w.vision.cell(p, cellOf(x), cellOf(y)) === 'clear';

describe('visionCells', () => {
  it('covers the playable extent with ceil(extent / cell size) cells in each axis', () => {
    const gameData = makeContent([]).gameData;
    expect(visionCells({ map: flat(80, 60), gameData })).toEqual({ cellsX: 20, cellsY: 15, cellSize: 40 }); // 800 x 600 units
    expect(visionCells({ map: flat(10, 10), gameData })).toEqual({ cellsX: 3, cellsY: 3, cellSize: 40 }); // 100 units is 2.5 cells, rounded up
    expect(visionCells({ map: flat(4, 4), gameData })).toEqual({ cellsX: 1, cellsY: 1, cellSize: 40 }); // 40 units is exactly one cell
    expect(visionCells({ map: flat(120, 120), gameData: { ...gameData, partitionCellSize: 50 } })).toEqual({ cellsX: 24, cellsY: 24, cellSize: 50 });
  });
});

describe('a look', () => {
  it('starts when the object is created, before any step (EA looks on creation)', () => {
    const sw = skirmishWorld();
    sw.create('fx.Scout', 1, 500, 500);
    expect(sw.world.tick).toBe(0);
    expect(clear(sw.world, 1, 500, 500)).toBe(true);
  });

  it('covers the circle of ceil(range / 40) cells: a 200-unit range is 5 cells, EA scan lines [-2..2 @5, -3..3 @4, -4..4 @3, -5..5 @2, 1, 0]', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    sw.create('fx.Scout', 1, 500, 500); // cell (12, 12)
    sw.step(2);
    const at = (dx: number, dy: number): string => w.vision.cell(1, 12 + dx, 12 + dy);
    expect(at(0, 0)).toBe('clear');
    expect(at(5, 0)).toBe('clear'); // the widest row
    expect(at(-5, 0)).toBe('clear');
    expect(at(6, 0)).toBe('shrouded');
    expect(at(2, 5)).toBe('clear'); // top row reaches 2 either side
    expect(at(3, 5)).toBe('shrouded');
    expect(at(-2, -5)).toBe('clear'); // and mirrored below
    expect(at(-3, -5)).toBe('shrouded');
    expect(at(3, 4)).toBe('clear'); // row 4 reaches 3
    expect(at(4, 4)).toBe('shrouded'); // the square corner of the 5-cell box is outside the circle
    let clearCells = 0;
    for (let cy = 0; cy < w.vision.cellsY; cy++) for (let cx = 0; cx < w.vision.cellsX; cx++) if (w.vision.cell(1, cx, cy) === 'clear') clearCells++;
    expect(clearCells).toBe(97); // vectors/vision.json: radius 5 covers 97 cells
  });

  it('is for the owner only: an enemy that never looked sees nothing, not even where it stands', () => {
    const sw = skirmishWorld();
    sw.create('fx.Scout', 1, 500, 500);
    sw.create('fx.Blind', 2, 500, 500); // no shroud range: it never looks
    sw.step(2);
    expect(sw.world.vision.cell(2, 12, 12)).toBe('shrouded');
    expect(sw.world.vision.cell(1, 12, 12)).toBe('clear');
  });

  it('an object with no shroud range never looks', () => {
    const sw = skirmishWorld();
    sw.create('fx.Blind', 1, 500, 500);
    sw.step(3);
    expect(sw.world.vision.grid(1).cells.every((c) => c === 2)).toBe(true);
  });

  it('moves with the object: the new cell is clear at once, the old ones stay clear for 150 ticks, then are fogged (mutation 25)', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    const scout = sw.create('fx.Scout', 1, 500, 500);
    sw.step(5);
    move(scout, 1100, 500); // 600 away
    sw.step(1);
    const left = w.tick; // the step that relooks
    expect(clear(w, 1, 1100, 500)).toBe(true);
    expect(clear(w, 1, 500, 500)).toBe(true);
    sw.step(149); // tick left + 149
    expect(clear(w, 1, 500, 500)).toBe(true);
    sw.step(1); // tick left + 150: the last tick it is clear
    expect(w.tick).toBe(left + 150);
    expect(w.vision.cell(1, 12, 12)).toBe('clear');
    sw.step(1); // tick left + 151
    expect(w.vision.cell(1, 12, 12)).toBe('fogged');
    expect(w.vision.cell(1, 27, 12)).toBe('clear'); // still looking where it stands
    expect(w.vision.cell(2, 12, 12)).toBe('shrouded'); // the enemy never saw there
  });

  it('shifting within one cell changes nothing; leaving the cell relooks', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    const scout = sw.create('fx.Scout', 1, 485, 500); // cell 12 spans 480..520
    sw.step(1);
    const bytes = (): number => {
      const h = createHashWriter();
      w.vision.writeHash(h);
      return h.digest();
    };
    const before = bytes();
    move(scout, 515, 500);
    sw.step(1);
    expect(bytes()).toBe(before);
    move(scout, 525, 500); // cell 13
    sw.step(1);
    expect(bytes()).not.toBe(before);
    expect(w.vision.cell(1, 18, 12)).toBe('clear'); // the circle moved one cell east: 13 + 5
  });

  it('the grid and the per-cell answers agree, and each grid is a fresh array', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    sw.create('fx.Scout', 1, 500, 500);
    sw.step(2);
    const a = w.vision.grid(1);
    expect([a.cellsX, a.cellsY, a.cellSize, a.cells.length]).toEqual([30, 30, 40, 900]);
    expect(a.cells[12 * 30 + 12]).toBe(0);
    expect(a.cells[0]).toBe(2);
    a.cells[0] = 0;
    expect(w.vision.grid(1).cells[0]).toBe(2);
    expect(w.vision.cell(1, -1, 0)).toBe('shrouded'); // off the map
    expect(w.vision.cell(1, 30, 0)).toBe('shrouded');
  });

  it('an object under construction looks with its bounding circle only (42.4 -> 2 cells), the full range once finished', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    const hq = w.create('fx.Hq', 1, { x: 400, y: 400, z: 0 }, 0, { underConstruction: true }); // box 30 x 30: bounding circle 42.43 -> radius 2; cell (10, 10)
    sw.step(2);
    expect(w.vision.cell(1, 12, 10)).toBe('clear'); // row 0 of radius 2 is -2..2
    expect(w.vision.cell(1, 13, 10)).toBe('shrouded');
    w.completeConstruction(hq, null);
    sw.step(1); // ShroudClearingRange 160 -> radius 4
    expect(w.vision.cell(1, 14, 10)).toBe('clear');
    expect(w.vision.cell(1, 15, 10)).toBe('shrouded');
  });

  it('is dropped when the object dies (the ground stays clear 150 ticks)', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    const scout = sw.create('fx.Scout', 1, 500, 500);
    sw.step(3);
    kill(sw, scout);
    sw.step(1);
    const died = w.tick;
    sw.step(150);
    expect(w.tick).toBe(died + 150);
    expect(w.vision.cell(1, 12, 12)).toBe('clear');
    sw.step(1);
    expect(w.vision.cell(1, 12, 12)).toBe('fogged');
  });

  it('is not made from inside a container (EA Object::look, containers that are not garrisons)', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    const scout = sw.create('fx.Scout', 1, 500, 500);
    sw.create('fx.Blind', 1, 1000, 1000);
    sw.step(2);
    scout.containedBy = 99999; // inside something
    sw.step(1);
    const inside = w.tick;
    sw.step(150);
    expect(w.tick).toBe(inside + 150);
    expect(w.vision.cell(1, 12, 12)).toBe('clear'); // the old look persists like any other
    sw.step(1);
    expect(w.vision.cell(1, 12, 12)).toBe('fogged'); // and nothing renewed it
  });
});

describe('allies', () => {
  const alliedWorld = (): SkirmishWorld => skirmishWorld({ players: THREE });

  it('share what they see; an enemy sees nothing (mutation 26)', () => {
    const sw = alliedWorld();
    sw.create('fx.Scout', 1, 500, 500);
    sw.step(2);
    expect(sw.world.vision.cell(1, 12, 12)).toBe('clear');
    expect(sw.world.vision.cell(3, 12, 12)).toBe('clear'); // player 3 is player 1's ally
    expect(sw.world.vision.cell(3, 17, 12)).toBe('clear'); // all the way out to the edge of the circle
    expect(sw.world.vision.cell(2, 12, 12)).toBe('shrouded');
  });

  it('see each other\'s objects regardless of the ground', () => {
    const sw = alliedWorld();
    const far = sw.create('fx.Blind', 1, 1100, 1100);
    sw.step(2);
    expect(sw.world.vision.sightOf(3, far)).toBe('visible');
    expect(sw.world.vision.sightOf(2, far)).toBe('hidden');
  });
});

describe('what a player sees of an object', () => {
  it('a mobile enemy is visible inside a clear cell and hidden outside, and hidden again once it is in the fog', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    const scout = sw.create('fx.Scout', 1, 500, 500);
    const near = sw.create('fx.Blind', 2, 620, 500); // 3 cells east, inside the circle
    const far = sw.create('fx.Blind', 2, 900, 500);
    sw.step(2);
    expect(w.vision.sightOf(1, near)).toBe('visible');
    expect(w.vision.isVisible(1, near)).toBe(true);
    expect(w.vision.sightOf(1, far)).toBe('hidden');
    expect(w.vision.sightOf(2, near)).toBe('visible'); // its own
    move(scout, 100, 100);
    sw.step(152); // the old ground has been fogged for a tick
    expect(w.vision.cell(1, cellOf(620), cellOf(500))).toBe('fogged');
    expect(w.vision.sightOf(1, near)).toBe('hidden'); // a unit in the fog is not drawn
    expect(w.vision.everSeen(1, near)).toBe(true);
    expect(w.vision.everSeen(1, far)).toBe(false);
  });

  it('an object that straddles a clear and a shrouded cell is visible (any footprint cell)', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    sw.create('fx.Scout', 1, 500, 500);
    const hq = sw.create('fx.Hq', 2, 700, 500); // box 60 wide: covers x 670..730, cells 16 and 17; cell (17, 12) is the circle's edge (dx 5), cell 18 is not
    sw.step(2);
    expect(w.vision.cell(1, 17, 12)).toBe('clear');
    expect(w.vision.sightOf(1, hq)).toBe('visible');
    const away = sw.create('fx.Hq', 2, 760, 500); // x 730..790: cells 18 and 19, both shrouded
    sw.step(1);
    expect(w.vision.sightOf(1, away)).toBe('hidden');
  });

  it('own objects and the neutral viewer always see', () => {
    const sw = skirmishWorld();
    const mine = sw.create('fx.Blind', 1, 100, 100);
    sw.step(1);
    expect(sw.world.vision.sightOf(1, mine)).toBe('visible');
    expect(sw.world.vision.sightOf(0, mine)).toBe('visible');
  });
});

describe('fogged structures leave ghosts', () => {
  function seenThenLeft(): { sw: SkirmishWorld; scout: SimObject; hq: SimObject } {
    const sw = skirmishWorld();
    const scout = sw.create('fx.Scout', 1, 500, 500);
    const hq = sw.create('fx.Hq', 2, 500, 560);
    sw.step(3);
    expect(sw.world.vision.sightOf(1, hq)).toBe('visible');
    expect(sw.world.vision.ghosts(1)).toEqual([]);
    move(scout, 1100, 500);
    sw.step(1);
    sw.step(151); // the look dropped on the first of these is undone on the 151st tick after
    return { sw, scout, hq };
  }

  it('a structure the player saw and no longer sees is fogged, with a ghost of how it stood', () => {
    const { sw, hq } = seenThenLeft();
    expect(sw.world.vision.sightOf(1, hq)).toBe('fogged');
    const ghosts = sw.world.vision.ghosts(1);
    expect(ghosts).toHaveLength(1);
    expect(ghosts[0]).toMatchObject({ id: hq.id, owner: 2, health: 1, pos: { x: 500, y: 560, z: 0 } });
    expect(ghosts[0]?.template.id).toBe('fx.Hq');
    expect(sw.world.vision.ghosts(2)).toEqual([]); // its owner does not need one
  });

  it('a structure the player never saw is hidden and leaves no ghost', () => {
    const sw = skirmishWorld();
    sw.create('fx.Scout', 1, 200, 200);
    const hq = sw.create('fx.Hq', 2, 1000, 1000);
    sw.step(300);
    expect(sw.world.vision.sightOf(1, hq)).toBe('hidden');
    expect(sw.world.vision.ghosts(1)).toEqual([]);
  });

  it('the ghost keeps the old picture while the structure is hurt or destroyed in the fog, and goes when the ground is seen again', () => {
    const { sw, scout, hq } = seenThenLeft();
    kill(sw, hq);
    sw.step(60); // dying, destroyed and removed while nobody watches
    expect(sw.world.get(hq.id)).toBeUndefined();
    expect(sw.world.vision.ghosts(1).map((g) => g.id)).toEqual([hq.id]);
    expect(sw.world.vision.ghosts(1)[0]?.health).toBe(1);
    move(scout, 500, 500);
    sw.step(1);
    expect(sw.world.vision.ghosts(1)).toEqual([]); // the viewer sees the rubble: the memory is gone
  });

  it('a structure seen again becomes visible and loses its ghost', () => {
    const { sw, scout, hq } = seenThenLeft();
    move(scout, 500, 500);
    sw.step(1);
    expect(sw.world.vision.sightOf(1, hq)).toBe('visible');
    expect(sw.world.vision.ghosts(1)).toEqual([]);
  });

  it('is in ascending id order', () => {
    const sw = skirmishWorld();
    const scout = sw.create('fx.Scout', 1, 500, 500);
    const a = sw.create('fx.Hq', 2, 500, 560);
    const b = sw.create('fx.Pillbox', 2, 440, 500);
    sw.step(3);
    move(scout, 1100, 500);
    sw.step(152);
    expect(sw.world.vision.ghosts(1).map((g) => g.id)).toEqual([a.id, b.id]);
  });
});

describe('reveal to all', () => {
  it('a ShroudRevealToAllRange look is for everyone but the owner and its allies: 90 units -> 3 cells', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    sw.create('fx.Beacon', 2, 820, 820); // cell (20, 20); no clearing range of its own
    sw.step(2);
    expect(w.vision.cell(1, 20, 20)).toBe('clear');
    expect(w.vision.cell(1, 23, 20)).toBe('clear');
    expect(w.vision.cell(1, 24, 20)).toBe('shrouded');
    expect(w.vision.cell(2, 20, 20)).toBe('shrouded'); // the owner gets nothing from it
  });
});

describe('revealAll', () => {
  it('non-permanent explores the whole map (fogged where nobody looks); permanent keeps every cell clear', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    sw.step(1);
    w.vision.revealAll(2, false);
    expect(w.vision.grid(2).cells.every((c) => c === 1)).toBe(true);
    w.vision.revealAll(2, true);
    expect(w.vision.grid(2).cells.every((c) => c === 0)).toBe(true);
    sw.step(300);
    expect(w.vision.cell(2, 3, 3)).toBe('clear');
    expect(w.vision.grid(1).cells.every((c) => c === 2)).toBe(true); // nobody else is affected
  });

  it('the debug.reveal command reveals for good', () => {
    const sw = skirmishWorld();
    sw.world.enqueue({ type: 'debug.reveal', player: 1, to: 1 });
    sw.step(1);
    expect(sw.world.vision.grid(1).cells.every((c) => c === 0)).toBe(true);
  });

  it('everything shows once the map is revealed', () => {
    const sw = skirmishWorld();
    const hidden = sw.create('fx.Blind', 2, 1100, 1100);
    sw.world.vision.revealAll(1, true);
    sw.step(1);
    expect(sw.world.vision.sightOf(1, hidden)).toBe('visible');
  });
});

describe('stealth', () => {
  it('a stealthed, undetected enemy is hidden from a player who has the ground clear; its allies still see it', () => {
    const sw = skirmishWorld({ players: THREE });
    const w = sw.world;
    sw.create('fx.Scout', 1, 500, 500);
    const ghoul = sw.create('fx.Phantom', 2, 560, 500); // innate stealth, delay 30 ticks
    sw.step(30);
    expect(w.vision.sightOf(1, ghoul)).toBe('visible'); // the 30th tick: not yet
    sw.step(1);
    expect(w.tick).toBe(31);
    expect(w.vision.sightOf(1, ghoul)).toBe('hidden'); // clear ground, but stealthed
    expect(w.vision.isVisible(1, ghoul)).toBe(false);
    expect(w.vision.sightOf(2, ghoul)).toBe('visible');
    expect(w.vision.sightOf(3, ghoul)).toBe('hidden'); // player 3 is not its ally
  });

  it('detected, or disguised, means visible again', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    sw.create('fx.Scout', 1, 500, 500);
    const ghoul = sw.create('fx.Phantom', 2, 560, 500);
    sw.step(40);
    expect(w.vision.sightOf(1, ghoul)).toBe('hidden');
    setStatus(ghoul, 'detected', true);
    expect(w.vision.sightOf(1, ghoul)).toBe('visible');
    setStatus(ghoul, 'detected', false);
    setStatus(ghoul, 'disguised', true);
    expect(w.vision.sightOf(1, ghoul)).toBe('visible');
  });

  it('a stealthed object does not reveal itself through ShroudRevealToAllRange', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    const b = sw.create('fx.Beacon', 2, 820, 820);
    sw.step(1);
    expect(w.vision.cell(1, 20, 20)).toBe('clear');
    setStatus(b, 'stealthed', true);
    sw.step(1);
    const dropped = w.tick;
    sw.step(150);
    expect(w.tick).toBe(dropped + 150);
    sw.step(1);
    expect(w.vision.cell(1, 20, 20)).toBe('fogged'); // the reveal look was undone and not redone
  });
});

describe('stealth component', () => {
  it('innate: stealthed after 30 quiet ticks, broken by a forbidden condition, back 30 ticks after it ends', () => {
    const sw = skirmishWorld();
    const w = sw.world;
    const ghoul = sw.create('fx.Phantom', 2, 560, 500);
    sw.step(30);
    expect(hasStatusNamed(ghoul, 'stealthed')).toBe(false);
    sw.step(1);
    expect(hasStatusNamed(ghoul, 'stealthed')).toBe(true);
    setCond(ghoul, 'moving', true);
    sw.step(1);
    expect(hasStatusNamed(ghoul, 'stealthed')).toBe(false); // moving is forbidden
    setCond(ghoul, 'moving', false);
    const clearedAt = w.tick + 1; // the next update sees no condition and restarts the delay
    sw.step(29);
    expect(hasStatusNamed(ghoul, 'stealthed')).toBe(false);
    sw.step(2);
    expect(w.tick).toBe(clearedAt + 30);
    expect(hasStatusNamed(ghoul, 'stealthed')).toBe(true);
  });

  it('not innate: inert, however long it waits', () => {
    const sw = skirmishWorld();
    const sleeper = sw.create('fx.Sleeper', 2, 560, 500);
    sw.step(200);
    expect(hasStatusNamed(sleeper, 'stealthed')).toBe(false);
  });
});

describe('the state hash', () => {
  const play = (): World => {
    const sw = skirmishWorld({ seed: 4 });
    const scout = sw.create('fx.Scout', 1, 500, 500);
    sw.create('fx.Hq', 2, 500, 560);
    sw.step(5);
    move(scout, 900, 900);
    sw.step(40);
    return sw.world;
  };

  it('is the same for the same play', () => {
    expect(play().hash()).toBe(play().hash());
  });

  it('changes when only the pending unlook queue differs', () => {
    const a = play();
    const sw = skirmishWorld({ seed: 4 });
    const scout = sw.create('fx.Scout', 1, 500, 500);
    sw.create('fx.Hq', 2, 500, 560);
    sw.step(5);
    move(scout, 900, 900);
    sw.step(39);
    expect(sw.world.hash()).not.toBe(a.hash()); // a tick apart: the tick and the queue differ
    // the vision bytes alone differ between "just relooked" and "persistence expired"
    const early = createHashWriter();
    a.vision.writeHash(early);
    const late = skirmishWorld({ seed: 4 });
    const s2 = late.create('fx.Scout', 1, 500, 500);
    late.create('fx.Hq', 2, 500, 560);
    late.step(5);
    move(s2, 900, 900);
    late.step(40 + 160);
    const after = createHashWriter();
    late.world.vision.writeHash(after);
    expect(after.digest()).not.toBe(early.digest());
  });

  it('a bare service (no world objects) writes its size and an empty state and does nothing in step', () => {
    const gameData = makeContent([]).gameData;
    const v = createVisionService({ map: flat(80, 60), gameData });
    expect(() => v.step()).not.toThrow();
    expect(v.cell(1, 0, 0)).toBe('shrouded');
    const w = makeWorld({ templates: [{ id: 't', components: [] }] });
    const o = w.create('t', 1, { x: 5, y: 5, z: 0 }, 0);
    expect(w.vision.sightOf(2, o)).toBe('hidden'); // no template here has a shroud range, so nothing is ever seen
  });
});

// helpers that read and write the object's bit sets by name
import { hasStatus, setCondition, setStatus as setStatusBit } from '../../src/core/status';

function hasStatusNamed(o: SimObject, name: string): boolean {
  return hasStatus(o.status, name);
}
function setStatus(o: SimObject, name: string, on: boolean): void {
  setStatusBit(o.status, name, on);
}
function setCond(o: SimObject, name: string, on: boolean): void {
  setCondition(o.conditions, name, on);
}
