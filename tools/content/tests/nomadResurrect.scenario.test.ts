// FI-6c-10 (the Nomad's Resurrect): each scenario of packages/sim/scenarios/u2050/units/fray named nomad-resurrect* runs twice, once on the committed rules (it must pass,
// every recorded hash holding) and once on a copy in which the mechanism is removed or loosened (it must fail, and a NAMED check must be the one that does).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/fray');
const PACKS = join(REPO, 'content/packs');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

interface Pack { objects: Any[]; factions: Any[] }

/** A copy of the 2050 rules with `edit` applied to the parsed objects and factions documents. */
function mutated(edit: (pack: Pack) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6c10-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const ffile = join(dir, 'u2050-rules/rules/factions.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  const f = JSON.parse(readFileSync(ffile, 'utf8')) as { entries: Any[] };
  edit({ objects: o.entries, factions: f.entries });
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  writeFileSync(ffile, JSON.stringify(f, null, 2));
  return dir;
}

const obj = (objects: Any[], id: string): Any => objects.find((x) => x.id === id)!;
const copyOf = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface Mutation { mutation: string; edit: (pack: Pack) => void; failing: RegExp }

const SCENARIOS: Record<string, Mutation[]> = {
  'nomad-resurrect.json': [
    {
      mutation: 'the Nomad has no resurrect component (Fray owns no Ram when the channel is over)',
      edit: ({ objects }) => { const o = obj(objects, 'u2050.Nomad'); o.components = o.components.filter((c: Any) => c.type !== 'resurrect'); },
      failing: /FAIL exists: a has 0 u2050\.Ram at tick 2010, expected 1/,
    },
    {
      mutation: 'the Nomad takes a structure wreck (the Depot has the vehicle kind and nothing is refused)',
      edit: ({ objects }) => {
        obj(objects, 'u2050.Depot').kinds.push('vehicle');
        obj(objects, 'u2050.Nomad').components.find((c: Any) => c.type === 'resurrect')!.config.refuseKinds = [];
      },
      failing: /FAIL event: 0 commandRejected events, expected 1/,
    },
  ],
  'nomad-resurrect-broken.json': [
    {
      mutation: 'the channel is one second (it is over before the move at tick 1900 can break it)',
      edit: ({ objects }) => { obj(objects, 'u2050.Nomad').components.find((c: Any) => c.type === 'resurrect')!.config.channelSeconds = 1; },
      failing: /FAIL exists: neutral has 0 u2050\.Wreck at tick 2100, expected 1/,
    },
  ],
};

const FILES = Object.keys(SCENARIOS).sort();

describe('the Fray 6c-10 Nomad Resurrect scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios the mutations below cover', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('nomad-resurrect') && f.endsWith('.json')).sort()).toEqual(FILES);
  });

  it('the Nomad has the power: 100 range, a 5 second channel, half health, and refuses aircraft, hero and structure templates', () => {
    const doc = JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: Any[] };
    const r = obj(doc.entries, 'u2050.Nomad').components.find((c: Any) => c.type === 'resurrect');
    expect(r.config).toMatchObject({ range: 100, channelSeconds: 5, healthFraction: 0.5, refuseKinds: ['aircraft', 'hero', 'structure'] });
  });

  it('the game weapon-bonus table holds the junk row: damage at 80%', () => {
    const doc = JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/gameData.json'), 'utf8')) as { entries: Any[] };
    expect(doc.entries[0].weaponBonuses.filter((b: Any) => b.condition === 'junk')).toEqual([{ condition: 'junk', field: 'damage', percent: 80 }]);
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('2 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2);
  }, 240_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const r = cli([join(DIR, file), '--packs', mutated(m.edit)]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.units.fray.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }

  it('a checkpoint taken inside the channel (1925) and after it (2010) restores to the same hashes and runs on identically', () => {
    const r = cli([join(DIR, 'nomad-resurrect.json'), '--packs', PACKS, '--checkpoint-at', '1000,1925,2010', '--checkpoint-continue', '90']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);

  // the persistence breaks: a save that leaves out the channel, or what the wreck was, fails at a checkpoint, naming the field
  it('a save that leaves out the channel fails at the checkpoint inside it, naming the resurrect component', () => {
    const r = cli([join(DIR, 'nomad-resurrect.json'), '--packs', PACKS, '--checkpoint-at', '1925', '--checkpoint-continue', '90', '--checkpoint-omit', 'resurrect.target']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL checkpoint at tick 1925: .*\(resurrect\)\.target/);
  }, 120_000);

  it('a save that leaves out what the wreck was fails at a checkpoint, naming the wreck', () => {
    const r = cli([join(DIR, 'nomad-resurrect.json'), '--packs', PACKS, '--checkpoint-at', '1000', '--checkpoint-continue', '1100', '--checkpoint-omit', 'wreck.deadTemplate']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL checkpoint at tick 1000: .*\(wreck\)\.deadTemplate/);
  }, 120_000);
});
