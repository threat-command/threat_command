// The Null Directive Blackout on the real 2050 rules (WP7, docs/components/blackout.md): the three scenarios packages/sim/scenarios/u2050/power/blackout-*.json run on the committed rules
// (every bound and recorded hash holds), and each runs again on a copy of the rules with a mechanism changed in the DATA (it must fail, and a NAMED check must be the one that does).
// The mutations that live in code are listed at the bottom with the check each one breaks (run by hand when the code is changed).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/power');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

interface Component { type: string; config: Record<string, unknown> }
interface Entry { id: string; kinds: string[]; components: Component[] }
interface Power { id: string; reloadMs: number }
interface Command { id: string; options: string[] }
interface CommandSet { id: string; slots: { slot: number; command: string }[] }
type Edit = (objects: { entries: Entry[] }, powers: { entries: Power[] }, rest: { commands: { entries: Command[] }; commandSets: { entries: CommandSet[] } }) => number;

/** A packs directory holding a copy of the 2050 rules after `edit` has changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: Edit): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-blackout-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = (n: string): string => join(dir, `u2050-rules/rules/${n}.json`);
  const objects = JSON.parse(readFileSync(file('objects'), 'utf8')) as { entries: Entry[] };
  const powers = JSON.parse(readFileSync(file('specialPowers'), 'utf8')) as { entries: Power[] };
  const commands = JSON.parse(readFileSync(file('commands'), 'utf8')) as { entries: Command[] };
  const commandSets = JSON.parse(readFileSync(file('commandSets'), 'utf8')) as { entries: CommandSet[] };
  const changed = edit(objects, powers, { commands, commandSets });
  writeFileSync(file('objects'), JSON.stringify(objects, null, 2));
  writeFileSync(file('specialPowers'), JSON.stringify(powers, null, 2));
  writeFileSync(file('commands'), JSON.stringify(commands, null, 2));
  writeFileSync(file('commandSets'), JSON.stringify(commandSets, null, 2));
  return { dir, changed };
}

/** Sets one field of the Blackout structure's power module. */
const blackoutSetting = (field: string, value: unknown) => (objects: { entries: Entry[] }): number => {
  let n = 0;
  for (const o of objects.entries) if (o.id === 'u2050.Blackout') for (const c of o.components) if (c.type === 'power.blackout') { c.config[field] = value; n++; }
  return n;
};
/** Takes one category out of the Blackout (its kinds and components emptied). */
const dropCategory = (id: string) => (objects: { entries: Entry[] }): number => {
  let n = 0;
  for (const o of objects.entries) if (o.id === 'u2050.Blackout') {
    for (const c of o.components) if (c.type === 'power.blackout') for (const cat of c.config['categories'] as { id: string; anyKind: string[]; anyComponent: string[] }[]) if (cat.id === id) { cat.anyKind = []; cat.anyComponent = []; n++; }
  }
  return n;
};

const SCENARIOS: Record<string, { mutation: string; edit: Edit; failing: RegExp }[]> = {
  'blackout-all-factions.json': [{
    // Kiln's Rotary Turret draws power now (Kiln item B), so the grid cut browns it out whatever the category says; Fray has no grid, so its Flak Nest is off by the category alone
    mutation: "the Blackout switches off no defence whatever its power (Fray's Flak Nest keeps firing; Kiln's turret would stay on only with its grid)",
    edit: dropCategory('defences'),
    failing: /FAIL object: fn disabled 0 at tick 4600, expected true/,
  }, {
    mutation: 'the Blackout lasts 9 s instead of 10',
    edit: blackoutSetting('seconds', 9),
    failing: /FAIL object: rt disabled 0 at tick 4899, expected true/,
  }, {
    mutation: 'the power recharges in 240 s like the other superweapons',
    edit: (_o, powers) => {
      let n = 0;
      for (const p of powers.entries) if (p.id === 'u2050.Power_Blackout') { p.reloadMs = 240000; n++; }
      return n;
    },
    failing: /FAIL power: a's u2050\.Power_Blackout not ready at tick 4599, expected ready/,
  }],
  'blackout-null-directive-victim.json': [{
    mutation: 'the Blackout lasts 9 s instead of 10',
    edit: blackoutSetting('seconds', 9),
    failing: /FAIL player: e brownoutTier 0 at tick 4899, expected 3/,
  }],
  'blackout-ally-and-extend.json': [{
    mutation: 'the Blackout lasts 9 s instead of 10 (the extension then ends early)',
    edit: blackoutSetting('seconds', 9),
    failing: /FAIL object: rt disabled 0 at tick 4\d\d\d, expected true/,
  }],
};
const FILES = readdirSync(DIR).filter((f) => f.startsWith('blackout-') && f.endsWith('.json')).sort();

describe('the Blackout on the real 2050 rules', () => {
  it('are the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(FILES).toEqual(['blackout-all-factions.json', 'blackout-ally-and-extend.json', 'blackout-null-directive-victim.json']);
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli(FILES.map((f) => join(DIR, f)).concat(['--packs', PACKS]));
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of FILES) expect(r.out, f).toContain(`PASS  u2050.power.${f.replace('.json', '')}`);
    expect(r.out).toContain(`${FILES.length} passed, 0 failed, 0 skipped`);
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(FILES.length);
    // the numbers the acceptance list pins: 300 ticks (10 s) exactly, back on 4900; the Kiln turret and the Fray nest (no power needed) go off with the grid
    expect(r.out).toMatch(/object: rt disabled 1 at tick 4899, expected true/);
    expect(r.out).toMatch(/object: rt disabled 0 at tick 4900, expected false/);
    expect(r.out).toMatch(/object: fn disabled 1 at tick 4899, expected true/);
    expect(r.out).toMatch(/player: b brownOut 1 at tick 4899, expected true/);
    expect(r.out).toMatch(/player: e brownoutTier 3 at tick 4899, expected 3/);
    expect(r.out).toMatch(/player: a brownOut 0 at tick 4700, expected false/);
    expect(r.out).toMatch(/event: 3 blackoutEnded events, expected 3/);
    expect(r.out).toMatch(/power: a's u2050\.Power_Blackout ready at tick 9100, expected ready/);
  }, 300_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const { dir, changed } = mutated(m.edit);
        expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
        const r = cli([join(DIR, file), '--packs', dir]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.power.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }
});

// Code mutations (run by hand; the result of each is in docs/decisions.md "Blackout (WP7)"):
//   blackout-ally-and-extend.json  hack/blackout.ts  victims = every other player (no `relationship === 'enemies'` test)   -> an ally's check fails
//   blackout-ally-and-extend.json  combat/hackLedger.ts  addBlackout adds a second record instead of moving the first     -> FAIL event: 2 blackoutEnded events, expected 1
//   blackout-all-factions.json     hack/blackout.ts  `sabotagePower(victim, until)` without the -1                        -> a brown-out check at tick 4900 fails
//   blackout-all-factions.json     hack/blackout.ts  the object disables skipped (only the grid is cut)                   -> FAIL object: fn disabled 0 at tick 4600, expected true
