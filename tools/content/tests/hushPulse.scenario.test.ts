// The Argent Hush pulse (docs/components/silence.md): silences every enemy object within 200 of the Hush for 5 seconds. The scenario `argent/hush-pulse.json` runs on the committed 2050 rules
// (every check and recorded hash holds), and again on copies of the rules with one thing taken out or changed: each must fail, and the NAMED check must be the one that fails. Also: the Hush's bar
// carries the pulse beside Guard for every general, since no general swaps the Hush's set.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/argent/hush-pulse.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed the objects; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-hush-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const changed = edit(objects.entries);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

const hushPulse = (objects: ObjectEntry[]): Component => {
  const hush = objects.find((o) => o.id === 'u2050.Hush') as ObjectEntry;
  return hush.components.find((c) => c.type === 'silence') as Component;
};

const CASES: { mutation: string; edit: (objects: ObjectEntry[]) => number; failing: RegExp }[] = [{
  mutation: 'the Hush has no pulse (no silence component)',
  edit: (objects) => { const hush = objects.find((o) => o.id === 'u2050.Hush') as ObjectEntry; const n = hush.components.length; hush.components = hush.components.filter((c) => c.type !== 'silence'); return n - hush.components.length; },
  failing: /FAIL object: static silenced 0 at tick 1812, expected 1\.\.1/,
}, {
  mutation: 'the pulse reaches 100, so the Static (150 from the Hush) is not silenced',
  edit: (objects) => { const c = hushPulse(objects); c.config['radius'] = 100; return 1; },
  failing: /FAIL object: static silenced 0 at tick 1812, expected 1\.\.1/,
}, {
  mutation: 'the pulse reaches 250, so the Ram (220 from the Hush) is silenced too',
  edit: (objects) => { const c = hushPulse(objects); c.config['radius'] = 250; return 1; },
  failing: /FAIL object: ram silenced 1 at tick 1812, expected 0\.\.0/,
}, {
  mutation: 'the silence lasts 3 seconds',
  edit: (objects) => { const c = hushPulse(objects); c.config['seconds'] = 3; return 1; },
  failing: /FAIL object: static silenced 0 at tick 1959, expected 1\.\.1/,
}, {
  mutation: 'the silence lasts 6 seconds',
  edit: (objects) => { const c = hushPulse(objects); c.config['seconds'] = 6; return 1; },
  failing: /FAIL object: static silenced 1 at tick 1960, expected 0\.\.0/,
}];

describe('Argent Hush pulse: silences enemies in reach for 5 seconds', () => {
  it('argent/hush-pulse.json passes on the committed rules, with its recorded hashes', () => {
    const r = cli([FILE, '--packs', PACKS]);
    expect(r.out, r.out + r.err).toMatch(/1 passed, 0 failed/);
    expect(r.out).toMatch(/hashes: 66 recorded hashes match/);
  }, 120_000);

  for (const c of CASES) {
    it(`hush-pulse.json fails, on the named check, when ${c.mutation}`, () => {
      const { dir, changed } = mutated(c.edit);
      expect(changed).toBeGreaterThan(0);
      const r = cli([FILE, '--packs', dir]);
      expect(r.code).not.toBe(0);
      expect(r.out).toMatch(c.failing);
    }, 120_000);
  }

  it('the Hush keeps its own set: the pulse and Guard on it, and no general copies or swaps that set', () => {
    const rules = (name: string): { entries: { id: string; slots?: { command: string }[] }[] } => JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules', name), 'utf8')) as { entries: { id: string; slots?: { command: string }[] }[] };
    const sets = rules('commandSets.json').entries;
    expect(sets.filter((s) => s.id.startsWith('u2050.Set_Hush')).map((s) => s.id)).toEqual(['u2050.Set_Hush']);
    expect(sets.find((s) => s.id === 'u2050.Set_Hush')?.slots?.map((x) => x.command)).toEqual(['u2050.Cmd_HushPulse', 'u2050.Cmd_Guard', 'u2050.Cmd_GuardArea']);
    const hush = (JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: ObjectEntry[] }).entries.find((o) => o.id === 'u2050.Hush');
    expect(hush?.components.find((c) => c.type === 'silence')?.config).toEqual({ specialPower: 'u2050.Ability_HushPulse', radius: 200, seconds: 5 });
  });
});
