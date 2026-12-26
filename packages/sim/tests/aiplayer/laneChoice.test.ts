// O10c of the 2050 objectives AI (behaviours/index.ts `approachLabel`, `teamMoveToApproachPath`; doctrine/objectives.ts `leastExposedLane`, `stagingWaypoint`): a wave is sent down the approach path
// the capturable structures' guns reach least, and gathers outside their reach. The AI is the real one, on a 3000 x 3000 map with hand-placed approach paths (labels as the generator writes them:
// `Center2`, `Flank2`, `Backdoor2` for the enemy whose start is `player2start`). Each case fails on the code before this slice (marked "base").
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, MapWaypoint, ObjectView, SimObject } from '../../src';
import { createReadonlyView, flat } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { teamFollowApproachPath, teamMoveToApproachPath } from '../../src/aiplayer/behaviours';
import { exposedLength, hostileGunDiscs, LANE_MEMO_TICKS } from '../../src/aiplayer/doctrine/objectives';
import { GUN_MARGIN } from '../../src/aiplayer/doctrine/taps';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const CANNON = 'u2050.obj.MisfireCannon';

type Pt = [number, number];
const wp = (name: string, label: string, p: Pt, next?: string): MapWaypoint => ({ name, pos: { x: p[0], y: p[1], z: 0 }, labels: [label], ...(next === undefined ? {} : { links: [next] }) });
/** One approach path: its points in walking order, named `<label>.0`, `<label>.1`, ... and linked in that order. */
const lane = (label: string, ...pts: Pt[]): MapWaypoint[] => pts.map((p, i) => wp(`${label}.${i}`, label, p, i + 1 < pts.length ? `${label}.${i + 1}` : undefined));
const starts: MapWaypoint[] = [{ name: 'Player1Start', pos: { x: 300, y: 300, z: 0 } }, { name: 'Player2Start', pos: { x: 2700, y: 2700, z: 0 } }];

/** Argent (the AI) at (300, 300) with one Warden in a team; Kiln has a structure at its start, so Kiln is the enemy whose paths are `*2`. */
function game(paths: MapWaypoint[]) {
  const w = u2050World(5, undefined, 300, undefined, undefined, (size) => flat(size, size, 0, { waypoints: [...starts, ...paths] }));
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ARGENT, 'normal', def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: 'u2050.Warden', min: 1, max: 8 }] })] }));
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  w.make('u2050.OpsCenter', KILN, 2700, 2700);
  const unit = w.make('u2050.Warden', ARGENT, 300, 300);
  const inst = ai.teams.createInstance(0, true);
  ai.teams.join(inst, unit.id);
  /** The team stands at `p` (the sim is not run: the order reads positions). */
  const stand = (p: Pt): void => { unit.pos.x = p[0]; unit.pos.y = p[1]; };
  const lastOf = <T extends Command['type']>(type: T): Extract<Command, { type: T }> | undefined => [...issued].reverse().find((c): c is Extract<Command, { type: T }> => c.type === type);
  const follow = (label: string): string | undefined => { issued.length = 0; teamFollowApproachPath(ai, inst, label, false); return lastOf('followPath')?.path; };
  const move = (label: string): { x: number; y: number } | undefined => { issued.length = 0; teamMoveToApproachPath(ai, inst, label, false); return lastOf('move')?.to; };
  /** Two ticks of the world and an AI update, so the AI reads the world as it is now (what it knows of the guns is cached per tick). */
  const settle = (): void => {
    w.run(2);
    ai.update(ctx());
  };
  settle();
  return { ...w, ai, inst, stand, follow, move, settle, view: (o: SimObject) => o as unknown as ObjectView };
}

/** The three lanes to the enemy: the centre one runs through the cannon at (1500, 1500), the backdoor one clips its ring, the flank one keeps far outside it. */
const LANES = [
  ...lane('Center2', [900, 900], [1500, 1500], [2100, 2100], [2600, 2600]),
  ...lane('Backdoor2', [900, 1000], [1500, 1050], [2600, 1100], [2650, 2600]),
  ...lane('Flank2', [300, 1000], [300, 2400], [1000, 2800], [2600, 2750]),
];

describe('exposedLength: how much of a path lies inside the guns\' discs', () => {
  it('counts a chord once, however many discs cover it, and nothing for a path that misses', () => {
    const disc = { x: 100, y: 0, r: 50 };
    expect(exposedLength([{ x: 0, y: 0 }, { x: 200, y: 0 }], [disc])).toBeCloseTo(100, 6);
    expect(exposedLength([{ x: 0, y: 0 }, { x: 200, y: 0 }], [disc, { x: 110, y: 0, r: 50 }])).toBeCloseTo(110, 6);
    expect(exposedLength([{ x: 0, y: 100 }, { x: 200, y: 100 }], [disc])).toBe(0);
    expect(exposedLength([{ x: 90, y: 0 }, { x: 110, y: 0 }, { x: 110, y: 10 }], [disc])).toBeCloseTo(30, 6);
    expect(exposedLength([{ x: 5, y: 5 }], [disc])).toBe(0);
  });
});

describe('the lane a wave takes (the script names Center)', () => {
  it('base: the lane with the least path inside the unheld cannon\'s reach wins, for the stage and for the march', () => {
    const g = game(LANES);
    g.make(CANNON, 0, 1500, 1500);
    g.settle();
    expect(hostileGunDiscs(g.ai, GUN_MARGIN)).toHaveLength(1);
    expect(g.follow('Center')).toBe('Flank2');
    expect(g.move('Center')).toEqual({ x: 300, y: 1000 });
  });

  it('base: with no flank lane, the backdoor lane that only clips the ring beats the one through the cannon', () => {
    const g = game(LANES.filter((p) => !(p.labels as string[]).includes('Flank2')));
    g.make(CANNON, 0, 1500, 1500);
    g.settle();
    expect(g.follow('Center')).toBe('Backdoor2');
  });

  it('a tie keeps the label the script named: two lanes through the same disc by the same length', () => {
    const g = game([...lane('Center2', [900, 1500], [2100, 1500]), ...lane('Flank2', [1500, 900], [1500, 2100])]);
    g.make(CANNON, 0, 1500, 1500);
    g.settle();
    expect(g.follow('Center')).toBe('Center2');
    expect(g.follow('Flank')).toBe('Flank2');
  });

  it('a lane with only a little less path inside the reach is no reason to leave the script\'s: 150 units or more are', () => {
    const near = game([...lane('Center2', [900, 1500], [2100, 1500]), ...lane('Flank2', [900, 1700], [2100, 1700])]); // a chord 80 shorter
    near.make(CANNON, 0, 1500, 1500);
    near.settle();
    expect(near.follow('Center')).toBe('Center2');
    const far = game([...lane('Center2', [900, 1500], [2100, 1500]), ...lane('Flank2', [900, 1900], [2100, 1900])]); // a chord 340 shorter
    far.make(CANNON, 0, 1500, 1500);
    far.settle();
    expect(far.follow('Center')).toBe('Flank2');
  });

  it('a map with no gun on it, or whose structure the AI holds, keeps the script\'s lane, and so does one with no structure at all', () => {
    const none = game(LANES);
    expect(none.follow('Center')).toBe('Center2');
    expect(none.move('Center')).toEqual({ x: 900, y: 900 });
    const mine = game(LANES);
    mine.make(CANNON, ARGENT, 1500, 1500);
    mine.settle();
    expect(mine.follow('Center')).toBe('Center2');
  });

  it('the lane follows the guns of now once the wave is over: when the AI holds the cannon, a new wave takes the lane the script named', () => {
    const g = game(LANES);
    const cannon = g.make(CANNON, 0, 1500, 1500);
    g.settle();
    expect(g.follow('Center')).toBe('Flank2');
    g.world.changeOwner(cannon, ARGENT, 'capture');
    g.run(LANE_MEMO_TICKS + 30);
    g.settle();
    expect(g.follow('Center')).toBe('Center2');
  });

  it('base: a wave keeps its lane when a structure changes hands in the middle of the march: the follow after the move, wherever the team has got to, is on the lane the move chose', () => {
    const g = game(LANES);
    const cannon = g.make(CANNON, 0, 1500, 1500);
    g.settle();
    const to = g.move('Center') as { x: number; y: number };
    expect(to).toEqual({ x: 300, y: 1000 });
    // two more unheld cannons appear on the flank lane, and the first is taken by the enemy: the flank lane is now the most exposed one and the backdoor lane the least
    g.make(CANNON, 0, 300, 1700);
    g.make(CANNON, 0, 300, 2300);
    g.world.changeOwner(cannon, KILN, 'capture');
    g.settle();
    // the team is still on its way to the staging point, and then at it: both orders stay on the flank lane
    g.stand([300, 600]);
    expect(g.follow('Center')).toBe('Flank2');
    g.stand([to.x, to.y]);
    expect(g.follow('Center')).toBe('Flank2');
    expect(g.move('Center')).toEqual({ x: 300, y: 1000 });
    // a wave that has not been ordered for five minutes chooses again, from where it stands, and now takes the backdoor lane
    g.run(LANE_MEMO_TICKS + 30);
    g.settle();
    g.stand([300, 300]);
    expect(g.follow('Center')).toBe('Backdoor2');
  });
});

describe('the staging point of a wave', () => {
  const LINE = lane('Center2', [1500, 700], [1500, 1500], [1500, 2300], [2600, 2600]);

  it('base: a staging waypoint inside a gun\'s reach is replaced by the nearest one outside every reach', () => {
    const g = game(LINE);
    g.make(CANNON, 0, 1500, 1500);
    g.settle();
    g.stand([1500, 1300]); // nearest waypoint (1500, 1500) is the cannon's own spot
    expect(g.move('Center')).toEqual({ x: 1500, y: 700 });
  });

  it('a staging waypoint that is already outside every reach is kept, and so is the nearest one when the cannon is the AI\'s own', () => {
    const g = game(LINE);
    g.make(CANNON, 0, 1500, 1500);
    g.settle();
    g.stand([1500, 800]);
    expect(g.move('Center')).toEqual({ x: 1500, y: 700 });
    const mine = game(LINE);
    mine.make(CANNON, ARGENT, 1500, 1500);
    mine.settle();
    mine.stand([1500, 1300]);
    expect(mine.move('Center')).toEqual({ x: 1500, y: 1500 });
  });

  it('when every waypoint of the lane is inside a reach there is nowhere better: the nearest one, as before', () => {
    const g = game(lane('Center2', [1500, 1300], [1500, 1500], [1500, 1700]));
    g.make(CANNON, 0, 1500, 1500);
    g.settle();
    g.stand([1500, 1400]);
    expect(g.move('Center')).toEqual({ x: 1500, y: 1300 });
  });
});
