// Run the Null Directive unit scenarios on the shipped rules, with replay (including Spindle High-Draw).
// FI-8 C4a / D5: the Reactor defeat case must fail on the named check if Reactors count for victory again.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/null-directive');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules in which the Reactor counts for victory again (the state before C4a). */
function reactorCounts(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-ndreactor-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; kinds: string[] }[] };
  doc.entries.find((e) => e.id === 'u2050.Reactor')!.kinds.push('mpCountForVictory');
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return dir;
}

const FILES = ['nd-core-survives-reactors-lost.json', 'nd-reactors-only-defeated.json', 'spindle-high-draw.json'];

describe('the Null Directive unit scenarios', () => {
  it('the scenarios are exactly the ones below (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()).toEqual(FILES);
  });

  it('both Reactor victory cases and Spindle High-Draw pass; every recorded hash holds and the logs replay', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.units.null-directive.spindle-high-draw');
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
  }, 300_000);

  it('the defeat scenario fails when the Reactor counts for victory, on the named check', () => {
    const r = cli([join(DIR, 'nd-reactors-only-defeated.json'), '--packs', reactorCounts()]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.units.null-directive.nd-reactors-only-defeated');
    expect(r.out).toMatch(/FAIL event: 0 playerDefeated events in ticks 100\.\.\*, expected 1/);
  }, 240_000);
});
