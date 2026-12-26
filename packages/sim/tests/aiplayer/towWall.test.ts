// The Fray wreck wall (FI-5g piece G4, docs/plans/2050-faction-identity.md section 6, .scratch/fi5g-architect.md section 2d and table (e) "Tow"). Fixed layouts on the real 2050 rules, with
// the real Fray AI driven as the controller drives it (tapGame.ts). The Defensive case: a headquarters, two Tinkers and six wrecks 300 to 500 from the headquarters. The Aggressive
// control is the same layout without the grant.
import { describe, expect, it } from 'vitest';
import type { SimObject, Surface } from '../../src';
import { TOW_GATE, TOW_WING } from '../../src/aiplayer/doctrine/tow';
import { pathfinderOf } from '../../src/construction/queries';
import { wreckOf } from '../../src/scrap';
import { ARGENT, game, type G } from './tapGame';

const FRAY = 3;
const KILN = 2;
const DEFENSIVE = 'u2050.Upgrade_GeneralGhostCell';
const HQ = { x: 300, y: 1200 };
const MAP_CENTRE = { x: 1200, y: 1200 };
/** Six Ram wrecks, each 300 to 500 from the headquarters. */
const WRECKS: readonly (readonly [number, number])[] = [[600, 1200], [620, 1300], [640, 1100], [560, 1420], [520, 950], [700, 1350]];
const TICKS_2700 = 2700;
/** Wrecks rot after 90 to 120 s (2026-11-13; 180 to 240 before), and a set-down wreck keeps the time it had left, so the wall peaks near tick 1800 (3 standing) and is gone by 2700. */
const TICKS_WALL = 1800;

/** The Fray base: a Hideout (the headquarters), a Chop Shop, two Tinkers, the wrecks; the enemy headquarters (an Argent Command Hub) due east at 2000. */
function fray(defensive: boolean): G {
  const g = game(FRAY);
  const fray = g.world.players[FRAY];
  if (fray === undefined) throw new Error('no Fray player');
  fray.type = 'computer'; // an idle computer Tinker may take a wreck by itself: the wall must hold against it (scrap/index.ts)
  if (defensive) fray.upgrades.add(DEFENSIVE);
  g.make('u2050.Hideout', FRAY, HQ.x, HQ.y);
  g.make('u2050.ChopShop', FRAY, 300, 1400);
  g.make('u2050.CommandHub', ARGENT, 2000, 1200);
  g.make('u2050.Tinker', FRAY, 340, 1150);
  g.make('u2050.Tinker', FRAY, 340, 1250);
  for (const [x, y] of WRECKS) g.make('u2050.Ram', KILN, x, y).slots.body?.kill();
  g.tick(2); // the deaths take effect: each Ram is a wreck where it fell
  return g;
}

/** Offsets of a point from the line's centre: `along` the axis toward the enemy, `across` the line. */
const along = (g: G, o: SimObject): number => {
  const l = g.ai.doctrine.abilities.line;
  return l === null ? Number.NaN : (o.pos.x - l.c.x) * l.u.x + (o.pos.y - l.c.y) * l.u.y;
};
const across = (g: G, o: SimObject): number => {
  const l = g.ai.doctrine.abilities.line;
  return l === null ? Number.NaN : (o.pos.x - l.c.x) * l.p.x + (o.pos.y - l.c.y) * l.p.y;
};
const wrecks = (g: G): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
/** The wreck the Fray set down (its own Tinkers' wall): standing, not towed, within the line's band. */
const wallWrecks = (g: G): SimObject[] =>
  wrecks(g).filter((w) => {
    const b = wreckOf(w);
    return b !== undefined && b.setDownBy === FRAY && b.towedBy === 0 && Math.abs(along(g, w)) <= 40 && Math.abs(across(g, w)) <= 200;
  });

describe('the Fray wreck wall (FI-5g G4): a Defensive Fray lays its line of wrecks across the approach', () => {
  it('by tick 1800 at least three wrecks are set down on the line, with the gate in the middle open, and the Chop Shop still reaches the map centre', () => {
    const g = fray(true);
    g.tick(TICKS_WALL);
    expect(g.issued.some((c) => c.type === 'towWreck')).toBe(true); // the sign: a Tinker was sent to a wreck
    const wall = wallWrecks(g);
    expect(wall.length).toBeGreaterThanOrEqual(3);
    const l = g.ai.doctrine.abilities.line;
    expect(l).not.toBeNull();
    expect(l?.count.left ?? 0).toBeLessThanOrEqual(TOW_WING);
    expect(l?.count.right ?? 0).toBeLessThanOrEqual(TOW_WING);
    for (const w of wall) expect(Math.abs(across(g, w))).toBeGreaterThanOrEqual(TOW_GATE / 2); // nothing in the gate
    const ground: Surface[] = ['ground'];
    const chop = g.world.objects().find((o) => o.template.id === 'u2050.ChopShop') as SimObject;
    expect(pathfinderOf(g.world)?.reachable(chop.pos, MAP_CENTRE, ground)).toBe(true);
  });

  it('the Aggressive control: the same layout without the grant lays no line, sends no Tinker to a wreck, and sets down no wreck', () => {
    const g = fray(false);
    g.tick(TICKS_2700);
    expect(g.ai.doctrine.abilities.line).toBeNull();
    expect(g.ai.doctrine.abilities.tow).toBeNull();
    expect(g.issued.some((c) => c.type === 'towWreck')).toBe(false);
    expect(wallWrecks(g).length).toBe(0);
  });
});
