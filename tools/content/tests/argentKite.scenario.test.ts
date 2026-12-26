// The Kite carries the Mesh one hop past a pylon (docs/components/mesh.md). The scenario packages/sim/scenarios/u2050/argent/kite-carries-mesh.json runs on the committed 2050 rules (every
// check and every recorded hash holds), and again on a copy of the rules with the one thing changed (each must fail, and a NAMED check must be the one that does): the Kite without its way in
// through a pylon, and the Kite with a reach that lets it join through a Kite or straight from the Hub.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/argent/kite-carries-mesh.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed the Kite's Mesh aura; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutatedKite(edit: (aura: Component) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-kite-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const path = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(path, 'utf8')) as { entries: ObjectEntry[] };
  const kite = objects.entries.find((o) => o.id === 'u2050.Kite') as ObjectEntry;
  const changed = kite.components.filter((c) => c.type === 'aura').reduce((n, c) => n + edit(c), 0);
  writeFileSync(path, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

const CASES: { mutation: string; edit: (aura: Component) => number; failing: RegExp }[] = [{
  mutation: 'the Kite has no way in through a pylon (it joins through anchors alone, as on main)',
  edit: (a) => { const had = a.config['via'] !== undefined; delete a.config['via']; return had ? 1 : 0; },
  failing: /FAIL event: 0 weaponFired events where \{"source":"longbow1"\} in ticks 0\.\.40, expected 1\.\.\*/,
}, {
  mutation: 'the Kite\'s reach is 800, so a second Kite joins through the pylon too',
  edit: (a) => { a.config['reach'] = 800; return 1; },
  failing: /FAIL event: 1 weaponFired events where \{"source":"longbow2"\} in ticks 0\.\.40, expected 0/,
}, {
  mutation: 'the Kite\'s reach is 1000, so it joins from the Hub itself and the pylon\'s death takes nothing from it',
  edit: (a) => { a.config['reach'] = 1000; return 1; },
  failing: /FAIL travel: longbow1 walked [\d.]+ over ticks 201\.\.500, expected at least 30/,
}];

describe('the Kite carries the Mesh one hop past a pylon', () => {
  it('kite-carries-mesh.json passes on the committed rules', () => {
    const r = cli([FILE, '--packs', PACKS]);
    expect(r.out, r.out + r.err).toMatch(/1 passed, 0 failed/);
  }, 120_000);

  for (const c of CASES) {
    it(`kite-carries-mesh.json fails, on the named check, when ${c.mutation}`, () => {
      const { dir, changed } = mutatedKite(c.edit);
      expect(changed).toBeGreaterThan(0);
      const r = cli([FILE, '--packs', dir]);
      expect(r.code).not.toBe(0);
      expect(r.out).toMatch(c.failing);
    }, 120_000);
  }

  it('the committed Kite lists the Relay Pylon, and only it, to join through', () => {
    const objects = JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: ObjectEntry[] };
    const via = (id: string): unknown => objects.entries.find((o) => o.id === id)?.components.find((c) => c.type === 'aura')?.config['via'];
    expect(via('u2050.Kite')).toEqual(['u2050.RelayPylon']);
    for (const id of ['u2050.RelayPylon', 'u2050.CommandHub', 'u2050.ForwardRelay', 'u2050.Stratos']) expect(via(id), id).toBeUndefined();
  });
});
