// Card B2, a second job for three anti-air units (docs/components/aa-point-defense.md, docs/components/overwatch.md): each unit's scenario in packages/sim/scenarios/u2050/argent/ runs on the
// committed rules (every check and recorded hash holds), and again on a copy of the rules with the one thing taken out (it must fail, and a NAMED check must be the one that does).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/argent');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-b2-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const changed = edit(objects.entries);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

const unit = (objects: ObjectEntry[], id: string): ObjectEntry => objects.find((o) => o.id === id) as ObjectEntry;

interface Case { mutation: string; edit: (objects: ObjectEntry[]) => number; failing: RegExp }

function suite(title: string, file: string, cases: Case[]): void {
  describe(title, () => {
    it('passes on the committed rules', () => {
      const r = cli([join(DIR, file), '--packs', PACKS]);
      expect(r.out, r.out + r.err).toMatch(/1 passed, 0 failed/);
    }, 120_000);
    for (const c of cases) {
      it(`fails, on the named check, when ${c.mutation}`, () => {
        const { dir, changed } = mutated(c.edit);
        expect(changed).toBeGreaterThan(0);
        const r = cli([join(DIR, file), '--packs', dir]);
        expect(r.code).not.toBe(0);
        expect(r.out).toMatch(c.failing);
      }, 120_000);
    }
  });
}

suite('the Lumen shoots shells down when no aircraft is near, and leaves them when one is', 'lumen-point-defence.json', [{
  mutation: 'the Lumen has no point defence, so every shell lands',
  edit: (objects) => { const l = unit(objects, 'u2050.Lumen'); const n = l.components.length; l.components = l.components.filter((c) => c.type !== 'aaPointDefense'); return n - l.components.length; },
  failing: /FAIL event: 0 weaponFired events where \{"source":"lumen1","weapon":"u2050\.Weapon_LumenShot"\}, expected 3/,
}, {
  mutation: 'its point defence ignores aircraft (the clear radius is nothing), so it shoots a shell down with the Bison beside it',
  edit: (objects) => { let n = 0; for (const c of unit(objects, 'u2050.Lumen').components) if (c.type === 'aaPointDefense') { c.config['clearRange'] = 1; n++; } return n; },
  failing: /FAIL event: [1-9]\d* weaponFired events where \{"source":"lumen2","weapon":"u2050\.Weapon_LumenShot"\}, expected 0/,
}]);

suite('the Packet pays its rocket to shoot a shell down when no aircraft is near, and leaves the shells when one is', 'packet-point-defence.json', [{
  mutation: 'the Packet has no point defence, so every shell lands',
  edit: (objects) => { const p = unit(objects, 'u2050.Packet'); const n = p.components.length; p.components = p.components.filter((c) => c.type !== 'aaPointDefense'); return n - p.components.length; },
  failing: /FAIL event: 0 weaponFired events where \{"source":"packet1","weapon":"u2050\.Weapon_PacketShot"\}, expected 1/,
}, {
  mutation: 'its shot is free (no rocket spent), so it stops every shell of the volley',
  edit: (objects) => { let n = 0; for (const c of unit(objects, 'u2050.Packet').components) if (c.type === 'aaPointDefense') { c.config['slot'] = null; n++; } return n; },
  failing: /FAIL event: [2-9] weaponFired events where \{"source":"packet1","weapon":"u2050\.Weapon_PacketShot"\}, expected 1/,
}, {
  mutation: 'its point defence ignores aircraft (the clear radius is nothing), so it shoots a shell down with the Bison near',
  edit: (objects) => { let n = 0; for (const c of unit(objects, 'u2050.Packet').components) if (c.type === 'aaPointDefense') { c.config['clearRange'] = 1; n++; } return n; },
  failing: /FAIL event: [1-9]\d* weaponFired events where \{"source":"packet2","weapon":"u2050\.Weapon_PacketShot"\}, expected 0/,
}]);

const overwatch = (objects: ObjectEntry[]): Component[] => unit(objects, 'u2050.Lancer').components.filter((c) => c.type === 'overwatch');

suite('the Lancer on Overwatch lands the doubled missile on a vehicle and ignores an infantryman', 'lancer-ambush.json', [{
  mutation: 'Overwatch has no ground kinds (the old rule: aircraft only), so the vehicle is left alone',
  edit: (objects) => { const c = overwatch(objects); for (const x of c) x.config['groundKinds'] = []; return c.length; },
  failing: /FAIL object: fa health 265 at tick 200, expected 154\.99\.\.155\.01/,
}, {
  mutation: 'Overwatch takes infantry as well as vehicles, so it fires at the Tinker',
  edit: (objects) => { const c = overwatch(objects); for (const x of c) x.config['groundKinds'] = ['vehicle', 'infantry']; return c.length; },
  failing: /FAIL object: fb health (unavailable|[0-6]?\d(\.\d+)?) at tick 400, expected 79\.99\.\.80\.01/,
}, {
  mutation: 'the stance never primes (the wait is an hour), so the first missile at the vehicle is plain',
  edit: (objects) => { const c = overwatch(objects); for (const x of c) x.config['primeSeconds'] = 3600; return c.length; },
  failing: /FAIL object: fa health 210 at tick 200, expected 154\.99\.\.155\.01/,
}]);
