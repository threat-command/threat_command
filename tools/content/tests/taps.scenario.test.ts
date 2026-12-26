// Hacker stealth, neutral capture, detectors and the Tap on the real 2050 rules (docs/plans/2050-faction-identity.md section 5, 6 and FI-5; docs/components/tap.md): the scenarios
// packages/sim/scenarios/u2050/taps/*.json and capture/*.json run on the committed rules (every bound and recorded hash holds), again on copies of the rules with one mechanism
// taken out (each must fail, and a NAMED check must be the one that does), and with save/load checkpoints taken inside each timed effect.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const TAPS = join(REPO, 'packages/sim/scenarios/u2050/taps');
const CAPTURE = join(REPO, 'packages/sim/scenarios/u2050/capture');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[] };
type Command = { id: string; options: string[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[], commands: Command[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-taps-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const commandsPath = join(dir, 'u2050-rules/rules/commands.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const commands = JSON.parse(readFileSync(commandsPath, 'utf8')) as { entries: Command[] };
  const changed = edit(objects.entries, commands.entries);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  writeFileSync(commandsPath, JSON.stringify(commands, null, 2));
  return { dir, changed };
}

const byId = (objects: ObjectEntry[], id: string): ObjectEntry => objects.find((o) => o.id === id) as ObjectEntry;
const without = (o: ObjectEntry, type: string): number => { const before = o.components.length; o.components = o.components.filter((c) => c.type !== type); return before - o.components.length; };

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[], commands: Command[]) => number; failing: RegExp }[] = [{
  scenario: join(TAPS, 'hacker-stealth-still.json'), id: 'u2050.taps.hacker-stealth-still',
  mutation: 'the Cipher has no stealth, so a still Cipher is seen and shot',
  edit: (objects) => without(byId(objects, 'u2050.Cipher'), 'stealth'),
  failing: /FAIL stealth: b perceives still as visible at tick 100, expected stealthed/,
}, {
  scenario: join(TAPS, 'hackers-all-stealth.json'), id: 'u2050.taps.hackers-all-stealth',
  mutation: 'the Mite has no stealth',
  edit: (objects) => without(byId(objects, 'u2050.Mite'), 'stealth'),
  failing: /FAIL health: mite health 0, expected 60\.\.60/,
}, {
  scenario: join(TAPS, 'seer-lenses.json'), id: 'u2050.taps.seer-lenses',
  mutation: 'the Relay Pylon detector no longer waits for Seer Lenses, so it reveals the Splicer before the upgrade',
  edit: (objects) => { const d = byId(objects, 'u2050.RelayPylon').components.filter((c) => c.type === 'stealthDetector'); for (const c of d) c.config['initiallyDisabled'] = false; return d.length; },
  failing: /FAIL stealth: a perceives near as detected at tick 140, expected stealthed/,
}, {
  scenario: join(TAPS, 'seer-lenses.json'), id: 'u2050.taps.seer-lenses',
  mutation: 'Seer Lenses triggers nothing, so the pylon never reveals the Splicer',
  edit: (objects) => { const d = byId(objects, 'u2050.RelayPylon').components.filter((c) => c.type === 'stealthDetector'); for (const c of d) c.config['triggeredBy'] = []; return d.length; },
  failing: /FAIL stealth: a perceives near as stealthed at tick 1400, expected detected/,
}, {
  scenario: join(TAPS, 'snoop-detects.json'), id: 'u2050.taps.snoop-detects',
  mutation: 'the Snoop has no detector',
  edit: (objects) => without(byId(objects, 'u2050.Snoop'), 'stealthDetector'),
  failing: /FAIL stealth: a perceives near as stealthed at tick 200, expected detected/,
}, {
  scenario: join(CAPTURE, 'neutral-by-infantry.json'), id: 'u2050.capture.neutral-by-infantry',
  mutation: 'the capture button refuses a neutral target, so the Warden captures nothing',
  edit: (_o, commands) => { const c = commands.filter((x) => x.id === 'u2050.Cmd_WardenCapture'); for (const x of c) x.options = ['needTargetEnemyObject']; return c.length; },
  failing: /FAIL owner: depot is owned by n at tick 900, expected a/,
}, {
  scenario: join(TAPS, 'limit-3.json'), id: 'u2050.taps.limit-3',
  mutation: 'the limit is 99, so a fourth Tap is placed at once',
  edit: (objects) => tapConfig(objects, 'u2050.Cipher', { limit: 99 }),
  failing: /FAIL event: 4 tapPlaced events in ticks 0\.\.900, expected 3/,
}, {
  scenario: join(TAPS, 'flush.json'), id: 'u2050.taps.flush',
  mutation: 'the Argent hacker\'s flush range is 0, so it flushes nothing',
  edit: (objects) => tapConfig(objects, 'u2050.Cipher', { flushRange: 0 }),
  failing: /FAIL alive: s1 alive, expected dead/,
}, {
  scenario: join(TAPS, 'flush-from-hq-bay.json'), id: 'u2050.taps.flush-from-hq-bay',
  mutation: 'the Argent hacker\'s flush range is 0, so a hacker sitting in the bay flushes nothing',
  edit: (objects) => tapConfig(objects, 'u2050.Cipher', { flushRange: 0 }),
  failing: /FAIL alive: s1 alive, expected dead/,
}, {
  scenario: join(TAPS, 'kiln-siphon.json'), id: 'u2050.taps.kiln-siphon',
  mutation: 'the siphon rate is 0, so no money moves',
  edit: (objects) => tapConfig(objects, 'u2050.Splicer', { ratePerSecond: 0 }),
  failing: /FAIL money: a money 0 at tick 130, expected 6\.\.15/,
}, {
  scenario: join(TAPS, 'fray-disable-cycle.json'), id: 'u2050.taps.fray-disable-cycle',
  mutation: 'the disable lasts 10 s, so the plant is working again by tick 600',
  edit: (objects) => tapConfig(objects, 'u2050.Wire', { disableSeconds: 10 }),
  failing: /FAIL object: plant disabled 0 at tick 600, expected 1/,
}, {
  scenario: join(TAPS, 'fray-disable-cycle.json'), id: 'u2050.taps.fray-disable-cycle',
  mutation: 'the cooldown is 30 s, so the second disable comes long before tick 4300',
  edit: (objects) => tapConfig(objects, 'u2050.Wire', { cooldownSeconds: 30 }),
  failing: /FAIL object: plant disabled 1 at tick 4300, expected 0/,
}, {
  scenario: join(TAPS, 'detector-marks.json'), id: 'u2050.taps.detector-marks',
  mutation: 'the Snoop has no detector, so no Tap is marked',
  edit: (objects) => without(byId(objects, 'u2050.Snoop'), 'stealthDetector'),
  failing: /FAIL event: 0 tapDetected events where \{"building":"cache1"\}, expected 1/,
}, {
  scenario: join(TAPS, 'argent-shells.json'), id: 'u2050.taps.argent-shells',
  mutation: 'the Argent Tap shells every 600 ticks, so only three shells have landed by tick 2000',
  edit: (objects) => tapConfig(objects, 'u2050.Cipher', { periodTicks: 600 }),
  failing: /FAIL event: 3 weaponDetonated events where \{"weapon":"u2050.Weapon_TapCannon"\} in ticks 0\.\.2000, expected 6/,
}, {
  scenario: join(TAPS, 'argent-shells.json'), id: 'u2050.taps.argent-shells',
  mutation: 'the Command Hub has no Tap Cannon, so nothing is shelled',
  edit: (objects) => { const h = byId(objects, 'u2050.CommandHub') as ObjectEntry & { weaponSets: unknown[] }; const n = h.weaponSets.length; h.weaponSets = []; return n; },
  failing: /FAIL event: 0 weaponDetonated events where \{"weapon":"u2050.Weapon_TapCannon"\} in ticks 0\.\.2000, expected 6/,
}, {
  scenario: join(TAPS, 'null-directive-power.json'), id: 'u2050.taps.null-directive-power',
  mutation: 'the Null Directive take is 100 percent, so the whole plant output moves',
  edit: (objects) => tapConfig(objects, 'u2050.Mite', { percent: 100 }),
  failing: /FAIL player: b energyConsumption 6 at tick 1000, expected 3/,
}, {
  scenario: join(TAPS, 'null-directive-power.json'), id: 'u2050.taps.null-directive-power',
  mutation: 'the Null Directive take is 0 percent, so nothing moves',
  edit: (objects) => tapConfig(objects, 'u2050.Mite', { percent: 0 }),
  failing: /FAIL player: b energyConsumption 0 at tick 1000, expected 3/,
}, {
  scenario: join(TAPS, 'null-directive-power-flush.json'), id: 'u2050.taps.null-directive-power-flush',
  mutation: 'the Argent hacker\'s flush range is 0, so the take is never given back',
  edit: (objects) => tapConfig(objects, 'u2050.Cipher', { flushRange: 0 }),
  failing: /FAIL alive: mite alive, expected dead/,
}];

/** Sets fields of the `tap` component of a template; returns how many components it changed. */
function tapConfig(objects: ObjectEntry[], id: string, set: Record<string, unknown>): number {
  const taps = byId(objects, id).components.filter((c) => c.type === 'tap');
  for (const c of taps) Object.assign(c.config, set);
  return taps.length;
}

describe('hacker stealth, neutral capture and detectors on the real 2050 rules', () => {
  it('the scenarios pass on the committed rules', () => {
    const r = cli([TAPS, CAPTURE, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.taps.hacker-stealth-still');
    expect(r.out).toContain('PASS  u2050.taps.hackers-all-stealth');
    expect(r.out).toContain('PASS  u2050.taps.seer-lenses');
    expect(r.out).toContain('PASS  u2050.taps.snoop-detects');
    expect(r.out).toContain('PASS  u2050.capture.neutral-by-infantry');
    expect(r.out).toMatch(/recorded hashes match/);
  }, 300_000);

  for (const m of MUTATIONS) {
    it(`fails when ${m.mutation}, on the named check`, () => {
      const { dir, changed } = mutated(m.edit);
      expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
      const r = cli([m.scenario, '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  ${m.id}`);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }
});

describe('the Tap on the real 2050 rules', () => {
  const EFFECTS = ['lives-inside', 'dies-with-building', 'limit-3', 'flush', 'flush-hackers-only', 'flush-from-hq-bay', 'detector-marks', 'kiln-siphon', 'fray-disable-cycle', 'argent-shells', 'argent-shells-hub-dies', 'null-directive-power', 'null-directive-power-disabled', 'null-directive-power-flush'].map((n) => join(TAPS, `${n}.json`));

  it('the fourteen Tap scenarios pass on the committed rules, every recorded hash holds', () => {
    const r = cli([...EFFECTS, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('14 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match/g)?.length).toBe(14);
  }, 300_000);

  it('checkpoints taken while a Tap works (mid siphon at 400, inside the Fray off phase at 3200, with a hacker in a headquarters bay at 800) restore and replay to the same hash', () => {
    const r = cli([join(TAPS, 'kiln-siphon.json'), join(TAPS, 'fray-disable-cycle.json'), join(TAPS, 'flush-from-hq-bay.json'), join(TAPS, 'limit-3.json'), '--packs', PACKS, '--checkpoint-at', '400,800,3200', '--checkpoint-continue', '600']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 4 of 4 scenarios pass, 0 fail');
  }, 300_000);

  it('checkpoints taken while a shell is in the air (450), between shells (1000) and inside the power take (300), with the plant disabled (1200), restore and replay to the same hash', () => {
    const shells = cli([join(TAPS, 'argent-shells.json'), join(TAPS, 'argent-shells-hub-dies.json'), '--packs', PACKS, '--checkpoint-at', '450,1000', '--checkpoint-continue', '600']);
    expect(shells.err).toBe('');
    expect(shells.code).toBe(0);
    expect(shells.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
    const power = cli([join(TAPS, 'null-directive-power.json'), join(TAPS, 'null-directive-power-disabled.json'), join(TAPS, 'null-directive-power-flush.json'), '--packs', PACKS, '--checkpoint-at', '300,1200', '--checkpoint-continue', '600']);
    expect(power.err).toBe('');
    expect(power.code).toBe(0);
    expect(power.out).toContain('checkpoint conformance: 3 of 3 scenarios pass, 0 fail');
  }, 300_000);

  it('a save that leaves out the power the Tap holds is caught by a named check (the persistence is what gives it back)', () => {
    const r = cli([join(TAPS, 'null-directive-power-flush.json'), '--packs', PACKS, '--checkpoint-at', '300', '--checkpoint-continue', '800', '--checkpoint-omit', 'tap.held']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL checkpoint at tick 300: .*components\[\d+\]\(tap\)\.held/);
  }, 300_000);

  it('a save that leaves out the Tap\'s next effect tick or the structure it is in is caught by a named check (the persistence is what holds the Fray cycle and the siphon)', () => {
    const fray = cli([join(TAPS, 'fray-disable-cycle.json'), '--packs', PACKS, '--checkpoint-at', '3200', '--checkpoint-continue', '1500', '--checkpoint-omit', 'tap.nextEffectTick']);
    expect(fray.code).toBe(1);
    expect(fray.out).toMatch(/FAIL checkpoint at tick 3200: .*components\[\d+\]\(tap\)\.nextEffectTick/);
    const siphon = cli([join(TAPS, 'kiln-siphon.json'), '--packs', PACKS, '--checkpoint-at', '400', '--checkpoint-continue', '600', '--checkpoint-omit', 'tap.building']);
    expect(siphon.code).toBe(1);
    expect(siphon.out).toMatch(/FAIL checkpoint at tick 400: .*components\[\d+\]\(tap\)\.building/);
  }, 300_000);
});
