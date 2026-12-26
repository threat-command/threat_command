// Guard Area on the real 2050 rules (solar.io, 2026-10-25): four scenarios (a squad spreads over a circle and roams it; an enemy that walks in is killed and the guards return inside; a chase stops at the
// bound) run as a real CLI subprocess, with the replay from their own command logs and the save/load conformance check (`--checkpoint 4`). Then the same scenarios on a copy of the rules whose command
// sets have lost the Guard Area button must FAIL on named checks: the order is only taken by units whose bar carries the button, so the scenarios are not inert.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050');
const PACKS = join(REPO, 'content/packs');
const FILES = ['guard-zone-roam', 'guard-zone-engage', 'guard-zone-chase', 'guard-zone-reach'];

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const run = (packs: string, extra: string[] = []): ReturnType<typeof cli> => cli([...FILES.map((f) => join(DIR, `${f}.json`)), '--packs', packs, ...extra]);

/** A packs directory holding a copy of the 2050 rules in which no command set has a `guardZone` button any more. */
function packsWithoutGuardArea(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-noguardarea-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const cmdsFile = join(dir, 'u2050-rules/rules/commands.json');
  const cmds = JSON.parse(readFileSync(cmdsFile, 'utf8')) as { entries: { id: string; action: string }[] };
  const gone = new Set(cmds.entries.filter((c) => c.action === 'guardZone').map((c) => c.id));
  expect(gone.size).toBe(1);
  const setsFile = join(dir, 'u2050-rules/rules/commandSets.json');
  const sets = JSON.parse(readFileSync(setsFile, 'utf8')) as { entries: { id: string; slots: { command: string }[] }[] };
  for (const unit of ['Brand', 'Spindle']) {
    expect(sets.entries.find((s) => s.id === `u2050.Set_${unit}`)?.slots, unit).toContainEqual({ slot: 14, command: 'u2050.Cmd_GuardArea' });
  }
  let removed = 0;
  for (const s of sets.entries) {
    const keep = s.slots.filter((x) => !gone.has(x.command));
    removed += s.slots.length - keep.length;
    s.slots = keep;
  }
  expect(removed).toBe(27); // merge: main adds two more dedicated command sets with Guard Area (+2). // K11: the Cinder's own set carries Guard Area (23 before); the Thresher's own set (with Flak Mode) adds one; the Hush's own set (with the Pulse button) adds one; Spindle's dedicated High-Draw set adds one; the Brand's own set carries Thermal Purge and Guard Area; FI-6c-9: the Razor's own set (with the Launch button) has a Guard Area button too; FI-6c-6: the Skitter's own set (with the Hop button); the Vesper's own set (FI-6b-4, with the Grapple, Yank and Flashover buttons), the Ram's own set (FI-6b-5, with the Charge button), the Breaker's own set (FI-6b-3, with the Harpoon button), the Comet's own set (FI-6a-10, with the Line run button), the Mantis's own set (FI-6a-9, with the Perch button), the Vigil's own set (FI-6a-8), the Wraith's own set (FI-6a-7), the Lancer's own set (FI-6a-6) and the Dart's own set (FI-6a-3) carry it too; one per command set that carries it (four after the Zero Hour strip, FI-1; the four line infantry's own sets, FI-5a, carry it too) // merge with the Fray tree (24 on the Kiln track alone)
  writeFileSync(setsFile, JSON.stringify(sets));
  return dir;
}

describe('the Guard Area scenarios on the real 2050 rules', () => {
  it('pass: every bound and recorded hash holds, the replay from the command log is the same, and a checkpoint taken mid-patrol restores to the same game', () => {
    const r = run(PACKS, ['--replay', '--checkpoint', '4']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of FILES) expect(r.out, f).toContain(`PASS  u2050.${f}`);
    expect(r.out).toContain('4 passed, 0 failed, 0 skipped');
    expect(r.out).toContain('checkpoint conformance: 4 of 4 scenarios pass, 0 fail');
    expect(r.out.match(/replay u2050\.guard-zone-[a-z]+: controllers off, \d+ logged commands, \d+ recorded hashes match.*SAME/g)).toHaveLength(4);
    for (const f of FILES) expect(r.out, f).toMatch(/hashes: \d+ recorded hashes match/);
  });

  it('fail on named checks when the units have no Guard Area button: they stay where they were, nothing patrols, nothing is engaged', () => {
    const dir = packsWithoutGuardArea();
    const r = run(dir);
    expect(r.code).toBe(1);
    // the hashes differ too (the rules are different); the BOUNDS are what must name the mechanism
    const failing = r.out.split('\n').filter((l) => l.includes('FAIL ') && !l.includes('hashes:'));
    expect(failing.some((l) => /FAIL spread: 7 units were/.test(l))).toBe(true); // roam: not spread over the circle
    expect(failing.some((l) => /FAIL travel: s1 walked/.test(l))).toBe(true); //   roam: it does not patrol
    expect(failing.some((l) => /FAIL alive: e1 alive, expected dead/.test(l))).toBe(true); // engage: nobody went for the enemy
  });
});
