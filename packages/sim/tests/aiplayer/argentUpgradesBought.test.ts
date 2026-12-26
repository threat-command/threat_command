// The computer buys the two Argent upgrades its units are for (docs/plans/2050-go-forward.md, Argent track): Ablative Airframes once any combat aircraft flies, and Swarm Expansion once a Conductor
// stands, at the price in hand (850 plus a margin), not three times the price. The AI is the real one, with each general's compiled plan (the `skirmishAi` of the committed 2050 rules), driven one tick at a
// time as the controller drives it. The first assertion of each case is that the plan asked for the upgrade; the controls own nothing the upgrade is for, or have too little money.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx } from '../../src';
import { aiPlanKey, createReadonlyView } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const FACTION = 'u2050.FactionArgent';
const ABLATIVE = 'u2050.Upgrade_AblativeAirframes';
const SWARM = 'u2050.Upgrade_SwarmExpansion';
const LOGISTICS = 'u2050.Upgrade_LogisticsAI';
/** The upgrade (850) and what the plan keeps back beyond it. */
const MONEY = 1300;
const SECONDS = 30 * 30;

/** The general (a key of the Argent faction's generals: Skyward, Hardlight, Netrunner) or '' for Standard. */
function game(general: string, units: readonly string[]) {
  const w = u2050World(1);
  const gid = general === '' ? undefined : `u2050.Upgrade_General${general}`;
  const me = w.world.players[ME]!;
  if (gid !== undefined) me.upgrades.add(gid);
  const plan = w.world.content.skirmishAi.get(aiPlanKey(FACTION, gid));
  if (plan === undefined) throw new Error(`no plan for ${general || 'Standard'}`);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', plan);
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  w.make('u2050.CommandHub', ME, 300, 1000);
  ['u2050.MusterPoint', 'u2050.FlightDeck', 'u2050.OpsCenter'].forEach((s, i) => w.make(s, ME, 300, 1200 + 150 * i));
  units.forEach((u, i) => w.make(u, ME, 700 + 40 * i, 1200));
  w.make('u2050.CommandHub', FOE, 2000, 1000);
  me.upgrades.add(LOGISTICS); // the plan buys the upgrades in its order: Logistics AI first
  me.money = MONEY;
  ai.rules.setCounter('_ESCALATION', 40); // well past the 28 the two upgrades wait for
  const tick = (n: number): void => {
    for (let i = 0; i < n; i++) {
      w.run(1);
      me.money = MONEY; // the plan's gifts and other buying do not decide this test: the money in hand is, held at 1,300 before every AI turn
      ai.update(ctx());
    }
  };
  const asked = (id: string): boolean => issued.some((c) => c.type === 'upgrade' && (c as { upgrade?: string }).upgrade === id);
  return { ...w, ai, issued, tick, asked, me };
}

describe('Ablative Airframes: bought once any combat aircraft stands', () => {
  it.each([
    ['Standard', '', 'u2050.Comet'],
    ['Skyward', 'Skyward', 'u2050.Comet'],
    ['Netrunner', 'Netrunner', 'u2050.Comet'],
    ['Hardlight', 'Hardlight', 'u2050.Mantis'],
    ['Standard with a Stratos only', '', 'u2050.Stratos'],
  ])('%s: with a %s in the air and 1,300 in hand the plan researches it', (_name, general, unit) => {
    const g = game(general, [unit]);
    g.tick(SECONDS);
    expect(g.asked(ABLATIVE)).toBe(true);
  });

  it('control: with no aircraft the plan does not research it', () => {
    const g = game('Netrunner', ['u2050.Lancer', 'u2050.Conductor']);
    g.tick(SECONDS);
    expect(g.asked(ABLATIVE)).toBe(false);
  });

  it('control: a Ferry is an aircraft but not a combat aircraft: it does not open the purchase', () => {
    const g = game('', ['u2050.Ferry']);
    g.tick(SECONDS);
    expect(g.asked(ABLATIVE)).toBe(false);
  });
});

describe('Swarm Expansion: bought once a Conductor stands', () => {
  it.each([
    ['Standard', ''],
    ['Skyward', 'Skyward'],
    ['Hardlight', 'Hardlight'],
    ['Netrunner', 'Netrunner'],
  ])('%s: with a Conductor and 1,300 in hand the plan researches it', (_name, general) => {
    const g = game(general, ['u2050.Conductor']);
    g.tick(SECONDS);
    expect(g.asked(SWARM)).toBe(true);
  });

  it('control: with no Conductor the plan does not research it', () => {
    const g = game('Netrunner', ['u2050.Lancer', 'u2050.Comet']);
    g.tick(SECONDS);
    expect(g.asked(SWARM)).toBe(false);
  });
});
