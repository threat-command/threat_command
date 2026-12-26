// Generals slice L5, the Hardlight capstone Stand Fast (docs/components/stand-fast.md, solar.io 2026-12-12: "every hard-light wall and dome on the map doubles its health for 30 seconds"). The scenario
// generals/stand-fast runs on the committed rules (every recorded hash matching, and again from its command log); it runs again on copies of the rules with a piece taken out and must fail on the
// named check; and a checkpoint taken before the power, while it runs, one tick before it ends and after restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { entriesOf, objectOf, REPO, toolchain } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const SCENARIO = join(REPO, 'packages/sim/scenarios/u2050/generals/stand-fast.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync('node', ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { type: string; config?: Record<string, unknown> };
type Objects = { entries: { id: string; components?: Component[] }[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed its objects. `edit` returns how many things it changed. */
function packsWith(edit: (objects: Objects['entries']) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-l5-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as Objects;
  const changed = edit(doc.entries);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

describe('Stand Fast: every hard-light wall and dome of the caster has twice its health for 30 seconds', () => {
  it('passes on the committed rules, every recorded hash matching, and replays from its command log', () => {
    const r = cli([SCENARIO, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.generals.stand-fast ');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the run and its replay
    // refused without the science (tick 1) and while recharging (tick 40); pressed once
    expect(r.out).toMatch(/ok\s+event: 1 commandRejected events where \{"reason":"noScience"\} in ticks 1\.\.1, expected 1/);
    expect(r.out).toMatch(/ok\s+event: 1 commandRejected events where \{"reason":"notReady"\} in ticks 40\.\.40, expected 1/);
    expect(r.out).toMatch(/ok\s+event: 1 specialPowerFired events in ticks 2\.\.2, expected 1/);
    // the start: the caster's walls and dome double, nobody else's
    expect(r.out).toContain('ok   object: wall_a health 1200 at tick 3, expected 1200..1200');
    expect(r.out).toContain('ok   object: pw_a health 1200 at tick 3, expected 1200..1200');
    expect(r.out).toContain('ok   object: canopy_a shield 1200 at tick 3, expected 1200..1200');
    expect(r.out).toContain('ok   object: canopy_a health 420 at tick 3, expected 420..420');
    for (const ref of ['wall_b', 'wall_c', 'pw_b']) expect(r.out).toContain(`ok   object: ${ref} health 600 at tick 3, expected 600..600`);
    for (const ref of ['canopy_b', 'canopy_c']) expect(r.out).toContain(`ok   object: ${ref} shield 600 at tick 3, expected 600..600`);
    // during: the wall that survives 900 damage and the ones that do not; the dome that outlasts the fire that breaks the others
    expect(r.out).toContain('ok   object: wall_a health 300 at tick 151, expected 300..300');
    expect(r.out).toMatch(/ok\s+templateCount: b has 0 u2050\.HardlineWall at tick 151, expected 0\.\.0/);
    expect(r.out).toContain('ok   object: canopy_a shield 480 at tick 190, expected 480..480');
    expect(r.out).toContain('ok   object: canopy_b shield 0 at tick 190, expected 0..0');
    expect(r.out).toMatch(/ok\s+event: 0 domeBroken events where \{"dome":"canopy_a"\}, expected 0/);
    expect(r.out).toMatch(/ok\s+event: 1 domeBroken events where \{"dome":"canopy_b"\} in ticks 163\.\.163, expected 1/);
    // the end: the maximum returns and the pool is cut by the same ratio (1065 of 1200 is 532.5 of 600)
    expect(r.out).toContain('ok   object: canopy_a shield 1065 at tick 901, expected 1065..1065');
    expect(r.out).toContain('ok   object: canopy_a shield 532.50 at tick 902, expected 532.5..532.5');
  }, 240_000);

  it('fails without the power: the press fires nothing and the walls and the dome stay at 600', () => {
    const { dir, changed } = packsWith((es) => {
      const hub = es.find((e) => e.id === 'u2050.CommandHub')!;
      const n = hub.components!.filter((c) => c.type === 'power.standFast').length;
      hub.components = hub.components!.filter((c) => c.type !== 'power.standFast');
      return n;
    });
    expect(changed, 'the mutation changed no Command Hub: it would prove nothing').toBe(1);
    const r = cli([SCENARIO, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL event: 0 specialPowerFired events in ticks 2\.\.2, expected 1/);
    expect(r.out).toContain('FAIL object: wall_a health 600 at tick 3, expected 1200..1200');
    expect(r.out).toContain('FAIL object: canopy_a shield 600 at tick 3, expected 1200..1200');
  }, 240_000);

  it('fails without the marker component on the walls and the dome: the press fires and nothing doubles', () => {
    const { dir, changed } = packsWith((es) => {
      let n = 0;
      for (const e of es) {
        const before = e.components?.length ?? 0;
        if (e.components !== undefined) e.components = e.components.filter((c) => c.type !== 'standFast');
        n += before - (e.components?.length ?? 0);
      }
      return n;
    });
    expect(changed, 'the mutation removed no marker: it would prove nothing').toBe(3); // the Hardline wall, the Vigil wall, the Canopy
    const r = cli([SCENARIO, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL object: wall_a health 600 at tick 3, expected 1200..1200');
    expect(r.out).toContain('FAIL object: pw_a health 600 at tick 3, expected 1200..1200');
    expect(r.out).toContain('FAIL object: canopy_a shield 600 at tick 3, expected 1200..1200');
    expect(r.out).toMatch(/FAIL templateCount: a has 0 u2050\.HardlineWall at tick 151, expected 1\.\.1/);
  }, 240_000);

  it('fails when the 30 seconds never end: the dome is still doubled at tick 902', () => {
    const { dir, changed } = packsWith((es) => {
      let n = 0;
      for (const c of es.find((e) => e.id === 'u2050.CommandHub')?.components ?? []) if (c.type === 'power.standFast' && c.config !== undefined) { c.config['seconds'] = 3000; n++; }
      return n;
    });
    expect(changed).toBe(1);
    const r = cli([SCENARIO, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL object: canopy_a shield 1065 at tick 902, expected 532\.5\.\.532\.5/);
  }, 240_000);

  it('a checkpoint before the power, while it runs, one tick before it ends and after restores to the same hashes', () => {
    const r = cli([SCENARIO, '--packs', PACKS, '--checkpoint-at', '1,3,150,500,899,901,902,950', '--checkpoint-continue', '150']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 360_000);

  it('only the walls and the dome carry the marker, and the Command Hub hosts the power behind its own science', () => {
    const marked = entriesOf(toolchain().built, 'objects').filter((o) => ((o['components'] ?? []) as Component[]).some((c) => c.type === 'standFast'));
    expect(marked.map((o) => o['id'])).toEqual(['u2050.Canopy', 'u2050.HardlineWall', 'u2050.VigilWall']);
    const target = (id: string): unknown => ((objectOf(toolchain().built, id)['components'] as Component[]).find((c) => c.type === 'standFast')?.config ?? {})['target'];
    expect(target('u2050.Canopy')).toBe('dome');
    expect(target('u2050.HardlineWall')).toBe('health');
    expect(target('u2050.VigilWall')).toBe('health');
    const hub = (objectOf(toolchain().built, 'u2050.CommandHub')['components'] as Component[]).map((c) => c.type);
    expect(hub).toContain('power.standFast');
    const power = entriesOf(toolchain().built, 'specialPowers').find((p) => p['id'] === 'u2050.Power_StandFast');
    expect(power?.['requiredScience']).toBe('u2050.Science_StandFast');
    expect(power?.['reloadMs']).toBe(300000);
    expect(power?.['sharedSyncedTimer']).toBe(true);
  });
});
