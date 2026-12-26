// Units still walk out of the lane between a factory and the building beside it, with the fitted footprints (scenario u2050.footprints.factory-lane), and the scenario is not inert: the same
// scenario on a copy of the ruleset with Zero Hour's footprints (tools/content/footprints.json, the design sizes) must fail, and a NAMED check must be the one that does.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const SCENARIO = join(REPO, 'packages/sim/scenarios/u2050/footprints/factory-lane.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout + r.stderr };
}

/** A packs directory holding a copy of the 2050 rules in which every object has the footprint from `footprints.json` (Zero Hour's size) when it has one, or the committed one scaled by `scale`. */
function packsWith(edit: (id: string, g: { majorRadius: number; minorRadius: number }) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-fp-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; geometry: { majorRadius: number; minorRadius: number } }[] };
  for (const o of doc.entries) edit(o.id, o.geometry);
  writeFileSync(file, JSON.stringify(doc));
  return dir;
}

describe('the lane between a factory and its neighbour', () => {
  it('the scenario passes on the committed rules: a Sabre in the lane, a Hauler and a Warden from the south all get through, and its 30 recorded hashes hold', () => {
    const r = cli([SCENARIO, '--packs', PACKS, '--replay']);
    expect(r.out).toMatch(/position: sabre closest/);
    expect(r.out).toMatch(/position: hauler closest/);
    expect(r.out).toMatch(/position: warden closest/);
    expect(r.out).toMatch(/30 recorded hashes match/);
    expect(r.code).toBe(0);
  });

  it('fails on Zero Hour\'s footprints, in the position checks: the lane is covered', () => {
    const design = (JSON.parse(readFileSync(join(REPO, 'tools/content/footprints.json'), 'utf8')) as { objects: Record<string, { geometry: { majorRadius: number; minorRadius: number } }> }).objects;
    const dir = packsWith((id, g) => { const d = design[id]?.geometry; if (d !== undefined) { g.majorRadius = d.majorRadius; g.minorRadius = d.minorRadius; } });
    const r = cli([SCENARIO, '--packs', dir]);
    expect(r.code).toBe(1);
    // The Sabre starts inside the lane and still walks out of it; the Hauler and Warden from the south are the ones shut out (centred footprints, 2050 symmetricFootprints).
    expect(r.out).toMatch(/FAIL position: (hauler|warden) closest/);
  });

  it('fails when only the factory grows into the lane: a Foundry 20 units longer leaves 12 units between it and the Plant', () => {
    const dir = packsWith((id, g) => { if (id === 'u2050.Foundry') { g.majorRadius += 20; } });
    const r = cli([SCENARIO, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL position: (hauler|warden|sabre) closest/);
  });
});
