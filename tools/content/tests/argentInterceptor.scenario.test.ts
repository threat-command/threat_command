// The Interceptor's point defence (Argent pass, docs/components/interceptor-defense.md) made true on the real 2050 rules: the scenario in packages/sim/scenarios/u2050/argent/ runs on the
// committed rules (every check and recorded hash holds), and again on a copy of the rules with the one thing taken out (it must fail, and a NAMED check must be the one that does):
// the Interceptor without its point defence, and an Interceptor whose point defence is the free laser (no missile of the clip is spent).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/argent/interceptor-spends-clip.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-icpt-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const changed = edit(objects.entries);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

const interceptor = (objects: ObjectEntry[]): ObjectEntry => objects.find((o) => o.id === 'u2050.Interceptor') as ObjectEntry;

const CASES: { mutation: string; edit: (objects: ObjectEntry[]) => number; failing: RegExp }[] = [{
  mutation: 'the Interceptor has no point defence, so every shell lands and the raider is shot at once',
  edit: (objects) => { const i = interceptor(objects); const n = i.components.length; i.components = i.components.filter((c) => c.type !== 'interceptorDefense'); return n - i.components.length; },
  failing: /FAIL event: 0 weaponFired events where \{"source":"icpt","weapon":"u2050\.Weapon_InterceptorShot"\}, expected 4/,
}, {
  mutation: 'its point defence is the free laser, which spends no missile, so the clip is still full when the raider comes',
  edit: (objects) => { let n = 0; for (const c of interceptor(objects).components) if (c.type === 'interceptorDefense') { c.type = 'pointDefenseLaser'; delete c.config['slot']; n++; } return n; },
  failing: /FAIL event: [1-9]\d* weaponFired events where \{"source":"icpt","weapon":"u2050\.Weapon_CapacitorMissile"\} in ticks 0\.\.205, expected 0/,
}];

describe('the Interceptor spends its clip on a shell: four are shot down, the fifth lands, and the clip is short for the raider', () => {
  it('passes on the committed rules', () => {
    const r = cli([FILE, '--packs', PACKS]);
    expect(r.out, r.out + r.err).toMatch(/1 passed, 0 failed/);
  }, 120_000);
  for (const c of CASES) {
    it(`fails, on the named check, when ${c.mutation}`, () => {
      const { dir, changed } = mutated(c.edit);
      expect(changed).toBeGreaterThan(0);
      const r = cli([FILE, '--packs', dir]);
      expect(r.code).not.toBe(0);
      expect(r.out).toMatch(c.failing);
    }, 120_000);
  }
});
