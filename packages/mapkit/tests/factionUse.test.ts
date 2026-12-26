// The pure half of the faction-use gate (cli/balance/factionUse.ts): completeness against a roster, the KNOWN_OPEN check in both directions, and the pooling. No match is played.
import { describe, expect, it } from 'vitest';
import type { RosterIndex } from '@threat-command/sim';
import { completeness, gateCheck, playersOf, tally } from '../cli/balance/factionUse';
import type { FactionSpec, MatchRun, SideRun, SpecRun } from '../cli/balance/factionUse';

const obj = (id: string, powers: string[] = []): RosterIndex['objects'][number] => ({ id: `u2050.${id}`, faction: 'u2050.FactionArgent', category: 'unit', cost: 100, mechanics: [], powers: powers.map((p) => `u2050.${p}`) });
const INDEX: RosterIndex = { objects: [obj('Alpha', ['Ability_AlphaBlast']), obj('Beta'), obj('Gamma', ['Ability_GammaZap']), { ...obj('Other'), faction: 'u2050.FactionKiln' }], powers: [], upgrades: [], sciences: [] };

const spec = (over: Partial<FactionSpec> = {}): FactionSpec => ({
  name: 'Argent',
  rows: [{ id: 'base', why: 'test', minutes: 1, matches: [{ opponent: 'Kiln', seed: 1 }] }],
  items: [
    { id: 'blast', unit: 'Alpha', powers: ['Ability_AlphaBlast'], used: [{ kind: 'power', id: 'Ability_AlphaBlast' }] },
    { id: 'beta', unit: 'Beta', used: [{ kind: 'fought', unit: 'Beta' }] },
    { id: 'zap', unit: 'Gamma', powers: ['Ability_GammaZap'], used: [{ kind: 'rule', id: 'zapRule' }] },
  ],
  exempt: {},
  knownOpen: [],
  ...over,
});

const side = (over: Partial<SideRun>): SideRun => ({ player: 1, faction: 'Argent', refused: 0, missions: 0, longest: 0, stranded: [], created: {}, damage: {}, powers: {}, rules: {}, delivered: {}, cash: {}, ...over });
const match = (row: string, a: Partial<SideRun>, b: Partial<SideRun> = {}): MatchRun => ({ row, id: `${row}-1`, opponent: 'Kiln', seed: 1, ticks: 1, winner: null, hash: '0', sides: [side(a), side({ ...b, player: 2, faction: b.faction ?? 'Kiln' })] });

describe('playersOf', () => {
  it('keeps the seed parity when a match names no start: odd seeds player 1, even seeds player 2', () => {
    expect(playersOf('Argent', { opponent: 'Kiln', seed: 1 })).toEqual(['Argent', 'Kiln']);
    expect(playersOf('Argent', { opponent: 'Kiln', seed: 2 })).toEqual(['Kiln', 'Argent']);
  });
  it('plays the named start, so a row can fix both starts of one sim seed', () => {
    expect(playersOf('Argent', { opponent: 'Kiln', seed: 1, start: 2 })).toEqual(['Kiln', 'Argent']);
    expect(playersOf('Argent', { opponent: 'Kiln', seed: 2, start: 1 })).toEqual(['Argent', 'Kiln']);
  });
});

describe('completeness', () => {
  it('passes when every faction object and hosted power is on an item', () => {
    expect(completeness(spec(), INDEX)).toEqual({ missing: [], unknown: [] });
  });
  it('fails, naming the unit and the power, when an item is dropped from the list', () => {
    const s = spec();
    const c = completeness({ ...s, items: s.items.filter((i) => i.id !== 'zap') }, INDEX);
    expect(c.missing).toEqual(['power Ability_GammaZap', 'unit Gamma']);
  });
  it('an exemption covers a unit or a power; another faction\'s objects are not asked', () => {
    const s = spec();
    const c = completeness({ ...s, items: s.items.filter((i) => i.id !== 'zap'), exempt: { Gamma: 'a reason', Ability_GammaZap: 'a reason' } }, INDEX);
    expect(c).toEqual({ missing: [], unknown: [] });
  });
  it('an item or exemption that names nothing in the roster is an error, so a typo cannot cover a gap', () => {
    const s = spec();
    const c = completeness({ ...s, items: [...s.items, { id: 'typo', unit: 'Alpa', used: [] }], exempt: { Nobody: 'x' } }, INDEX);
    expect(c.unknown).toEqual(['exempt Nobody: not in the roster', 'item typo: no roster object Alpa']);
  });
});

describe('the gate and KNOWN_OPEN', () => {
  const run = (alpha: number): SpecRun => ({ name: 'Argent', matches: [match('base', { created: { Alpha: 3, Beta: 2, Gamma: 1 }, damage: { Beta: 9 }, powers: alpha > 0 ? { 'u2050.Ability_AlphaBlast': alpha } : {} })] });

  it('pools built and used per item, and fails an item built but never used, or used but never built', () => {
    const r = tally(spec(), run(0));
    expect(r.map((x) => [x.id, x.built, x.used, x.failing])).toEqual([['blast', 3, 0, true], ['beta', 2, 9, false], ['zap', 1, 0, true]]);
    const none = tally(spec(), { name: 'Argent', matches: [match('base', { damage: { Beta: 4 } })] });
    expect(none.find((x) => x.id === 'beta')).toMatchObject({ built: 0, used: 4, failing: true });
  });
  it('counts both sides of a mirror', () => {
    const m = match('mirror', { created: { Beta: 1 }, damage: { Beta: 1 } }, { faction: 'Argent', created: { Beta: 2 }, damage: { Beta: 5 } });
    expect(tally(spec(), { name: 'Argent', matches: [m] }).find((x) => x.id === 'beta')).toMatchObject({ built: 3, used: 6 });
  });
  it('is green when the failing set equals KNOWN_OPEN exactly', () => {
    expect(gateCheck(tally(spec(), run(0)), ['blast', 'zap']).ok).toBe(true);
  });
  it('is red when an item outside KNOWN_OPEN fails (newly broken)', () => {
    const v = gateCheck(tally(spec(), run(0)), ['zap']);
    expect(v.ok).toBe(false);
    expect(v.newlyBroken).toEqual(['blast']);
  });
  it('is red when an open item starts working and nobody removed it from KNOWN_OPEN (newly fixed)', () => {
    const v = gateCheck(tally(spec(), run(2)), ['blast', 'zap']);
    expect(v.ok).toBe(false);
    expect(v.newlyFixed).toEqual(['blast']);
  });
  it('is red when KNOWN_OPEN names something that is not an item', () => {
    expect(gateCheck(tally(spec(), run(0)), ['blast', 'zap', 'ghost']).ok).toBe(false);
  });
});
