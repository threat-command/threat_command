// Weighted targets (2050 only, docs/components/skirmish-ai.md "Weighted targets"). Each enemy gets a weight at match start; every attack wave (a team's first order at an enemy)
// and every Comet line run draws its enemy by those weights, so the attacks spread over the enemies instead of always going to the nearest. These tests fail on the nearest-enemy rule:
// `waveTarget` and `airTarget` did not exist, and the Comet took the most valuable cluster anywhere.
import { describe, expect, it } from 'vitest';
import type { AiScriptDef, Command, ControllerCtx, PlayerSetup, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { createRng } from '../../src/math/rng';
import { AiPlayer } from '../../src/aiplayer';
import type { TeamInstance } from '../../src/aiplayer/state';
import { act, cond, def, script, teamDef } from './harness';
import { aiWorld } from './helpers';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const POWER = 'u2050.Ability_CometLineRun';

const FOUR: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }, { with: 4, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }, { with: 4, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000, relations: [{ with: 4, relation: 'enemies' }] },
  { index: 4, faction: 'u2050.FactionArgent', color: 4, money: 100000 },
];
const TWO: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000 },
];

/**
 * The AI (Argent, player 1) driven one tick at a time, with a seeded controller stream (the match's own draws). Enemies 2 and 3 each have a Foundry and a Sabre (fit: units and a
 * build facility); enemy 4 (in the four-player game) has a Foundry only, so it is crippled. The AI's own rolls are made on the first tick.
 */
function game(seed = 1, players: PlayerSetup[] = FOUR, scripts: AiScriptDef[] = []) {
  const w = u2050World(seed, undefined, 300, undefined, players);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad')], scripts }), ['abilities']));
  const rng = createRng(seed);
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c: Command) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      w.run(1);
      ai.update(ctx());
    }
  };
  return { ...w, ai, tick, issued };
}

/** A Foundry for each enemy, and a Sabre for each of `withUnits` (an enemy with no unit is crippled). */
function fitEnemies(g: ReturnType<typeof game>, enemies: number[], withUnits: number[] = enemies): void {
  for (const p of enemies) {
    const y = p === 3 ? 1600 : 1000;
    const x = p === 4 ? 1600 : 1000;
    g.make('u2050.Foundry', p, x, y + 400);
    if (withUnits.includes(p)) g.make('u2050.Sabre', p, x + 500, y + 200);
  }
}

/** `n` real team instances of the AI's one prototype, each drawn once: the waves. */
function waves(g: ReturnType<typeof game>, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = g.ai.teams.createInstance(0, true);
    out.push(g.ai.enemy.waveTarget(t) as number);
  }
  return out;
}
const shares = (xs: number[]): Map<number, number> => {
  const m = new Map<number, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1 / xs.length);
  return m;
};

describe('2050 weighted targets: each wave draws its enemy by weight', () => {
  it('spreads the waves over every fit enemy, not only the nearest', () => {
    const g = game(1);
    fitEnemies(g, [2, 3, 4]);
    g.tick(1);
    const s = shares(waves(g, 300));
    expect(s.size, 'all three enemies are drawn').toBe(3);
    expect(s.get(2) ?? 0, 'enemy 2 is hit').toBeGreaterThan(0);
    expect(s.get(3) ?? 0, 'enemy 3 is hit').toBeGreaterThan(0);
    expect(Math.max(...s.values()), 'no enemy takes the whole game').toBeLessThan(0.9);
  });

  it('draws in proportion to the weights', () => {
    const g = game(2);
    fitEnemies(g, [2, 3, 4]);
    g.tick(1); // the match-start roll
    (g.ai.enemy as unknown as { weights: Map<number, number> }).weights = new Map([[2, 700], [3, 200], [4, 100]]);
    const s = shares(waves(g, 3000));
    expect(s.get(2) ?? 0).toBeGreaterThan(0.67);
    expect(s.get(2) ?? 0).toBeLessThan(0.73);
    expect(s.get(3) ?? 0).toBeGreaterThan(0.17);
    expect(s.get(3) ?? 0).toBeLessThan(0.23);
    expect(s.get(4) ?? 0).toBeGreaterThan(0.07);
    expect(s.get(4) ?? 0).toBeLessThan(0.13);
  });

  it('is deterministic for a seed, and a wave keeps its enemy until that enemy is crippled', () => {
    const a = game(5);
    const b = game(5);
    fitEnemies(a, [2, 3, 4], [2, 3]);
    fitEnemies(b, [2, 3, 4], [2, 3]);
    a.tick(1);
    b.tick(1);
    expect(waves(a, 50)).toEqual(waves(b, 50));

    const t = a.ai.teams.createInstance(0, true) as TeamInstance;
    const first = a.ai.enemy.waveTarget(t);
    for (let i = 0; i < 5; i++) expect(a.ai.enemy.waveTarget(t)).toBe(first);
    // a crippled enemy (no units: enemy 4 has only a Foundry) is never drawn while the others are fit, and a wave aimed at it draws again
    expect(waves(a, 200)).not.toContain(4);
    t.waveTarget = 4;
    expect(a.ai.enemy.waveTarget(t)).not.toBe(4);
  });

  it('a two-player game keeps no state and aims every wave at its one enemy', () => {
    const g = game(3, TWO);
    g.make('u2050.Foundry', 2, 1000, 1400);
    g.make('u2050.Sabre', 2, 1500, 1200);
    g.tick(1);
    const t = g.ai.teams.createInstance(0, true) as TeamInstance;
    expect(g.ai.enemy.waveTarget(t)).toBe(2);
    expect(t.waveTarget).toBeUndefined();
    expect((g.ai.enemy as unknown as { weights: Map<number, number> }).weights.size).toBe(0);
  });

  it('Zero Hour keeps the nearest-enemy rule and draws nothing', () => {
    const s = aiWorld({
      players: [
        { index: 1, faction: 'fx.AiChina', color: 1, money: 0, type: 'computer', difficulty: 'normal', relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
        { index: 2, faction: 'fx.AiUsa', color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
        { index: 3, faction: 'fx.AiUsa', color: 3, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
      ],
    });
    s.create('fx.ChinaCommandCenter', 1, 150, 150);
    s.create('fx.CommandCenter', 2, 1050, 1050);
    s.create('fx.CommandCenter', 3, 300, 300);
    s.step(3);
    const ai = s.controllers[0] as unknown as AiPlayer;
    const t = ai.teams.createInstance(0, true) as TeamInstance;
    expect(ai.enemy.waveTarget(t)).toBe(ai.enemy.current());
    expect(t.waveTarget).toBeUndefined();
  });
});

describe('2050 weighted targets: the Comet line run aims at the drawn enemy', () => {
  it('takes its cluster within the enemy the air draw picked, not the most valuable cluster anywhere', () => {
    const g = game(1);
    // the Comet sits level with enemy 3's cluster, so its line through that cluster runs along it, as in the line-run tests
    const comet = g.make('u2050.Comet', ME, 300, 1800);
    // two equal clusters of six Camps: enemy 3's at y = 1800, enemy 2's at y = 1000 (made first, so the tie-break picks it: the most valuable cluster anywhere)
    for (const x of [1240, 1000, 1080, 1160, 1320, 1400]) g.make('u2050.Camp', 2, x, 1000);
    for (const x of [1240, 1000, 1080, 1160, 1320, 1400]) g.make('u2050.Camp', 3, x, 1800);
    fitEnemies(g, [2, 3]);
    g.run(60);
    const inst = g.ai.teams.createInstance(0, true);
    g.ai.teams.join(inst, comet.id);
    g.tick(1); // the roll
    (g.ai.enemy as unknown as { weights: Map<number, number> }).weights = new Map([[2, 0], [3, 1], [4, 0]]);
    let press: Extract<Command, { type: 'specialPower' }> | undefined;
    for (let i = 0; i < 150 && press === undefined; i++) {
      g.tick(1);
      press = g.issued.find((c): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER);
    }
    expect(press, 'the rule gives a line order').toBeDefined();
    const c = press as Extract<Command, { type: 'specialPower' }>;
    // the line passes through enemy 3's seed (1240, 1800) as its middle: 200 from its start and from its end
    expect(Math.abs(Math.hypot(c.pos!.x - 1240, c.pos!.y - 1800) - 200)).toBeLessThan(1);
    expect(Math.abs(Math.hypot(c.to!.x - 1240, c.to!.y - 1800) - 200)).toBeLessThan(1);
  });
});

describe('2050 wave switch: heavy losses to another enemy move the wave to that enemy', () => {
  /** A wave of four Sabres drawn at enemy 2 (the only weight), a script at its step 2 (hunt), and enemy 3 with a Sabre to kill with. */
  function wave(size = 4) {
    const seq = script('Attack', { subroutine: true, when: [[cond('always')]], then: [act('teamMoveToApproachPath', { team: 'this' }, 'Center', true), act('teamFollowPath', { team: 'this' }, 'Center', false, true), act('teamHunt', { team: 'this' })] });
    const g = game(1, FOUR, [seq]);
    fitEnemies(g, [2, 3]);
    g.tick(1);
    (g.ai.enemy as unknown as { weights: Map<number, number> }).weights = new Map([[2, 1], [3, 0], [4, 0]]);
    const members = Array.from({ length: size }, (_, i) => i).map((i) => g.make('u2050.Sabre', ME, 300 + i * 20, 300));
    const team = g.ai.teams.createInstance(0, true) as TeamInstance;
    for (const m of members) g.ai.teams.join(team, m.id);
    g.tick(1); // the controller sees the new objects
    expect(g.ai.enemy.waveTarget(team)).toBe(2);
    team.sequential.push({ script: 'Attack', instruction: 2, loops: 0, hold: false });
    const killers = { 2: g.make('u2050.Sabre', 2, 1200, 1200).id, 3: g.make('u2050.Sabre', 3, 1200, 1800).id };
    const kill = (victim: number, by: 2 | 3): void => {
      const e: SimEvent = { type: 'objectDied', tick: g.world.tick, victim, killer: killers[by], deathType: 'normal' };
      g.ai.enemy.noteEvents([e]);
    };
    return { g, team, members, kill };
  }

  it('switches to the enemy that has destroyed 30% or more of the wave, and sends the script back to its approach step', () => {
    const { team, members, kill } = wave();
    expect(team.wave?.launch).toBeGreaterThan(0);
    kill(members[0]!.id, 3); // 1 of 4: 25%
    expect(team.waveTarget).toBe(2);
    kill(members[1]!.id, 3); // 2 of 4: 50%
    expect(team.waveTarget).toBe(3);
    expect(team.wave?.switched).toBe(true);
    expect(team.sequential[0]?.instruction).toBe(0);
  });

  it('does not switch below 30%, for losses to the drawn target, or for losses split between two enemies', () => {
    const a = wave();
    a.kill(a.members[0]!.id, 3);
    expect(a.team.waveTarget).toBe(2);
    expect(a.team.sequential[0]?.instruction).toBe(2);
    const b = wave();
    b.kill(b.members[0]!.id, 2);
    b.kill(b.members[1]!.id, 2);
    b.kill(b.members[2]!.id, 2);
    expect(b.team.waveTarget).toBe(2); // the target itself: the wave keeps fighting it
    const c = wave();
    c.kill(c.members[0]!.id, 3);
    c.kill(c.members[1]!.id, 2);
    expect(c.team.waveTarget).toBe(2);
  });

  it('needs two members lost, not one: a 3-unit wave losing 1 (33%) stays, and losing 2 switches', () => {
    const { team, members, kill } = wave(3);
    kill(members[0]!.id, 3);
    expect(team.waveTarget).toBe(2); // 33% of the cost, but a single death is noise
    expect(team.sequential[0]?.instruction).toBe(2);
    kill(members[1]!.id, 3);
    expect(team.waveTarget).toBe(3);
  });

  it('switches once per wave', () => {
    const { team, members, kill } = wave();
    kill(members[0]!.id, 3);
    kill(members[1]!.id, 3);
    expect(team.waveTarget).toBe(3);
    team.waveTarget = 4 as number; // anything else that moved the target
    kill(members[2]!.id, 2);
    kill(members[3]!.id, 2);
    expect(team.waveTarget).toBe(4);
  });

  it('Zero Hour keeps no wave record, so nothing can switch', () => {
    const s = aiWorld({
      players: [
        { index: 1, faction: 'fx.AiChina', color: 1, money: 0, type: 'computer', difficulty: 'normal', relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
        { index: 2, faction: 'fx.AiUsa', color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
        { index: 3, faction: 'fx.AiUsa', color: 3, money: 0, relations: [{ with: 1, relation: 'enemies' }] },
      ],
    });
    s.create('fx.ChinaCommandCenter', 1, 150, 150);
    s.create('fx.CommandCenter', 2, 1050, 1050);
    s.create('fx.CommandCenter', 3, 300, 300);
    s.step(3);
    const ai = s.controllers[0] as unknown as AiPlayer;
    const t = ai.teams.createInstance(0, true) as TeamInstance;
    ai.enemy.waveTarget(t);
    expect(t.wave).toBeUndefined();
    ai.enemy.noteEvents([{ type: 'objectDied', tick: 1, victim: 99, killer: 98, deathType: 'normal' }]);
    expect(t.waveTarget).toBeUndefined();
  });
});
