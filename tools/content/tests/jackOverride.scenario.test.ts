// FI-6c-3 (the Jack's Override on machines; upkeep follows the faction): each scenario of packages/sim/scenarios/u2050/units/fray named jack-* runs twice, once on the committed rules (it must pass,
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
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6c3-'));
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
  'jack-override.json': [
    {
      mutation: 'the Stalker has no machine kind',
      edit: ({ objects }) => { const o = obj(objects, 'u2050.Stalker'); o.kinds = o.kinds.filter((k: string) => k !== 'machine'); },
      failing: /FAIL owner: st is owned by b at tick 1850, expected a/,
    },
    {
      mutation: 'the Jack takes any kind (its override has no requireKinds)',
      edit: ({ objects }) => { const o = obj(objects, 'u2050.Jack'); o.components.find((c: Any) => c.type === 'override')!.config.requireKinds = []; },
      failing: /FAIL owner: sb is owned by a at tick 1450, expected b/,
    },
  ],
  'jack-upkeep.json': [
    {
      mutation: 'Fray runs upkeep (its faction is given brown-out tiers, so a machine it holds draws from Fray)',
      edit: ({ factions }) => { const f = factions.find((x: Any) => x.id === 'u2050.FactionFray')!; f.brownoutTiers = copyOf({ fireDeficit: 4, offlineDeficit: 8 }); },
      failing: /FAIL player: a energyConsumption 2 at tick 1850, expected 0/,
    },
  ],
};

const FILES = Object.keys(SCENARIOS).sort();

describe('the Fray 6c-3 Jack Override scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios the mutations below cover', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('jack-') && f.endsWith('.json')).sort()).toEqual(FILES);
  });

  it('the Null Directive units, the Kite, the Shrike, the Tick, the Trojan and the Conductor drone are machines; the Sabre is not', () => {
    const doc = JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: Any[] };
    const kinds = (id: string): string[] => obj(doc.entries, id).kinds;
    for (const id of ['u2050.Stalker', 'u2050.Phalanx', 'u2050.Herald', 'u2050.Mandate', 'u2050.Kite', 'u2050.Shrike', 'u2050.Tick', 'u2050.Trojan', 'u2050.SwarmDrone']) {
      expect(kinds(id)).toContain('machine');
    }
    expect(kinds('u2050.Sabre')).not.toContain('machine');
    expect(kinds('u2050.Ram')).not.toContain('machine');
  });

  it('the Jack has the override on machines: 200 range, 30 seconds, no other kind', () => {
    const doc = JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: Any[] };
    const ov = obj(doc.entries, 'u2050.Jack').components.find((c: Any) => c.type === 'override');
    expect(ov.config).toMatchObject({ range: 200, seconds: 30, requireKinds: ['machine'], excludeKinds: [] });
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

  it('a checkpoint taken inside the turn (and after it) restores to the same hashes and runs on identically', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--checkpoint-at', '1500,1850,2350', '--checkpoint-continue', '90']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
  }, 240_000);
});
