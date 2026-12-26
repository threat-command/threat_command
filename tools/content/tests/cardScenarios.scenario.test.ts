// Generals slice L3b: one scenario per Argent ladder (packages/sim/scenarios/u2050/cards/{standard,skyward,hardlight,netrunner}.json), each buying one card of every kind its ladder has: a unit card
// where the ladder has one (Canopy, Rookery: refused before, trains after, for that general only), a power card (refused `noScience` before, fires after) and a trait card (the stat it names changes on a unit standing
// from the start). Skyward's Stratos is a start unit since the armed Stratos (2026-12-13), so its ladder has no unit card. They run on the committed rules (every bound and recorded hash holds, and the replay from the command log is the same), a checkpoint taken after the cards are bought restores
// to the same hashes, and each fails, on a named check, with the grants of that kind of card taken out of the rules.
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
const S = (name: string): string => join(DIR, `${name}.json`);

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const isUnitGrant = (g: string): boolean => g.startsWith('u2050.Science_Unit_');
type Kind = 'unit' | 'power' | 'trait';
/** A packs directory holding a copy of the 2050 rules in which the cards of `kind` grant nothing; returns how many cards lost their grant (a mutation that changes nothing proves nothing). */
function stripped(kind: Kind, faction = 'u2050.Science_Argent'): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-cards-l3b-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/sciences.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Any[] };
  let changed = 0;
  for (const s of doc.entries) {
    if (!String(s.id).startsWith('u2050.Science_Card_') || !((s.prerequisites ?? []) as string[]).includes(faction)) continue;
    const g = (s.grantsSciences ?? []) as string[];
    if (kind === 'unit' && g.length > 0 && g.every(isUnitGrant)) { delete s.grantsSciences; changed++; }
    if (kind === 'power' && g.length > 0 && !g.some(isUnitGrant)) { delete s.grantsSciences; changed++; }
    if (kind === 'trait' && s.grantsUpgrades !== undefined) { delete s.grantsUpgrades; changed++; }
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

const LADDERS = ['standard', 'skyward', 'hardlight', 'netrunner'] as const;

// scenario, the kind of card whose grant is taken out, how many cards that is, and the check that must be the one to fail
const MUTATIONS: { scenario: string; kind: Kind; changed: number; failing: RegExp }[] = [
  { scenario: 'standard', kind: 'power', changed: 16, failing: /FAIL event: 0 specialPowerFired events, expected 1/ },
  { scenario: 'standard', kind: 'trait', changed: 30, failing: /FAIL object: sabre health 240 at tick 40, expected 263\.99\.\.264\.01/ },
  { scenario: 'skyward', kind: 'power', changed: 16, failing: /FAIL event: 0 specialPowerFired events where \{"power":"u2050\.Power_RelayDrop"\}, expected 1/ },
  { scenario: 'skyward', kind: 'trait', changed: 30, failing: /FAIL object: talonA health 173 at tick 40, expected 202\.\.203\.5/ },
  { scenario: 'hardlight', kind: 'unit', changed: 2, failing: /FAIL exists: a has 0 u2050\.Canopy at tick 2000, expected 1/ },
  { scenario: 'hardlight', kind: 'power', changed: 16, failing: /FAIL event: 0 specialPowerFired events where \{"power":"u2050\.Power_Blind"\}, expected 1/ },
  { scenario: 'hardlight', kind: 'trait', changed: 30, failing: /FAIL object: railA health 700 at tick 40, expected 839\.99\.\.840\.01/ },
  { scenario: 'netrunner', kind: 'unit', changed: 2, failing: /FAIL exists: a has 0 u2050\.Rookery at tick 1500, expected 1/ },
  { scenario: 'netrunner', kind: 'power', changed: 16, failing: /FAIL event: 0 specialPowerFired events where \{"power":"u2050\.Power_TotalNetwork"\}, expected 1/ },
  { scenario: 'netrunner', kind: 'trait', changed: 30, failing: /FAIL object: droneA health 90 at tick 40, expected 112\.\.113\.5/ },
];

describe('the Argent ladders\' cards on the real 2050 rules', () => {
  it('the four ladder scenarios pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...LADDERS.map(S), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('4 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(8); // each run and its replay
    // the numbers the bounds pin (written out here, not read back from the files)
    expect(r.out).toMatch(/object: sabre health 264 at tick 40/); // Hardened Plating: 240 plus 10 percent
    expect(r.out).toMatch(/object: talonA health 203 at tick 40/); // Air Superiority: 173 plus 30
    expect(r.out).toMatch(/object: talonC health 150 at tick 40/); // the player with no general keeps 150
    expect(r.out).toMatch(/object: railA health 840 at tick 40/); // Bulwark: 700 plus 20 percent
    expect(r.out).toMatch(/object: droneA health 113 at tick 40/); // Drone Plating: 90 plus 25 percent
    expect(r.out).toMatch(/exists: a has 1 u2050\.Stratos at tick 1500/);
    expect(r.out).toMatch(/exists: c has 0 u2050\.Stratos at tick 1500/);
  }, 600_000);

  it('a checkpoint taken after the cards are bought restores to the same hashes, and the scenarios run on identically', () => {
    for (const [name, at] of [['standard', '13,40'], ['skyward', '25,60,430'], ['hardlight', '9,1861'], ['netrunner', '9,111,610']] as const) {
      const r = cli([S(name), '--packs', PACKS, '--checkpoint-at', at, '--checkpoint-continue', '40']);
      expect(r.err, name).toBe('');
      expect(r.code, name).toBe(0);
      expect(r.out, name).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }
  }, 600_000);

  for (const m of MUTATIONS) {
    it(`${m.scenario}: fails, on the named check, when the grant of every ${m.kind} card is taken out`, () => {
      const { dir, changed } = stripped(m.kind);
      expect(changed, 'the mutation changed nothing: it would prove nothing').toBe(m.changed); // Argent's ladders only (the stripper keys on the Argent science): unit 2, power 16, trait 30
      const r = cli([S(m.scenario), '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  u2050.cards.${m.scenario}`);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }
});
