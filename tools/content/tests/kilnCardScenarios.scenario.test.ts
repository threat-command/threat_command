// Kiln K13: one scenario per Kiln ladder (packages/sim/scenarios/u2050/cards/kiln-{standard,ironclad,host,firestorm}.json), each buying one card of every kind its ladder has (a unit card where the
// ladder has one: the Crucible, the Stoker, the Cinder, refused before and for the other general; a power card, refused `noScience` before and fired after; a trait card, the stat it names
// changes), and one per capstone the two new powers need (powers/kiln/unbroken.json, total-mobilisation.json). They run on the committed rules (every bound and recorded hash holds, and the replay
// from the command log is the same), a checkpoint taken after the cards are bought restores to the same hashes, and each fails, on a named check, with one mechanism taken out of the rules.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const CARDS = join(REPO, 'packages/sim/scenarios/u2050/cards');
const KILN = join(REPO, 'packages/sim/scenarios/u2050/powers/kiln');
const PACKS = join(REPO, 'content/packs');
const LADDER = (name: string): string => join(CARDS, `kiln-${name}.json`);
const UNBROKEN = join(KILN, 'unbroken.json');
const MOBILISE = join(KILN, 'total-mobilisation.json');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Kind = 'unit' | 'power' | 'trait';

/** A copy of the 2050 rules, edited by `edit` over the parsed `file` (it returns how many things it changed: 0 would prove nothing). */
function mutated(file: 'sciences' | 'objects', edit: (entries: Any[]) => number, expected: number): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-kiln-cards-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const path = join(dir, `u2050-rules/rules/${file}.json`);
  const doc = JSON.parse(readFileSync(path, 'utf8')) as { entries: Any[] };
  expect(edit(doc.entries), 'the mutation changed a different number of things: it would prove nothing').toBe(expected);
  writeFileSync(path, JSON.stringify(doc, null, 2));
  return dir;
}

/** The wrapper science ids of the Kiln ladders' cards of `kind`, from generals.json (`Science_Card_<Ladder>_R<rank>_<Card name without spaces and hyphens>`). */
function kilnCardIds(kind: Kind): string[] {
  const file = JSON.parse(readFileSync(join(REPO, 'tools/content/generals.json'), 'utf8')) as { cards: Record<string, { kind: Kind }>; ladders: { faction: string; general: string | null; ranks: Record<string, string[]> }[] };
  const ids: string[] = [];
  for (const l of file.ladders.filter((x) => x.faction === 'kiln')) {
    const ladder = l.general === null ? 'Standard' : l.general[0]!.toUpperCase() + l.general.slice(1);
    for (const [rank, names] of Object.entries(l.ranks)) for (const n of names) if (file.cards[n]!.kind === kind) ids.push(`u2050.Science_Card_${ladder}_R${rank}_${n.replace(/[^A-Za-z0-9]/g, '')}`);
  }
  return ids;
}

/** The Kiln cards of `kind` lose their grant (the Argent ladders are left alone, so the count is Kiln's own). */
const stripKilnCards = (kind: Kind, expected: number): string => {
  const ids = new Set(kilnCardIds(kind));
  return mutated('sciences', (entries) => {
    let changed = 0;
    for (const s of entries) {
      if (!ids.has(String(s['id']))) continue;
      if (kind === 'trait') delete s['grantsUpgrades']; else delete s['grantsSciences'];
      changed++;
    }
    return changed;
  }, expected);
};

/** Every `type` component is taken off the objects that carry it. */
const dropComponent = (type: string, expected: number): string => mutated('objects', (entries) => {
  let changed = 0;
  for (const e of entries) {
    const comps = (e['components'] ?? []) as Any[];
    const n = comps.length;
    e['components'] = comps.filter((c) => c['type'] !== type);
    changed += n - e['components'].length;
  }
  return changed;
}, expected);

const MUTATIONS: { scenario: string; kind: Kind; changed: number; failing: RegExp }[] = [
  { scenario: 'standard', kind: 'power', changed: 17, failing: /FAIL event: 0 specialPowerFired events, expected 1/ },
  { scenario: 'standard', kind: 'trait', changed: 28, failing: /FAIL upgrade: a lacks u2050\.Upgrade_TraitForgedPlating at tick 40, expected owned/ },
  { scenario: 'ironclad', kind: 'unit', changed: 3, failing: /FAIL event: 0 productionStarted events where \{"ref":"u2050\.Crucible"\}, expected 1/ },
  { scenario: 'ironclad', kind: 'power', changed: 17, failing: /FAIL event: 0 specialPowerFired events, expected 1/ },
  { scenario: 'ironclad', kind: 'trait', changed: 28, failing: /FAIL upgrade: a lacks u2050\.Upgrade_TraitIronColumn at tick 40, expected owned/ },
  { scenario: 'host', kind: 'unit', changed: 3, failing: /FAIL event: 0 productionStarted events where \{"ref":"u2050\.Stoker"\}, expected 1/ },
  { scenario: 'host', kind: 'power', changed: 17, failing: /FAIL event: 0 specialPowerFired events, expected 1/ },
  { scenario: 'host', kind: 'trait', changed: 28, failing: /FAIL object: levyA health 168 at tick 40, expected 188\.99\.\.189\.01/ },
  { scenario: 'firestorm', kind: 'unit', changed: 3, failing: /FAIL event: 0 productionStarted events where \{"ref":"u2050\.Cinder"\}, expected 1/ },
  { scenario: 'firestorm', kind: 'power', changed: 17, failing: /FAIL event: 0 specialPowerFired events, expected 1/ },
];

describe('the Kiln ladders\' cards on the real 2050 rules', () => {
  it('the four ladder scenarios and the two capstone scenarios pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...['standard', 'ironclad', 'host', 'firestorm'].map(LADDER), UNBROKEN, MOBILISE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('6 passed, 0 failed, 0 skipped');
    // the numbers the bounds pin (written out here, not read back from the files)
    expect(r.out).toMatch(/upgrade: a owns u2050\.Upgrade_TraitForgedPlating at tick 40/); // Forged Plating is heat armour now: owned after the card, and the Standard Ram's health stays 415
    expect(r.out).toMatch(/object: ramA health 415 at tick 40/); // Ironclad has no vehicle health of its own now; Iron Column adds heat armour, not health
    expect(r.out).toMatch(/upgrade: a owns u2050\.Upgrade_TraitIronColumn at tick 40/);
    expect(r.out).toMatch(/object: ramC health 415 at tick 40/); // the player with no general has the same 415
    expect(r.out).toMatch(/object: levyA health 189 at tick 40/); // Infantry Plate and the Host: 140 plus 15 and 20 percent
    expect(r.out).toMatch(/object: flintA health 322 at tick 790/); // Hot Wings: a Veteran Flint, 280 plus 15 percent
    expect(r.out).toMatch(/object: ramA health 1 at tick 560/); // Unbroken: a Ram the Sabres have shot to the floor stands at 1
    expect(r.out).toMatch(/exists: c has 0 u2050\.Ram at tick 560/); // the control Ram, with no card, is dead
    expect(r.out).toMatch(/exists: a has 0 u2050\.Ram at tick 800/); // and the carded one dies once the power is over
    expect(r.out).toMatch(/templateCount: a has 27 u2050\.Levy at tick 1990/); // Total Mobilisation: nine free batches of three
    expect(r.out).toMatch(/templateCount: c has 0 u2050\.Levy at tick 400/);
  }, 900_000);

  it('a checkpoint taken after the cards are bought restores to the same hashes, and the scenarios run on identically', () => {
    for (const [file, at] of [[LADDER('standard'), '13,40'], [LADDER('ironclad'), '14,40'], [LADDER('host'), '14,40'], [LADDER('firestorm'), '17,430'], [UNBROKEN, '7,300,600'], [MOBILISE, '7,200,1000']] as const) {
      const r = cli([file, '--packs', PACKS, '--checkpoint-at', at, '--checkpoint-continue', '40']);
      expect(r.err, file).toBe('');
      expect(r.code, file).toBe(0);
      expect(r.out, file).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }
  }, 900_000);

  for (const m of MUTATIONS) {
    it(`${m.scenario}: fails, on the named check, when the grant of every Kiln ${m.kind} card is taken out`, () => {
      const dir = stripKilnCards(m.kind, m.changed);
      const r = cli([LADDER(m.scenario), '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  u2050.cards.kiln-${m.scenario}`);
      expect(r.out).toMatch(m.failing);
    }, 180_000);
  }

  it('firestorm: fails, on the Veteran Flint, when the aircraft carry no Hot Wings veterancy (a start-veterancy trait is a gated component, not a granted upgrade)', () => {
    const dir = mutated('objects', (entries) => {
      let changed = 0;
      for (const e of entries) {
        const comps = (e['components'] ?? []) as Any[];
        const keep = comps.filter((c) => !(c['type'] === 'onCreate.veterancy' && String(c['config']['scienceRequired']).endsWith('_HotWings')));
        changed += comps.length - keep.length;
        e['components'] = keep;
      }
      return changed;
    }, 3);
    const r = cli([LADDER('firestorm'), '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL object: flintA health 280 at tick 790, expected 321\.99\.\.322\.01/);
  }, 180_000);

  it('Unbroken fails, on the Ram that should stand at 1, when the vehicles carry no `unbroken` marker', () => {
    const dir = dropComponent('unbroken', 13);
    const r = cli([UNBROKEN, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL object: ramA health unavailable at tick 560, expected 0\.99\.\.1\.01/);
  }, 180_000);

  it('Total Mobilisation fails, on the Levy count, when the producers carry no `mobilise` marker', () => {
    const dir = dropComponent('mobilise', 3);
    const r = cli([MOBILISE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL templateCount: a has 0 u2050\.Levy at tick 300, expected 6\.\.6/);
  }, 180_000);
});
