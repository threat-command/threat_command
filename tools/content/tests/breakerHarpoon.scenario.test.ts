// FI-6b-3: the Kiln Breaker's harpoon, proved end to end on the real 2050 rules (docs/components/tether.md). Each scenario runs on the committed rules (it must pass, every recorded hash matching, and
// replay from its command log) and again on a copy of the rules in which the Breaker's `tether` component is gone (it must fail, on a named check). The leash is proved on a second copy in which the
// leash is 9999: the Ram of the pair whose Breaker walks away is then held to the end of the 8 s and the "left early" check fails. Save and replay: a checkpoint inside the tether restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/kiln');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Obj = { components: { key: string; type: string; config: Record<string, unknown> }[] };

/** A packs directory holding a copy of the 2050 rules edited by `edit` (given every object's components), and how many components `edit` reported changing. */
function packsEdited(edit: (components: Obj['components']) => { components: Obj['components']; changed: number }): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-harpoon-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Obj[] };
  let changed = 0;
  for (const o of doc.entries) {
    const r = edit(o.components);
    o.components = r.components;
    changed += r.changed;
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

/** The Breaker's harpoon is the one `pin` tether (the Vesper's Yank, FI-6b-4, is a `pull` tether and stays). */
const isHarpoon = (c: Obj['components'][number]): boolean => c.type === 'tether' && c.config['mode'] === 'pin' && c.config['auto'] === undefined; // not the Snare Post's automatic pin (FI-6c-11)
const withoutTether = () => packsEdited((cs) => ({ components: cs.filter((c) => !isHarpoon(c)), changed: cs.filter(isHarpoon).length }));
const withLongLeash = () => packsEdited((cs) => {
  let changed = 0;
  for (const c of cs) if (isHarpoon(c)) { c.config['leash'] = 9999; changed++; }
  return { components: cs, changed };
});

const SCENARIOS: Record<string, { what: string; failing: RegExp[] }> = {
  'breaker-pin.json': {
    what: 'the Ram 145 from the Breaker drives off at tick 772',
    failing: [/FAIL maxExcursion: r1 got \d+(\.\d+)? from \(345, 300\) at tick \d+, expected at most 3/],
  },
  'breaker-drag-down.json': {
    what: 'the Mantis is not brought down',
    failing: [/FAIL altitude: m altitude [\d.]+\.\.[\d.]+ over ticks 950\.\.1000, expected within 0\.\.1/, /FAIL object: m health 345 at tick 1000, expected 1\.\.344/],
  },
};

describe('the Breaker\'s harpoon on the real 2050 rules', () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('breaker-') && f.endsWith('.json')).sort()).toEqual(Object.keys(SCENARIOS).sort());
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...Object.keys(SCENARIOS).map((f) => join(DIR, f)), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of Object.keys(SCENARIOS)) expect(r.out, f).toContain(`PASS  u2050.units.kiln.${f.replace('.json', '')}`);
    expect(r.out).toContain('2 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(4); // each scenario twice: the run and its replay
  }, 240_000);

  for (const [file, m] of Object.entries(SCENARIOS)) {
    it(`${file} fails when the Breaker has no tether component (${m.what}), on the named check`, () => {
      const { dir, changed } = withoutTether();
      expect(changed, 'the mutation removed no component: it would prove nothing').toBe(1);
      const r = cli([join(DIR, file), '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  u2050.units.kiln.${file.replace('.json', '')}`);
      for (const re of m.failing) expect(r.out).toMatch(re);
    }, 120_000);
  }

  it('breaker-pin.json fails when the leash never breaks the tether (the Ram of the Breaker that walked away is still held at tick 1000), on the named check', () => {
    const { dir, changed } = withLongLeash();
    expect(changed, 'the mutation changed no component: it would prove nothing').toBe(1);
    const r = cli([join(DIR, 'breaker-pin.json'), '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL travel: r2 walked [\d.]+ over ticks 920\.\.1000, expected at least 60/);
    expect(r.out).toMatch(/ok {3}maxExcursion: r1 got 0 from/); // the other pair is held as before: only the leash changed
  }, 120_000);

  it('a checkpoint at the press (780 and 790), inside the pin (900), inside the drag (820, 900) and at the end of the run restores to the same hashes and runs on identically', () => {
    const pin = cli([join(DIR, 'breaker-pin.json'), '--packs', PACKS, '--checkpoint-at', '780,900,1000', '--checkpoint-continue', '10']);
    expect(pin.err).toBe('');
    expect(pin.code).toBe(0);
    expect(pin.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    const drag = cli([join(DIR, 'breaker-drag-down.json'), '--packs', PACKS, '--checkpoint-at', '790,820,900,1000', '--checkpoint-continue', '10']);
    expect(drag.err).toBe('');
    expect(drag.code).toBe(0);
    expect(drag.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});
