// Generals slice F12: one scenario per Fray ladder (packages/sim/scenarios/u2050/cards/fray-{standard,wreckers,ghost-cell,sky-rats}.json), each buying a card of every kind its ladder has: a unit card where the
// general adds a unit (Heap, Mirage, Buzzard: refused `prerequisites` before, trains after), a power card (Scrap Rain, Scrap Detonation, Turncoat, Locust Run) and a trait card (the stat it names changes on a unit
// standing from the start). A fifth, fray-sky-rats-cheap-rotors, pins Cheap Rotors' price change and the refund of a Gnat queued before the card. They run on the committed rules (every bound and recorded hash holds, and
// the replay from the command log is the same), a checkpoint taken after the cards are bought restores to the same hashes, and each fails, on a named check, with the grants of that kind of card taken out of the rules.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

type Any = Record<string, any>;
const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/cards');
const PACKS = join(REPO, 'content/packs');
const S = (name: string): string => join(DIR, `fray-${name}.json`);

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const isUnitGrant = (g: string): boolean => g.startsWith('u2050.Science_Unit_');
type Kind = 'unit' | 'power' | 'trait';
/** A packs directory holding a copy of the 2050 rules in which the Fray cards of `kind` grant nothing; returns how many cards lost their grant (a mutation that changes nothing proves nothing). */
function stripped(kind: Kind): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-cards-f12-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/sciences.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Any[] };
  let changed = 0;
  for (const s of doc.entries) {
    if (!String(s.id).startsWith('u2050.Science_Card_') || !((s.prerequisites ?? []) as string[]).includes('u2050.Science_Fray')) continue;
    const g = (s.grantsSciences ?? []) as string[];
    if (kind === 'unit' && g.length > 0 && g.every(isUnitGrant)) { delete s.grantsSciences; changed++; }
    if (kind === 'power' && g.length > 0 && !g.some(isUnitGrant)) { delete s.grantsSciences; changed++; }
    if (kind === 'trait' && s.grantsUpgrades !== undefined) { delete s.grantsUpgrades; changed++; }
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

const LADDERS = ['standard', 'wreckers', 'ghost-cell', 'sky-rats', 'sky-rats-cheap-rotors'] as const;

// scenario, the kind of card whose grant is taken out, how many Fray cards that is (unit 3, power 15, trait 30), and the check that must fail
const MUTATIONS: { scenario: string; kind: Kind; changed: number; failing: RegExp }[] = [
  { scenario: 'standard', kind: 'power', changed: 15, failing: /FAIL event: 0 specialPowerFired events, expected 1/ },
  { scenario: 'standard', kind: 'trait', changed: 30, failing: /FAIL object: rattlerA health 220 at tick 40, expected 241\.99\.\.242\.01/ },
  { scenario: 'wreckers', kind: 'unit', changed: 3, failing: /FAIL exists: a has 0 u2050\.Heap at tick 1700, expected 1/ },
  { scenario: 'wreckers', kind: 'power', changed: 15, failing: /FAIL event: 0 specialPowerFired events where \{"power":"u2050\.Power_ScrapDetonation"\}, expected 1/ },
  { scenario: 'wreckers', kind: 'trait', changed: 30, failing: /FAIL object: magpieA health 400 at tick 40, expected 479\.99\.\.480\.01/ },
  { scenario: 'ghost-cell', kind: 'unit', changed: 3, failing: /FAIL exists: a has 0 u2050\.Mirage at tick 1700, expected 1/ },
  { scenario: 'ghost-cell', kind: 'power', changed: 15, failing: /FAIL event: 0 specialPowerFired events where \{"power":"u2050\.Power_Turncoat"\}, expected 1/ },
  { scenario: 'ghost-cell', kind: 'trait', changed: 30, failing: /FAIL object: jackA health 90 at tick 40, expected 112\.49\.\.113\.01/ },
  { scenario: 'sky-rats', kind: 'unit', changed: 3, failing: /FAIL exists: a has 0 u2050\.Buzzard at tick 1400, expected 1/ },
  { scenario: 'sky-rats', kind: 'power', changed: 15, failing: /FAIL event: 0 specialPowerFired events where \{"power":"u2050\.Power_LocustRun"\}, expected 1/ },
  { scenario: 'sky-rats', kind: 'trait', changed: 30, failing: /FAIL object: gnatA health 110 at tick 40, expected 131\.99\.\.132\.01/ },
  { scenario: 'sky-rats-cheap-rotors', kind: 'trait', changed: 30, failing: /FAIL money: a money 99280 at tick 7, expected 99351\.5\.\.99352\.5/ },
];

describe('the Fray ladders\' cards on the real 2050 rules', () => {
  it('the five Fray scenarios pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...LADDERS.map(S), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('5 passed, 0 failed, 0 skipped');
    // the numbers the bounds pin (written out here, not read back from the files)
    expect(r.out).toMatch(/object: rattlerA health 242 at tick 40/); // Welded Plating: 220 plus 10 percent
    expect(r.out).toMatch(/object: magpieA health 480 at tick 40/); // Heap Armour: 400 plus 20 percent
    expect(r.out).toMatch(/object: jackA health 113 at tick 40/); // Quick Hands: 90 plus 25 percent
    expect(r.out).toMatch(/object: gnatA health 132 at tick 40/); // Rotor Plating: 110 plus 20 percent
    expect(r.out).toMatch(/object: ram5 health 265 at tick 1520/); // Scrap Detonation: 150 damage
    expect(r.out).toMatch(/player: a scrap 112 at tick 1000/); // 612 banked (three wrecks, 204 each at 1.3), 500 paid for the Heap
    expect(r.out).toMatch(/money: a money 99352 at tick 7/); // Cheap Rotors: a Gnat for 288 (400, less 10 percent, less 20 percent), not 360
    expect(r.out).toMatch(/money: a money 99712 at tick 9/); // the Gnat queued before the card refunds the 360 it paid
    expect(r.out).toMatch(/templateCount: a has 10 u2050\.LocustGnat at tick 1700/);
  }, 600_000);

  it('a checkpoint taken after the cards are bought restores to the same hashes, and the scenarios run on identically', () => {
    for (const [name, at] of [['standard', '13,40'], ['wreckers', '9,890'], ['ghost-cell', '9,111'], ['sky-rats', '12,486'], ['sky-rats-cheap-rotors', '7,9']] as const) {
      const r = cli([S(name), '--packs', PACKS, '--checkpoint-at', at, '--checkpoint-continue', '40']);
      expect(r.err, name).toBe('');
      expect(r.code, name).toBe(0);
      expect(r.out, name).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }
  }, 600_000);

  for (const m of MUTATIONS) {
    it(`${m.scenario}: fails, on the named check, when the grant of every ${m.kind} card is taken out`, () => {
      const { dir, changed } = stripped(m.kind);
      expect(changed, 'the mutation changed nothing: it would prove nothing').toBe(m.changed);
      const r = cli([S(m.scenario), '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  u2050.cards.fray-${m.scenario}`);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }
});
