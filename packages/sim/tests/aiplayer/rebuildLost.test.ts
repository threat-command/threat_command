// FI-6a: a 2050 faction that loses a production structure it needs saves for it and builds it again. Fixed layout on the real 2050 rules (tapGame.ts): an Argent base with a
// Foundry, one Mason, and an army team that wants a Warden at the Muster Point all the time. Credits arrive at one a tick (30 a second), the Muster Point can spend 250 every 6 s
// (42 a second), so without a hold the army eats every credit and the 1800 of a new Foundry is never there. That is what a three-way match showed: the Mason idle, $800 to $1,200
// in hand, the Foundry never rebuilt in 18000 ticks.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiDef } from '../../src';
import { act, cond, cmpOf, script, teamDef } from './harness';
import { ARGENT, game, type G } from './tapGame';

const FOUNDRY = 'u2050.Foundry';
const plan: Partial<SkirmishAiDef> = {
  buildList: [
    { template: 'u2050.CommandHub', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
    { template: FOUNDRY, pos: { x: 0, y: 130 }, angleDeg: 270, rebuilds: 0, initiallyBuilt: false, automatic: false },
  ],
  scripts: [
    script('Build Foundry', { when: [[cond('hasObjectCount', FOUNDRY, cmpOf('lt'), 1)]], then: [act('buildBuilding', FOUNDRY)] }),
    script('Army', { when: [[cond('always')]], then: [act('buildTeam', 'Army')] }),
  ],
  teams: [teamDef('Army', { units: [{ template: 'u2050.Warden', min: 4, max: 4 }], maxInstances: 6, autoReinforce: true, recruitable: false })],
};

/** An Argent base with a Foundry standing, the Foundry then destroyed; credits drip in. Returns the game and the tick the Foundry went. */
function lostFoundry(): { g: G; lostAt: number } {
  const g = game(ARGENT, plan);
  g.make('u2050.CommandHub', ARGENT, 1200, 1200);
  g.make('u2050.Depot', ARGENT, 1000, 1200);
  g.make('u2050.MusterPoint', ARGENT, 1400, 1200);
  g.make('u2050.FusionPlant', ARGENT, 1200, 1000);
  g.make('u2050.Mason', ARGENT, 1250, 1250);
  const foundry = g.make(FOUNDRY, ARGENT, 1200, 1330);
  g.world.players[ARGENT]!.money = 400;
  g.tick(5);
  foundry.slots.body?.kill();
  return { g, lostAt: g.world.tick };
}
const drip = (g: G, ticks: number): void => { for (let i = 0; i < ticks; i++) { g.world.players[ARGENT]!.money += 1; g.tick(1); } };
const foundries = (g: G): number => [...g.world.objects()].filter((o) => o.owner === ARGENT && o.template.id === FOUNDRY && (o.slots.body?.health ?? 0) > 0).length;

describe('a lost Foundry is saved for and built again', () => {
  it('Argent has a Foundry again within 3000 ticks of losing it (the 900-tick rebuild delay, 1800 credits at 30 a second, the build), and the army trains again after it', () => {
    const { g, lostAt } = lostFoundry();
    expect(foundries(g)).toBe(0); // the Foundry is gone
    let back = -1;
    for (let i = 0; i < 3000 && back < 0; i++) { drip(g, 1); if (foundries(g) > 0) back = g.world.tick - lostAt; }
    expect(back).toBeGreaterThan(900); // not before the rebuild delay
    expect(back).toBeLessThan(3000);
    expect(g.issued.filter((c) => c.type === 'build' && c.template === FOUNDRY).length).toBe(1);
    const trained = (): number => g.issued.filter((c) => c.type === 'train' && c.template === 'u2050.Warden').length;
    const before = trained();
    drip(g, 600);
    expect(trained()).toBeGreaterThan(before); // the hold ended with the build: the army is not starved for good
  });

  it('control: with the hold off the same layout has no Foundry after 6000 ticks, no build ordered, the credits spent on the army', () => {
    const { g } = lostFoundry();
    g.ai.base.holdsBack = () => false; // the mutation: the planner saves nothing
    drip(g, 6000);
    expect(foundries(g)).toBe(0);
    expect(g.issued.some((c) => c.type === 'build' && c.template === FOUNDRY)).toBe(false);
  });

  it('the hold draws no random numbers: the same game with the hold off draws the same number of times up to the moment the hold opens', () => {
    const a = lostFoundry();
    const b = lostFoundry();
    b.g.ai.base.holdsBack = () => false;
    drip(a.g, 950); // the hold opens at the first planner pass after the delay, tick 906 or so
    drip(b.g, 950);
    expect(a.g.draws()).toBe(b.g.draws());
  });

  it('the 2050 base records the loss on the entry and opens the hold', () => {
    const { g } = lostFoundry();
    drip(g, 1100);
    expect(g.ai.base.savingUntil).toBeGreaterThan(0); // the 2050 base is saving
    expect(g.ai.base.entries.find((e) => e.template === FOUNDRY)?.lost).toBe(true);
  });
});
