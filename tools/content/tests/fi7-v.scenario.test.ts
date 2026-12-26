// FI-7 slice V: Blind (Argent) and Smoke Line (Kiln), proved end to end on the real 2050 rules (packages/sim/scenarios/u2050/powers/argent/blind.json and kiln/smoke-line.json; unit test
// packages/sim/tests/combat/visionHook.test.ts, docs/components/vision-hook.md). Each scenario runs on the committed rules (it must pass, every recorded hash matching) and again on a copy of
// the rules with one mechanism removed (it must fail, on the named check). A checkpoint taken inside the timed effects restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const BLIND = join(REPO, 'packages/sim/scenarios/u2050/powers/argent/blind.json');
const SMOKE = join(REPO, 'packages/sim/scenarios/u2050/powers/kiln/smoke-line.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Doc = { entries: Record<string, unknown>[] };

/** A packs directory holding a copy of the 2050 rules, one rules file edited by `edit` (which returns how many rows it changed: 0 would prove nothing). */
function mutated(file: string, edit: (doc: Doc) => number): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-v-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const path = join(dir, 'u2050-rules/rules', file);
  const doc = JSON.parse(readFileSync(path, 'utf8')) as Doc;
  expect(edit(doc), `the mutation of ${file} changed nothing: it would prove nothing`).toBe(1);
  writeFileSync(path, JSON.stringify(doc, null, 2));
  return dir;
}

type Comp = { type: string };
const objectNamed = (doc: Doc, id: string): { components: Comp[] } => doc.entries.find((e) => e['id'] === id) as unknown as { components: Comp[] };
const dropComponent = (id: string, type: string) => (doc: Doc): number => {
  const o = objectNamed(doc, id);
  const n = o.components.length;
  o.components = o.components.filter((c) => c.type !== type);
  return n - o.components.length;
};

describe('Blind on the real 2050 rules', () => {
  it('passes on the committed rules, every bound and every recorded hash, and replays from its command log', () => {
    const r = cli([BLIND, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.argent.blind');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2);
  }, 240_000);

  it('fails when the `blinded` range row of the game data is removed: the turret keeps firing through the blind, on the `range cut` check', () => {
    const dir = mutated('gameData.json', (doc) => {
      let n = 0;
      for (const e of doc.entries) {
        const mods = e['weaponBonuses'] as { condition: string }[] | undefined;
        if (mods === undefined) continue;
        const keep = mods.filter((m) => m.condition !== 'blinded');
        n += mods.length - keep.length;
        mods.length = 0;
        mods.push(...keep);
      }
      return n;
    });
    const r = cli([BLIND, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL event: [1-9]\d* weaponFired events where \{"source":"turret"\} in ticks 1860\.\.2150, expected 0\.\.0/);
  }, 240_000);

  it('a checkpoint inside the blind (tick 2000) and one after it (2300) restore to the same hashes, and the turret still regains its range', () => {
    const r = cli([BLIND, '--packs', PACKS, '--checkpoint-at', '2000,2300', '--checkpoint-continue', '100']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 480_000);
});

describe('Smoke Line on the real 2050 rules', () => {
  it('passes on the committed rules, every bound and every recorded hash, and replays from its command log', () => {
    const r = cli([SMOKE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.kiln.smoke-line');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2);
  }, 240_000);

  it('fails when the segment has no vision hook: the Rattler in the smoke stays visible, on the `hidden in smoke` check', () => {
    const dir = mutated('objects.json', dropComponent('u2050.SmokeLineSegment', 'visionHook'));
    const r = cli([SMOKE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL sight: a sees inside as visible at tick 2760, expected obscured/);
  }, 240_000);

  it('fails when the segment never expires: the band stays, on the `visible again` check', () => {
    const dir = mutated('objects.json', dropComponent('u2050.SmokeLineSegment', 'lifetime'));
    const r = cli([SMOKE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL sight: a sees inside as obscured at tick 3500, expected visible/);
  }, 240_000);

  it('a checkpoint inside the smoke (tick 3000) and one after it (3550) restore to the same hashes, and the band is still read after the restore', () => {
    const r = cli([SMOKE, '--packs', PACKS, '--checkpoint-at', '3000,3550', '--checkpoint-continue', '100']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 480_000);
});
