// R1 of docs/plans/2050-ai-roster.md on the real 2050 ruleset: the coverage report lists everything, the check passes, and it fails on a mechanic with no row.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_ROSTER_REPORT, coverageOf, renderAiRoster, rosterProblems } from '../ai-roster';
import { clone, entriesOf, REPO, toolchain } from './helpers';

describe('the AI roster coverage of the 2050 ruleset', () => {
  const { built, all } = toolchain();
  const c = coverageOf(built);

  it('has a row for every mechanic in use', () => {
    expect(c.unknown).toEqual([]);
    expect(rosterProblems(built)).toEqual([]);
    expect(all.problems.filter((p) => p.startsWith('AI roster'))).toEqual([]);
  });

  it('lists every buildable object, special power, upgrade and science', () => {
    const buildable = entriesOf(built, 'objects').filter((o) => o['buildable'] === 'yes').length;
    expect(buildable).toBeGreaterThan(100);
    expect(c.counts).toEqual({ object: buildable, power: entriesOf(built, 'specialPowers').length, upgrade: entriesOf(built, 'upgrades').length, science: entriesOf(built, 'sciences').length });
    expect(c.rows.length).toBe(c.counts.object + c.counts.power + c.counts.upgrade + c.counts.science);
  });

  it('skips nothing in the 2050 roster: the walls have a rule (the build order\'s `walls`)', () => {
    // the decoys, tunnels and demo traps were removed with their Zero Hour kit (FI-1); the walls got their rule with D2
    const skipped = c.rows.flatMap((r) => r.mechanics.filter((m) => m.rule?.status === 'skipped').map((m) => m.key));
    expect([...new Set(skipped)].sort()).toEqual([]);
    const walls = c.rows.filter((r) => r.mechanics.some((m) => m.key === 'kind:defensiveWall')).map((r) => [r.id, r.mechanics.find((m) => m.key === 'kind:defensiveWall')!.rule?.status]);
    expect(walls).toEqual([['u2050.ArgentWall', 'existing'], ['u2050.KilnWall', 'existing'], ['u2050.TankTrap', 'existing']]);
  });

  it('fails the check when a power carries a mechanic the table does not know', () => {
    const broken = clone(built);
    (entriesOf(broken, 'specialPowers')[0] as Record<string, unknown>)['power'] = 'newSignatureMechanic';
    const problems = rosterProblems(broken);
    expect(problems.length).toBe(1);
    expect(problems[0]).toContain('unknown mechanic "power:newSignatureMechanic"');
  });

  it('the committed report is the one the rules produce', () => {
    expect(readFileSync(join(REPO, AI_ROSTER_REPORT), 'utf8')).toBe(renderAiRoster(c));
    expect(all.files.get(AI_ROSTER_REPORT)).toBe(renderAiRoster(c));
  });
});
