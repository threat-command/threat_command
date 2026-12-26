// Generals slices L4 and L5 (docs/plans/2050-generals-build.md, solar.io 2026-12-12): the two rank-5 capstone special powers of the Argent generals. Strike Corridor (Skyward): three Comets bomb along a line
// you draw (docs/components/strike-corridor.md). Total Network (Netrunner): for 30 seconds every unit of the caster counts as linked to the Mesh (docs/components/total-network.md). The scenarios run
// on the committed rules (every recorded hash matching, and again from their command logs); each runs again on a copy of the rules with a piece taken out and must fail on the named check; and a
// checkpoint taken while the power runs restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { entriesOf, objectOf, REPO, toolchain } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const STRIKE = join(REPO, 'packages/sim/scenarios/u2050/generals/strike-corridor.json');
const NETWORK = join(REPO, 'packages/sim/scenarios/u2050/generals/total-network.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync('node', ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { type: string; config?: Record<string, unknown> };
type Objects = { entries: { id: string; components?: Component[] }[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed its objects. `edit` returns how many things it changed. */
function packsWith(edit: (objects: Objects['entries']) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-l4-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as Objects;
  const changed = edit(doc.entries);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

/** Removes every component of `type` from the object `id`; returns how many it removed. */
function without(entries: Objects['entries'], id: string, type: string): number {
  const o = entries.find((e) => e.id === id);
  if (o?.components === undefined) return 0;
  const n = o.components.filter((c) => c.type === type).length;
  o.components = o.components.filter((c) => c.type !== type);
  return n;
}

describe('Strike Corridor: three Comets bomb along a drawn line', () => {
  it('passes on the committed rules, every recorded hash matching, and replays from its command log', () => {
    const r = cli([STRIKE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.generals.strike-corridor ');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the run and its replay
    // refused without the science, over the length, under the length and while recharging; accepted once
    expect(r.out).toMatch(/ok\s+event: 1 commandRejected events where \{"reason":"noScience"\}, expected 1/);
    expect(r.out).toMatch(/ok\s+event: 2 commandRejected events where \{"reason":"invalidTarget"\}, expected 2/);
    expect(r.out).toMatch(/ok\s+event: 1 commandRejected events where \{"reason":"notReady"\}, expected 1/);
    expect(r.out).toMatch(/ok\s+event: 1 specialPowerFired events, expected 1/);
    // 16 bombs; the three Masons on the line die and the two off it are untouched
    expect(r.out).toMatch(/ok\s+event: 16 weaponDetonated events where \{"weapon":"u2050.Weapon_StrikeCorridorBomb"\}, expected 16/);
    expect(r.out.match(/ok\s+alive: m\d dead, expected dead/g)?.length).toBe(3);
    expect(r.out.match(/ok\s+health: (off|far) health 260, expected 260\.\.260/g)?.length).toBe(2);
    // cover: the Lumen on the approach is silent until the first bomb leaves, the one beside the line fires after it
    expect(r.out).toMatch(/ok\s+event: 0 weaponFired events where \{"source":"aa"\} in ticks 10\.\.98, expected 0/);
    expect(r.out).toMatch(/ok\s+event: [1-9]\d* weaponFired events where \{"source":"aa2"\} in ticks 100\.\.300, expected 1\.\.\*/);
  }, 240_000);

  it('fails without the dropCover component: the Lumen fires at the aircraft on their way in, on the named check', () => {
    const { dir, changed } = packsWith((es) => without(es, 'u2050.StrikeCorridorStriker', 'dropCover'));
    expect(changed, 'the mutation changed no aircraft: it would prove nothing').toBe(1);
    const r = cli([STRIKE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL event: [1-9]\d* weaponFired events where \{"source":"aa"\} in ticks 10\.\.98, expected 0/);
  }, 240_000);

  it('fails without the strikeRun component: no bomb falls, no Mason dies and the aircraft never leave', () => {
    const { dir, changed } = packsWith((es) => without(es, 'u2050.StrikeCorridorStriker', 'strikeRun'));
    expect(changed).toBe(1);
    const r = cli([STRIKE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL event: 0 weaponDetonated events where \{"weapon":"u2050.Weapon_StrikeCorridorBomb"\}, expected 16/);
    expect(r.out).toMatch(/FAIL alive: m0 alive, expected dead/);
  }, 240_000);

  it('fails when the Command Hub no longer hosts the power: every press is refused', () => {
    const { dir, changed } = packsWith((es) => without(es, 'u2050.CommandHub', 'power.strikeCorridor'));
    expect(changed).toBe(1);
    const r = cli([STRIKE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL event: 0 specialPowerFired events, expected 1/);
  }, 240_000);

  it('a checkpoint before the aircraft come, while they fly the line, mid-bombing and after they are gone restores to the same hashes', () => {
    const r = cli([STRIKE, '--packs', PACKS, '--checkpoint-at', '5,40,120,200,400', '--checkpoint-continue', '150']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 360_000);

  it('only the Strike Corridor aircraft and the Locust Gnat (F9) carry strikeRun, and the Command Hub hosts both capstones, each behind its own science', () => {
    const carriers = entriesOf(toolchain().built, 'objects').filter((o) => ((o['components'] ?? []) as Component[]).some((c) => c.type === 'strikeRun')).map((o) => o['id']);
    expect(carriers).toEqual(['u2050.LocustGnat', 'u2050.StrikeCorridorStriker']);
    const hub = (objectOf(toolchain().built, 'u2050.CommandHub')['components'] as Component[]).map((c) => c.type);
    expect(hub).toContain('power.strikeCorridor');
    expect(hub).toContain('power.totalNetwork');
    const powers = entriesOf(toolchain().built, 'specialPowers');
    const need = (id: string): unknown => powers.find((p) => p['id'] === id)?.['requiredScience'];
    expect(need('u2050.Power_StrikeCorridor')).toBe('u2050.Science_StrikeCorridor');
    expect(need('u2050.Power_TotalNetwork')).toBe('u2050.Science_TotalNetwork');
  });
});

describe('Total Network: for 30 seconds every unit counts as linked to the Mesh', () => {
  it('passes on the committed rules, every recorded hash matching, and replays from its command log', () => {
    const r = cli([NETWORK, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.generals.total-network ');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2);
    // a Longbow far from every node fires from where it stands during the power (it ends where it began); before and after it must drive in
    expect(r.out).toMatch(/ok\s+position: lb2 ends 0 from \(900, 500\), expected within 2/);
    expect(r.out).toMatch(/ok\s+position: lb1 closest to \(966\.7, 200\) by tick 99/);
    expect(r.out).toMatch(/ok\s+position: lb4 ends [\d.]+ from \(1166\.8, 1499\.9\), expected within 10/);
    // the drones fire only in the window
    for (const d of [13, 14, 15, 16]) {
      expect(r.out).toContain(`ok   event: 0 weaponFired events where {"source":${d}} in ticks 0..99, expected 0`);
      expect(r.out).toMatch(new RegExp(`ok\\s+event: [1-9]\\d* weaponFired events where \\{"source":${d}\\} in ticks 101\\.\\.1000, expected 1\\.\\.\\*`));
      expect(r.out).toContain(`ok   event: 0 weaponFired events where {"source":${d}} in ticks 1010..1300, expected 0`);
    }
  }, 240_000);

  it('fails without the power: the Longbow drives in and the drones never fire', () => {
    const { dir, changed } = packsWith((es) => without(es, 'u2050.CommandHub', 'power.totalNetwork'));
    expect(changed).toBe(1);
    const r = cli([NETWORK, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL position: lb2 ends [\d.]+ from \(900, 500\), expected within 2/);
    expect(r.out).toMatch(/FAIL event: 0 weaponFired events where \{"source":13\} in ticks 101\.\.1000, expected 1\.\.\*/);
  }, 240_000);

  it('fails when the 30 seconds never end: the third Longbow stops at 500 and the drones keep firing', () => {
    const { dir, changed } = packsWith((es) => {
      let n = 0;
      for (const c of es.find((e) => e.id === 'u2050.CommandHub')?.components ?? []) if (c.type === 'power.totalNetwork' && c.config !== undefined) { c.config['seconds'] = 3000; n++; }
      return n;
    });
    expect(changed).toBe(1);
    const r = cli([NETWORK, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL position: lb4 ends [\d.]+ from \(1166\.8, 1499\.9\), expected within 10/);
    expect(r.out).toMatch(/FAIL event: [1-9]\d* weaponFired events where \{"source":13\} in ticks 1010\.\.1300, expected 0/);
  }, 240_000);

  it('a checkpoint before the power, while it runs, one tick before it ends and after restores to the same hashes', () => {
    const r = cli([NETWORK, '--packs', PACKS, '--checkpoint-at', '90,101,500,999,1020', '--checkpoint-continue', '200']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 360_000);
});
