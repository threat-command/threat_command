// A 2050 builder is not sent to a work point its own body does not fit on. The zones call a narrow dead end between two buildings reachable, so EA's `findGoodBuildOrRepairPosition` picks a spot
// in it; the pathfinder moves the goal out of it to the nearest cell the builder fits on, which is far from the site, the builder stops there short of the site, and the dozer's primary
// machine picks the same spot again for the rest of the match (the Kiln's Rigger beside a larger Airstrip, 2026-12-14). Zero Hour builders keep EA's pick.

import { describe, expect, it } from 'vitest';
import type { RulesetInput, SimEvent, SimObject, World } from '../../src';
import { compileContent, createSim, flat, realParts } from '../../src';
import { baseRuleset } from '../fixtures/base';
import { extendWithB } from '../fixtures/baseB';

const DOZER = 'fx.BDozer';

/** The B fixture world with the builder's template named as given (the rule is the 2050 content's: `u2050.` templates). */
function world(dozerId: string) {
  const text = JSON.stringify(extendWithB(baseRuleset())).split(DOZER).join(dozerId);
  const content = compileContent(JSON.parse(text) as RulesetInput);
  const map = flat(120, 80, 0);
  const parts = realParts(map, content);
  const w = createSim({
    seed: 7,
    content: parts.content ?? content,
    map,
    players: [
      { index: 1, faction: 'fx.FactionUsa', color: 1, money: 10000, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'fx.FactionChina', color: 2, money: 10000, relations: [{ with: 1, relation: 'enemies' }] },
    ],
    factories: parts.factories,
    services: parts.services,
    debugCommands: true,
  });
  parts.bind?.(w);
  for (const p of [1, 2]) w.vision.revealAll(p, true);
  const place = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = w.create(template, owner, { x, y, z: 0 }, 0);
    w.buildComplete(o);
    return o;
  };
  return { w, place };
}

/**
 * The site is a Supply Center (104 by 94) at (600, 400). Two walls of three Power Plants, each two plants thick, run south from its south face with 20 units between them, so the dead end
 * they make is 20 wide and 150 deep with its only mouth at y = 197: its cells are zone-connected to the open ground, but a builder three cells wide fits nowhere in it. Four more plants
 * close the site's west and east faces. Only its north face is open ground, 100 units and more from the end of the dead end, which is as far from the builder's reach as the Kiln's Airstrip
 * made it.
 */
const SITE = { x: 600, y: 400 };
const SITE_TEMPLATE = 'fx.BChinaCenter';
/** The channel between the walls and the site: x 590 to 610, y 183 to 353. */
const inDeadEnd = (p: { x: number; y: number }): boolean => p.x >= 590 && p.x <= 610 && p.y >= 183 && p.y <= 353;

function setup(dozerId: string) {
  const { w, place } = world(dozerId);
  place('fx.PowerPlant', 1, 100, 100);
  for (const y of [308, 258, 208]) {
    for (const x of [515, 565, 635, 685]) place('fx.PowerPlant', 2, x, y);
  }
  for (const y of [378, 428]) {
    place('fx.PowerPlant', 2, 503, y); // west face of the site, 20 units off
    place('fx.PowerPlant', 2, 697, y); // east face
  }
  w.step(); // the walls are in the pathfinder's grid before the order is given
  const dozer = place(dozerId, 1, SITE.x, SITE.y - 240);
  w.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: SITE_TEMPLATE, pos: SITE, yaw: 0 });
  return { w, dozer };
}

const siteOf = (w: World): SimObject | undefined => w.objects().find((o) => o.template.id === SITE_TEMPLATE);

/** Where the builder was first sent: the point it was ordered to drive to once the order reached it. */
function workPointOf(dozerId: string): { x: number; y: number } {
  const { w, dozer } = setup(dozerId);
  const events: SimEvent[] = [];
  for (let t = 0; t < 5; t++) events.push(...w.step().events);
  expect(siteOf(w), JSON.stringify(events.filter((e) => e.type === 'commandRejected'))).toBeDefined(); // the order was accepted
  const goal = dozer.slots.ai?.goal();
  if (goal?.kind !== 'move') throw new Error(`the builder was not sent anywhere: ${JSON.stringify(goal)}`);
  return goal.to;
}

/** Ticks until the site shows any construction (a finished one reads -1), or -1 when it shows none in `ticks` ticks. */
function ticksToBegin(dozerId: string, ticks: number): number {
  const { w } = setup(dozerId);
  for (let t = 0; t < ticks; t++) {
    w.step();
    const site = siteOf(w);
    if (site !== undefined && site.constructionPercent !== 0) return t;
  }
  expect(siteOf(w)).toBeDefined(); // the order was accepted: a site that never existed would also show no progress
  return -1;
}

describe('a builder beside a dead end too narrow for it', () => {
  it('a 2050 builder is sent to a work point outside the dead end, where it can get close to the site', () => {
    const at = workPointOf('u2050.BDozer');
    expect(inDeadEnd(at), `work point (${at.x}, ${at.y})`).toBe(false);
  });

  it('a 2050 builder starts the building', () => {
    expect(ticksToBegin('u2050.BDozer', 1200)).toBeGreaterThan(0);
  });

  it('a Zero Hour builder keeps EA\'s pick, the dead end (their recorded games depend on it), and never starts', () => {
    const at = workPointOf(DOZER);
    expect(inDeadEnd(at), `work point (${at.x}, ${at.y})`).toBe(true);
    expect(ticksToBegin(DOZER, 1200)).toBe(-1);
  });
});
