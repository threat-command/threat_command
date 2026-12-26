// validateScenario (gen.scenario/0): every rule has a case that makes it fail, and the committed scenarios pass it.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateScenario } from '@threat-command/packs/sim';
import { parseScenario } from '../../src';

const GOOD = {
  schema: 'gen.scenario/0',
  id: 'fx.v',
  description: 'validator fixture',
  ruleset: { pack: 'fixture:mini', schema: '^1' },
  seed: 1,
  map: { synthetic: { kind: 'flat', cells: [10, 10], height: 0 } },
  players: [{ id: 'a', faction: 'fx.A', enemies: ['b'] }, { id: 'b', faction: 'fx.B', allies: [] }],
  objects: [
    { ref: 'u1', template: 'fx.Crusader', owner: 'a', pos: [10, 10] },
    { ref: 'u2', template: 'fx.Crusader', owner: 'b', pos: [50, 10, 3], yawDeg: 90 },
  ],
  commands: [
    { tick: 1, player: 'a', type: 'move', objects: ['u1'], to: [60, 10] },
    { tick: 5, player: 'a', type: 'attackObject', objects: ['u1'], target: 'u2' },
    { tick: 5, player: 'a', type: 'guardPosition', objects: ['u1'], at: [1, 1] },
    { tick: 9, player: 'b', type: 'stop', objects: ['u2'] },
  ],
  run: { maxTicks: 100, until: { anyPlayerHasNoUnits: true } },
  expect: [
    { check: 'winner', is: 'a' },
    { check: 'count', owner: 'b', alive: false, min: 0, max: 1 },
    { check: 'alive', ref: 'u1' },
    { check: 'health', ref: 'u1', min: 1, max: 480 },
    { check: 'position', ref: 'u1', near: [60, 10], within: 5, byTick: 50 },
    { check: 'endTick', min: 1, max: 100 },
    { check: 'event', type: 'weaponFired', min: 1 },
    { check: 'pathVia', ref: 'u1', cells: [[3, 1]] },
    { check: 'minSeparation', owner: 'a', distance: 5, fromTick: 10 },
    { check: 'noIdleStuck' },
    { check: 'maxExcursion', ref: 'u1', from: [10, 10], atMost: 100 },
    { check: 'altitude', ref: 'u1', min: 0, max: 5, fromTick: 0 },
  ],
  hashes: { every: 10, values: ['0123abcd'] },
};

function paths(mutate: (s: Record<string, unknown>) => void): string[] {
  const s = structuredClone(GOOD) as Record<string, unknown>;
  mutate(s);
  return validateScenario(s).errors.map((e) => e.path);
}

describe('validateScenario', () => {
  it('accepts a scenario that uses every check kind and command shape', () => {
    const r = validateScenario(GOOD);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.value?.id).toBe('fx.v');
  });

  it.each([
    ['not an object', (s: Record<string, unknown>) => { Object.keys(s).forEach((k) => delete s[k]); s.schema = 'gen.scenario/0'; }, ['id', 'description', 'ruleset', 'seed', 'map', 'players', 'objects', 'commands', 'run.maxTicks']],
    ['duplicate player id', (s) => { (s.players as unknown[]).push({ id: 'a', faction: 'fx.C' }); }, ['players[2].id']],
    ['enemy that is not a player', (s) => { (s.players as { enemies: string[] }[])[0]!.enemies = ['zzz']; }, ['players[0].enemies[0]']],
    ['a player who is their own enemy', (s) => { (s.players as { enemies: string[] }[])[0]!.enemies = ['a']; }, ['players[0].enemies[0]']],
    ['duplicate object ref', (s) => { (s.objects as unknown[]).push({ ref: 'u1', template: 'fx.Crusader', owner: 'a', pos: [1, 1] }); }, ['objects[2].ref']],
    ['object with an unknown owner', (s) => { (s.objects as { owner: string }[])[0]!.owner = 'q'; }, ['objects[0].owner']],
    ['object with a bad position', (s) => { (s.objects as { pos: number[] }[])[0]!.pos = [1]; }, ['objects[0].pos']],
    ['both map kinds', (s) => { (s.map as Record<string, unknown>).simMap = {}; }, ['map']],
    ['a stock map id without the zh. prefix', (s) => { s.map = { stockMap: 'final-crusade' }; }, ['map.stockMap']],
    ['a stock map and a recipe together', (s) => { (s.map as Record<string, unknown>).stockMap = 'zh.final-crusade'; }, ['map']],
    ['a map without a recipe kind', (s) => { s.map = { synthetic: {} }; }, ['map.synthetic']],
    ['command tick 0', (s) => { (s.commands as { tick: number }[])[0]!.tick = 0; }, ['commands[0].tick']],
    ['commands out of order', (s) => { (s.commands as { tick: number }[])[3]!.tick = 2; }, ['commands[3].tick']],
    ['command with an unknown object', (s) => { (s.commands as { objects: string[] }[])[0]!.objects = ['ghost']; }, ['commands[0].objects[0]']],
    ['command with an unknown type', (s) => { (s.commands as { type: string }[])[0]!.type = 'dance'; }, ['commands[0].type']],
    ['move without a destination', (s) => { delete (s.commands as Record<string, unknown>[])[0]!.to; }, ['commands[0].to']],
    ['attack without a target', (s) => { (s.commands as { target: string }[])[1]!.target = 'ghost'; }, ['commands[1].target']],
    ['command by an unknown player', (s) => { (s.commands as { player: string }[])[0]!.player = 'zz'; }, ['commands[0].player']],
    ['non-integer maxTicks', (s) => { (s.run as { maxTicks: number }).maxTicks = 10.5; }, ['run.maxTicks']],
    ['unknown run condition', (s) => { (s.run as { until: Record<string, unknown> }).until = { whenever: true }; }, ['run.until.whenever']],
    ['winner that is not a player', (s) => { (s.expect as { is: string }[])[0]!.is = 'zz'; }, ['expect[0].is']],
    ['count with min greater than max', (s) => { (s.expect as { min: number }[])[1]!.min = 5; }, ['expect[1].min']],
    ['alive on an unknown ref', (s) => { (s.expect as { ref: string }[])[2]!.ref = 'ghost'; }, ['expect[2].ref']],
    ['position without a tolerance', (s) => { delete (s.expect as Record<string, unknown>[])[4]!.within; }, ['expect[4].within']],
    ['event without any count', (s) => { delete (s.expect as Record<string, unknown>[])[6]!.min; }, ['expect[6].count']],
    ['event with count and min', (s) => { (s.expect as Record<string, unknown>[])[6]!.count = 3; }, ['expect[6].count']],
    ['pathVia with no cells', (s) => { (s.expect as Record<string, unknown>[])[7]!.cells = []; }, ['expect[7].cells']],
    ['minSeparation with a negative distance', (s) => { (s.expect as { distance: number }[])[8]!.distance = -1; }, ['expect[8].distance']],
    ['maxExcursion without a centre', (s) => { delete (s.expect as Record<string, unknown>[])[10]!.from; }, ['expect[10].from']],
    ['altitude with min above max', (s) => { (s.expect as { min: number }[])[11]!.min = 9; }, ['expect[11].min']],
    ['a hash that is not 8 hex digits', (s) => { (s.hashes as { values: string[] }).values = ['xyz']; }, ['hashes.values[0]']],
    ['more hash samples than ticks allow', (s) => { (s.hashes as { values: string[] }).values = new Array(11).fill('0123abcd'); }, ['hashes.values']],
  ] as [string, (s: Record<string, unknown>) => void, string[]][])('rejects %s', (_name, mutate, expected) => {
    expect(paths(mutate)).toEqual(expected);
  });

  it('accepts a stock map by id', () => {
    const r = validateScenario({ ...GOOD, map: { stockMap: 'zh.final-crusade' } });
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('reports every problem at once, each with its path', () => {
    const r = validateScenario({ ...GOOD, seed: 'x', players: [], run: {} });
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.path).sort()).toEqual(['players', 'run.maxTicks', 'seed'].concat(['commands[0].player', 'commands[1].player', 'commands[2].player', 'commands[3].player', 'expect[0].is', 'expect[1].owner', 'expect[8].owner', 'objects[0].owner', 'objects[1].owner']).sort());
  });

  it('parseScenario reports invalid JSON and passes a valid text through the validator', () => {
    expect(parseScenario('{').errors[0]?.message).toMatch(/invalid JSON/);
    expect(parseScenario(JSON.stringify(GOOD)).scenario?.id).toBe('fx.v');
    expect(parseScenario('{}').scenario).toBeNull();
  });
});

describe('the committed scenario files', () => {
  const root = fileURLToPath(new URL('../../scenarios', import.meta.url));
  const files: string[] = [];
  for (const dir of readdirSync(root)) for (const f of readdirSync(join(root, dir))) if (f.endsWith('.json')) files.push(join(root, dir, f));

  it('there are at least the five synthetic and the zh scenarios', () => {
    expect(files.filter((f) => f.replaceAll('\\', '/').includes('/synthetic/')).length).toBeGreaterThanOrEqual(5);
    expect(files.filter((f) => f.replaceAll('\\', '/').includes('/zh/')).length).toBeGreaterThanOrEqual(2);
  });

  it.each(files.map((f) => [f.slice(root.length + 1), f] as const))('%s validates', (_name, file) => {
    const r = validateScenario(JSON.parse(readFileSync(file, 'utf8')));
    expect(r.errors).toEqual([]);
  });
});
