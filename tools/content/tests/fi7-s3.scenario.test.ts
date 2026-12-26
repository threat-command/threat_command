// FI-7 S3 / superweapons v2, the Fray's Contagion (a computer virus that hits machines, not people) on the real 2050 rules (docs/components/contagion.md): packages/sim/scenarios/u2050/powers/fray/contagion.json runs on the committed rules (every bound and every recorded
// hash holds, and the run replays from its command log), then again on a copy of the rules with a mechanism removed or loosened. Each copy must fail, on a NAMED check:
//   - spread range 0: the second group (outside the cast radius) is never infected, so `second0..3` never die (the check `second group infected`: the objectDied events where victim is secondN).
//   - shutdown 0 (`disableSeconds` 0): the Ram is never shut down (the check `Ram shut down`: its disabled bit at tick 6390).
//   - the Ram counts as a soldier (it gains the `infantry` kind and loses `vehicle`): the virus ignores it (the check `Ram burned`: its health at the end).
// A checkpoint taken in the middle of the spread (45 ticks after the cast) and one in the middle of the infection (200 ticks after it) restore to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/powers/fray/contagion.json');
const PACKS = join(REPO, 'content/packs');
const CAST = 6330;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

interface Component { type: string; config: Record<string, unknown> }
interface Entry { id: string; kinds: string[]; components: Component[] }

/** A packs directory holding a copy of the 2050 rules after `edit` has changed the objects; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (entries: Entry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-contagion-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Entry[] };
  const changed = edit(doc.entries);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

describe('Contagion on the real 2050 rules', () => {
  it('passes on the committed rules, every bound and every recorded hash, and replays from its command log', () => {
    const r = cli([FILE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.fray.contagion');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the run and its replay
    // the numbers the plan pins: the machine crowd of 4 is dead within 15 s, the second group is reached by the spread, the Stalker robot dies, the Ram is shut down 3 s and burns exactly 240, the soldiers are unhurt
    for (let i = 0; i < 4; i++) expect(r.out).toContain(`1 objectDied events where {"victim":"first${i}"} in ticks ${CAST}..${CAST + 450}, expected 1`);
    for (let i = 0; i < 4; i++) expect(r.out).toContain(`1 objectDied events where {"victim":"second${i}"} in ticks ${CAST}..${CAST + 480}, expected 1`);
    expect(r.out).toContain(`1 objectDied events where {"victim":"stalker"} in ticks ${CAST}..${CAST + 450}, expected 1`);
    expect(r.out).toContain('object: ram disabled 1 at tick 6390, expected 1');
    expect(r.out).toContain('object: ram disabled 0 at tick 6440, expected 0');
    expect(r.out).toContain('object: ram health 175 at tick 6850, expected 175');
    for (let i = 0; i < 3; i++) expect(r.out).toContain(`object: levy${i} health 140 at tick 6850, expected 140`);
  }, 300_000);

  it('fails with the spread distance set to 0: the second group is never infected (named check: second group infected)', () => {
    const { dir, changed } = mutated((entries) => {
      let n = 0;
      for (const e of entries) for (const c of e.components) if (c.type === 'contagion') { c.config['spreadRange'] = 0; n++; }
      return n;
    });
    expect(changed, 'the mutation changed nothing: it would prove nothing').toBe(1);
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    for (let i = 0; i < 4; i++) expect(r.out).toContain(`FAIL event: 0 objectDied events where {"victim":"second${i}"} in ticks ${CAST}..${CAST + 480}, expected 1`);
    expect(r.out, 'the first crowd, which the cast itself infects, still dies').toContain('ok   event: 1 objectDied events where {"victim":"first3"}');
  }, 120_000);

  it('fails with the shutdown set to 0: the Ram is never shut down (named check: Ram shut down)', () => {
    const { dir, changed } = mutated((entries) => {
      let n = 0;
      for (const e of entries) for (const c of e.components) if (c.type === 'contagion') { c.config['disableSeconds'] = 0; n++; }
      return n;
    });
    expect(changed, 'the mutation changed nothing: it would prove nothing').toBe(1);
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL object: ram disabled 0 at tick 6390, expected 1');
  }, 120_000);

  it('fails with the Ram counted as a soldier (infantry kind, no vehicle kind): the virus ignores it (named check: Ram burned)', () => {
    const { dir, changed } = mutated((entries) => {
      let n = 0;
      for (const e of entries) if (e.id === 'u2050.Ram') { e.kinds = [...e.kinds.filter((k) => k !== 'vehicle'), 'infantry']; n++; }
      return n;
    });
    expect(changed).toBe(1);
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL object: ram health 415 at tick 6850, expected 175');
  }, 120_000);

  it('a checkpoint in the middle of the spread (45 ticks after the cast) and one in the middle of the infection (200 ticks after it) restore to the same hashes', () => {
    const r = cli([FILE, '--packs', PACKS, '--checkpoint-at', `${CAST + 45},${CAST + 200}`, '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 300_000);

  it('a checkpoint that leaves the live infections out fails (the infection record is saved state)', () => {
    const r = cli([FILE, '--packs', PACKS, '--checkpoint-at', `${CAST + 45}`, '--checkpoint-omit', 'contagion.live']);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`FAIL checkpoint at tick ${CAST + 45}`);
  }, 300_000);
});
