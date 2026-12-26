// The skirmish AI when a human surrenders (docs/plans/ways-to-win.md section 3 and 7): a human (no controller) gives up against Normal AIs. The match must not throw, every surviving AI must keep
// issuing train and attack commands afterwards, and in a 2v2 the enemy AIs aim at the remaining ally until it falls and the game ends.
// Synthetic flat maps stand in for gen.s-2p-12 and gen.s-4p-22 (the same start layouts), so the test needs no map kit.
import { describe, expect, it } from 'vitest';
import type { ScenarioV2 } from '@threat-command/packs/sim';
import type { LoggedCommand, World } from '../../src';
import { compileContent, realParts, rulesetFromFiles, runScenario } from '../../src';
import { loadU2050Files } from '../fixtures/u2050';

interface Side { id: string; faction: string; hq: [number, number]; ai: boolean; team: number }

const ARGENT = 'u2050.FactionArgent';
const KILN = 'u2050.FactionKiln';
const HUB = 'u2050.CommandHub';
const BUNKER = 'u2050.CommandBunker';
const SURRENDER_AT = 900;

function scenario(sides: Side[], maxTicks: number, extra: ScenarioV2['commands'] = []): ScenarioV2 {
  const players = sides.map((s, i) => ({
    id: s.id,
    faction: s.faction,
    money: 10000,
    enemies: sides.filter((o, j) => j > i && o.team !== s.team).map((o) => o.id),
    allies: sides.filter((o, j) => j > i && o.team === s.team).map((o) => o.id),
    ...(s.ai ? { ai: { difficulty: 'normal' as const } } : {}),
  }));
  const objects = sides.flatMap((s) => [
    { ref: `${s.id}hq`, template: s.faction === ARGENT ? HUB : BUNKER, owner: s.id, pos: s.hq },
    { ref: `${s.id}b`, template: s.faction === ARGENT ? 'u2050.Mason' : 'u2050.Rigger', owner: s.id, pos: [s.hq[0] + 50, s.hq[1] + 50] as [number, number] },
  ]);
  return {
    schema: 'gen.scenario/6', id: 'surrender-matches', description: 'a human surrenders against AIs', ruleset: { pack: 'u2050-rules', schema: '^6' }, seed: 73,
    map: { synthetic: { kind: 'flat', cells: [200, 200], height: 0 } }, players, objects,
    commands: [{ tick: SURRENDER_AT, player: 'h', type: 'surrender' } as never, ...(extra ?? [])], run: { maxTicks }, expect: [],
  } as unknown as ScenarioV2;
}

const content = compileContent(rulesetFromFiles(loadU2050Files()));

function play(sc: ScenarioV2, wipe?: { tick: number; owner: number }): { log: readonly LoggedCommand[]; world: () => World; over: { tick: number; winners: number[]; cause?: string }[]; defeated: { tick: number; player: number; cause?: string }[] } {
  let w: World | null = null;
  const over: { tick: number; winners: number[]; cause?: string }[] = [];
  const defeated: { tick: number; player: number; cause?: string }[] = [];
  runScenario(sc, {
    content, parts: realParts, ruleset: rulesetFromFiles(loadU2050Files()),
    onTick: (t, world) => {
      w = world;
      if (wipe !== undefined && t === wipe.tick) world.enqueue({ type: 'debug.kill', player: 1, objects: world.objects().filter((o) => o.owner === wipe.owner).map((o) => o.id) });
    },
    onEvents: (events) => {
      for (const e of events) {
        if (e.type === 'gameOver') over.push({ tick: e.tick, winners: e.winners, ...(e.cause === undefined ? {} : { cause: e.cause }) });
        if (e.type === 'playerDefeated') defeated.push({ tick: e.tick, player: e.player, ...(e.cause === undefined ? {} : { cause: e.cause }) });
      }
    },
  });
  const world = w as unknown as World;
  return { log: world.commandLog(), world: () => world, over, defeated };
}

const after = (log: readonly LoggedCommand[], player: number, types: readonly string[]): number => log.filter((l) => l.tick > SURRENDER_AT + 30 && l.command.player === player && types.includes(l.command.type as string)).length;
const BUILD = ['train', 'build'] as const;
const ORDERS = ['move', 'hunt', 'attack', 'attackMove', 'guardZone'] as const;

describe('a human surrenders against Normal AIs', () => {
  it('1v1: the AI wins on the surrender tick and the game is over', () => {
    const r = play(scenario([{ id: 'h', faction: ARGENT, hq: [400, 400], ai: false, team: 1 }, { id: 'a', faction: KILN, hq: [1500, 1500], ai: true, team: 2 }], SURRENDER_AT + 120));
    expect(r.defeated).toMatchObject([{ player: 1, cause: 'surrender' }]);
    expect(r.over).toMatchObject([{ winners: [2], cause: 'surrender' }]);
  }, 120000);

  it('three-player FFA: no throw, the game goes on, and both AIs keep training and moving after the surrender', () => {
    const r = play(scenario([
      { id: 'h', faction: ARGENT, hq: [400, 400], ai: false, team: 1 },
      { id: 'a', faction: KILN, hq: [1500, 400], ai: true, team: 2 },
      { id: 'b', faction: ARGENT, hq: [900, 1500], ai: true, team: 3 },
    ], SURRENDER_AT + 1800));
    expect(r.defeated).toMatchObject([{ player: 1, cause: 'surrender' }]);
    expect(r.over, 'the two AIs are still at war').toEqual([]);
    for (const p of [2, 3]) expect(after(r.log, p, BUILD), `AI ${p} still trains and builds`).toBeGreaterThan(0);
    expect([2, 3].reduce((n, p) => n + after(r.log, p, ORDERS), 0), 'and sends units out').toBeGreaterThan(0);
  }, 300000);

  it('2v2: the enemy AIs go on against the surrendered player\'s ally, and the game ends when that ally falls', () => {
    const KILL_AT = SURRENDER_AT + 900;
    const sc = scenario([
      { id: 'h', faction: ARGENT, hq: [400, 400], ai: false, team: 1 },
      { id: 'f', faction: KILN, hq: [400, 1500], ai: true, team: 1 },
      { id: 'a', faction: ARGENT, hq: [1500, 400], ai: true, team: 2 },
      { id: 'b', faction: KILN, hq: [1500, 1500], ai: true, team: 2 },
    ], KILL_AT + 120);
    const r = play(sc, { tick: KILL_AT, owner: 2 }); // the ally's whole base and army fall
    expect(r.defeated[0]).toMatchObject({ player: 1, cause: 'surrender' });
    expect(r.over.slice(0, 1).map((o) => o.winners)).toEqual([[3, 4]]);
    expect(r.over[0]?.tick, 'the game ended when the ally fell, not at the surrender').toBeGreaterThanOrEqual(KILL_AT);
    for (const p of [3, 4]) expect(after(r.log, p, BUILD), `AI ${p} still trains and builds`).toBeGreaterThan(0);
  }, 300000);
});
