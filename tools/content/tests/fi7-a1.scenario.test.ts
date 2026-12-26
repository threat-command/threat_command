// FI-7 A1: Relay Drop, proved end to end on the real 2050 rules (packages/sim/scenarios/u2050/powers/argent/relay-drop.json; unit test packages/sim/tests/u2050/relayDrop.test.ts).
// The scenario runs on the committed rules (it must pass, every recorded hash matching) and then on copies of the rules with the mechanism taken away, each of which must fail on its named check:
//   - the Mesh's `anchors` row removed: the dropped pylon joins nothing, so `Mesh range at the front` fails (the Longbow has no range 500 and has to drive);
//   - the anchor's lifetime made unlimited: `range lost at 90 s` fails (the anchor never lapses, so the Longbow never has to drive again).
// A checkpoint inside the 90 seconds, at the lapse and after it restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/powers/argent/relay-drop.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Comp = { type: string; config: Record<string, unknown> };
type Obj = { id: string; components: Comp[] };

/** A copy of the 2050 rules with `edit` applied to every object, and how many components it changed. */
function packsWith(edit: (o: Obj) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-relay-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Obj[] };
  let changed = 0;
  for (const o of doc.entries) changed += edit(o);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

describe('Relay Drop on the real 2050 rules', () => {
  it('passes on the committed rules, every bound and every recorded hash, and replays from its command log', () => {
    const r = cli([FILE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.argent.relay-drop');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the run and its replay
  }, 120_000);

  it('fails when the Mesh has no `anchors` row: the Longbow has no Mesh range at the front and does not fire from where it stands', () => {
    const { dir, changed } = packsWith((o) => {
      let n = 0;
      for (const c of o.components) if (c.type === 'aura' && c.config['anchors'] !== undefined) { delete c.config['anchors']; n++; }
      return n;
    });
    expect(changed, 'the mutation changed no aura: it would prove nothing').toBeGreaterThanOrEqual(4); // Hub, Kite, Relay Pylon, Forward Relay
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL event: 0 weaponFired events where \{"source":"longbow"\} in ticks 70\.\.100, expected 1\.\.\*/); // Mesh range at the front
  }, 120_000);

  it('fails when the anchor never lapses: the anchor is still standing at tick 3000 and the Longbow keeps its range at tick 3100', () => {
    const { dir, changed } = packsWith((o) => {
      let n = 0;
      if (o.id !== 'u2050.RelayDropAnchor') return 0;
      for (const c of o.components) if (c.type === 'lifetime') { c.config['minLifetimeMs'] = 100_000_000; c.config['maxLifetimeMs'] = 100_000_000; n++; }
      return n;
    });
    expect(changed, 'the mutation found no anchor lifetime: it would prove nothing').toBe(1);
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL exists: a has 1 u2050\.RelayDropAnchor at tick 3000, expected 0/);
    expect(r.out).toMatch(/FAIL travel: longbow walked 0 over ticks 3110\.\.3500, expected at least 20/); // range lost at 90 s
  }, 120_000);

  it('a checkpoint inside the 90 seconds (ticks 70 and 1500), at the lapse (2750) and after it (3300) restores to the same hashes', () => {
    const r = cli([FILE, '--packs', PACKS, '--checkpoint-at', '70,1500,2750,3300', '--checkpoint-continue', '30']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});
