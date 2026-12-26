// FI-6b-7: the Hark's seismic detector and the Flint's rough field, proved end to end on the real 2050 rules (docs/components/stealth-detector.md, docs/components/rough-field.md). Each scenario of
// packages/sim/scenarios/u2050/units/kiln-6b7 runs on the committed rules (it must pass, every recorded hash holding, and replay from its command log) and again on a copy in which the item it proves is
// taken out (it must fail, on a named check). The last block writes the two new config keys onto Zero Hour objects and requires a Zero Hour result to change (skipped when no stock import is present).
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { realPacks } from '../../../tests/realData';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/kiln-6b7');
const PACKS = join(REPO, 'content/packs');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A packs directory holding a copy of the 2050 rules with `edit` applied to the parsed object entries. */
function mutated(edit: (objects: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6b7-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Any[] };
  edit(doc.entries);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return dir;
}

const obj = (objects: Any[], id: string): Any => objects.find((x) => x.id === id)!;
const jetAi = (o: Any): Any => o.components.find((c: Any) => c.type === 'ai.jet')!;

const MUTATIONS: Record<string, { mutation: string; edit: (objects: Any[]) => void; failing: RegExp }> = {
  'hark-seismic.json': {
    mutation: 'the Hark\'s detector loses movingOnly',
    edit: (objects) => { delete obj(objects, 'u2050.Hark').components.find((c: Any) => c.type === 'stealthDetector')!.config.movingOnly; },
    failing: /FAIL stealth: a perceives kt as detected at tick 200, expected stealthed/,
  },
  'flint-rough-field.json': {
    mutation: 'the Flint\'s ai.jet loses roughField',
    edit: (objects) => { delete jetAi(obj(objects, 'u2050.Flint')).config.roughField; },
    failing: /FAIL event: 0 weaponFired events where \{"source":"jet"\} in ticks 581\.\.760, expected 4/,
  },
};

/** The third scenario, the Airstrip within reach, has no data mutation: it is the control (the rule must not fire there), broken by the controller's own distance test (see the report's source mutation). */
const FILES = [...Object.keys(MUTATIONS), 'flint-rough-field-airstrip.json'].sort();

describe('the Hark\'s seismic detector and the Flint\'s rough field on the real 2050 rules', () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()).toEqual(FILES);
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([DIR, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of FILES) expect(r.out, f).toContain(`PASS  u2050.units.kiln.${f.replace('.json', '')}`);
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(6); // the hash line and the replay line of each of the three
  }, 240_000);

  for (const [f, m] of Object.entries(MUTATIONS)) {
    it(`${f} fails when ${m.mutation}, on the named check`, () => {
      const r = cli([join(DIR, f), '--packs', mutated(m.edit)]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  u2050.units.kiln.${f.replace('.json', '')}`);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }

  it('checkpoints taken mid-landing, mid-reload and mid-rise restore to the same hashes and run on identically', () => {
    const r = cli([join(DIR, 'flint-rough-field.json'), join(DIR, 'hark-seismic.json'), '--packs', PACKS, '--checkpoint-at', '100,220,260,450,570,600', '--checkpoint-continue', '200']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
  }, 240_000);
});

// ---- Zero Hour safety ----------------------------------------------------------------------------------------------------------------------------------------------------------------------
// The two keys are 2050's. Written onto Zero Hour objects they must change a Zero Hour result, which shows the sim reads them only where the 2050 data puts them, and that without them nothing moves.
const zh = realPacks({ label: 'Zero Hour stock import (the 6b-7 safety mutations)', need: ['zh-rules/rules/objects.json'] });
const ZH_SCENARIOS = join(REPO, 'packages/sim/scenarios/zh');

/** A copy of the stock import whose rules write `edit` onto every matching component; the other packs are linked. */
function zhMutated(edit: (c: Any) => boolean): { dir: string; edited: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-zh-6b7-'));
  for (const name of readdirSync(zh.dir)) {
    if (name === 'zh-rules') cpSync(zh.path(name), join(dir, name), { recursive: true });
    else symlinkSync(zh.path(name), join(dir, name));
  }
  const file = join(dir, 'zh-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Any[] };
  let edited = 0;
  for (const o of doc.entries) for (const c of o.components ?? []) if (edit(c)) edited++;
  writeFileSync(file, JSON.stringify(doc));
  return { dir, edited };
}

describe.skipIf(zh.skip)('Zero Hour results change when the 2050 keys are written onto Zero Hour objects', () => {
  it('the stock import is there', () => {
    expect(zh.have, zh.reason).toBe(true);
  });

  it('movingOnly on every Zero Hour detector changes the final hash of the China stealth scenario and fails it', () => {
    const { dir, edited } = zhMutated((c) => (c.type === 'stealthDetector' ? ((c.config.movingOnly = true), true) : false));
    expect(edited).toBeGreaterThan(50);
    const file = join(ZH_SCENARIOS, 'm6b-b-stealth.json');
    expect(existsSync(file)).toBe(true);
    const base = cli([file, '--packs', zh.dir]);
    expect(base.code).toBe(0);
    expect(base.out).toContain('final hash a9e4ad7b');
    const mut = cli([file, '--packs', dir]);
    expect(mut.code).toBe(1);
    expect(mut.out).toContain('final hash 813a976f');
  }, 240_000);

  it('roughField (with fieldLanding) on every Zero Hour jet changes the final hash of the stealth-fighter scenario and fails it', () => {
    const { dir, edited } = zhMutated((c) => (c.type === 'ai.jet' ? ((c.config.fieldLanding = true), (c.config.roughField = true), true) : false));
    expect(edited).toBeGreaterThan(5);
    const file = join(ZH_SCENARIOS, 'm6b-b-stealth-fighter.json');
    expect(existsSync(file)).toBe(true);
    const base = cli([file, '--packs', zh.dir]);
    expect(base.code).toBe(0);
    expect(base.out).toContain('final hash 12329d55');
    const mut = cli([file, '--packs', dir]);
    expect(mut.code).toBe(1);
    expect(mut.out).toContain('final hash cafa2f9b');
  }, 600_000);
});
