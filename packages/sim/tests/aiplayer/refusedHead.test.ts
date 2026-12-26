// A priority build the sim refuses for a reason waiting does not clear (a structure limited to one that the AI already owns, a template the rules refuse outright) must not stay at the head
// of the build list: every priority entry and every rebuild behind it would wait with it. Fixed layout on the real 2050 rules (tapGame.ts): an Argent base with its Command Hub, a Mason and plenty of money.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiDef } from '../../src';
import { act, cond, cmpOf, script } from './harness';
import { ARGENT, game, type G } from './tapGame';

const HUB = 'u2050.CommandHub'; // maxSimultaneousOfType 1 in the 2050 rules
const LANCE = 'u2050.OrbitalLance';
const FOUNDRY = 'u2050.Foundry';
const plan = (asks: string[]): Partial<SkirmishAiDef> => ({
  buildList: [
    { template: HUB, pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false },
    { template: FOUNDRY, pos: { x: 0, y: 130 }, angleDeg: 270, rebuilds: 0, initiallyBuilt: false, automatic: false },
  ],
  // the asks come first, so the refused one is marked first and heads the list; the Foundry is asked for after it
  scripts: [
    ...asks.map((t, i) => script(`Ask ${i}`, { when: [[cond('always')]], then: [act('buildBuilding', t)] })),
    script('Build Foundry', { when: [[cond('hasObjectCount', FOUNDRY, cmpOf('lt'), 1)]], then: [act('buildBuilding', FOUNDRY)] }),
  ],
  teams: [],
});

/** An Argent base with the Command Hub it is allowed (one), a Mason, and money. */
function base(asks: string[], edit?: (g: G) => void): G {
  const g = game(ARGENT, plan(asks));
  g.make(HUB, ARGENT, 1200, 1200);
  g.make('u2050.FusionPlant', ARGENT, 1200, 1000);
  g.make('u2050.Depot', ARGENT, 1000, 1200); // the Foundry's prerequisites
  g.make('u2050.MusterPoint', ARGENT, 1400, 1200);
  g.make('u2050.Mason', ARGENT, 1250, 1250);
  g.world.players[ARGENT]!.money = 50000;
  edit?.(g);
  return g;
}
const builds = (g: G, template: string): number => g.issued.filter((c) => c.type === 'build' && c.template === template).length;
const entriesOf = (g: G, template: string): number => g.ai.base.entries.filter((e) => e.template === template).length;

describe('a refused priority build does not block the list behind it', () => {
  it('control: with nothing refused ahead of it the Foundry is built in this layout', () => {
    const g = base([]);
    g.tick(1200);
    expect(builds(g, FOUNDRY)).toBe(1);
  });

  it('a second Command Hub (limited to one, one owned) is passed over: the Foundry asked for after it is built, and the Hub is not queued again each pass', () => {
    const g = base([HUB]);
    g.tick(1200);
    expect(builds(g, HUB)).toBe(0); // the sim refuses it (maxSimultaneous)
    expect(builds(g, FOUNDRY)).toBe(1);
    expect(entriesOf(g, HUB)).toBeLessThanOrEqual(2); // the listed entry and at most one added
  });

  it('a template the rules refuse outright (not buildable at all) is passed over the same way', () => {
    const g = base([LANCE], (x) => { (x.world.content.template(LANCE) as { buildable: string }).buildable = 'no'; });
    g.tick(1200);
    expect(builds(g, LANCE)).toBe(0);
    expect(builds(g, FOUNDRY)).toBe(1);
    expect(entriesOf(g, LANCE)).toBe(1); // asked for every pass, added once
  });
});
