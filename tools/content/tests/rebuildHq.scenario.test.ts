// Report threat_command-21: once a faction's headquarters is destroyed, its constructor can raise a new one. Every faction's builder offers its headquarters in the build menu (the bar's last
// structure button), and each scenario of packages/sim/scenarios/u2050/construction kills the headquarters and has the builder place and finish another on the committed rules.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO, toolchain } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/construction');
const HQS: Record<string, [string, string, string]> = {
  'argent': ['u2050.Mason', 'u2050.CommandHub', 'u2050.Cmd_BuildCommandHub'],
  'fray': ['u2050.Tinker', 'u2050.Hideout', 'u2050.Cmd_BuildHideout'],
  'kiln': ['u2050.Rigger', 'u2050.CommandBunker', 'u2050.Cmd_BuildCommandBunker'],
  'null-directive': ['u2050.Assembler', 'u2050.Core', 'u2050.Cmd_BuildCore'],
};

describe('a lost headquarters can be raised again', () => {
  it("every faction builder's command set holds a construct button for its headquarters, and no button was dropped for room", () => {
    const { built } = toolchain();
    const objects = built.files['objects']!.entries as Record<string, any>[];
    const sets = built.files['commandSets']!.entries as Record<string, any>[];
    const commands = built.files['commands']!.entries as Record<string, any>[];
    for (const [builder, hq, button] of Object.values(HQS)) {
      const set = sets.find((s) => s.id === objects.find((o) => o.id === builder)!.commandSet)!;
      const cmds = set.slots.map((s: any) => commands.find((c) => c.id === s.command)!);
      const found = cmds.filter((c: any) => c.action === 'dozerConstruct' && c.object === hq);
      expect(found.map((c: any) => c.id)).toEqual([button]);
      expect(objects.find((o) => o.id === hq)!.buildable).toBe('yes');
      expect(objects.find((o) => o.id === hq)!.maxSimultaneousOfType).toBe(1);
    }
    // generals-fray F9/F11 left the last three trains off the Chop Shop's wide bar; with the generals-null build (N5-N7) a unit a general adds is never on the base bar at all
    // (it is on its general's own bar), so no train button is dropped, and no builder's HQ button is.
    expect(built.report.droppedButtons).toEqual([]);
  });

  it('the scenarios are exactly three per faction plus the two Fray Caravan cap cases (a runner that finds none would pass vacuously)', () => {
    const perFaction = Object.keys(HQS).flatMap((s) => [`hq-cap-alive-${s}.json`, `hq-cap-site-${s}.json`, `rebuild-hq-${s}.json`]);
    expect(readdirSync(DIR).sort()).toEqual([...perFaction, 'hq-cap-cache-caravan-fray.json', 'hq-cap-packed-fray.json'].sort());
  });

  it('the headquarters is killed and rebuilt once and finishes; a second order is refused while the original stands or a site is under construction (the cap is one)', () => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, DIR, '--packs', join(REPO, 'content/packs')], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1' } });
    expect(r.stderr).toBe('');
    expect(r.stdout).toContain('14 passed, 0 failed, 0 skipped');
    expect(r.stdout.match(/ok {3}templateCount: p has 1 complete u2050\./g)?.length).toBe(4);
    expect(r.status).toBe(0);
  }, 180_000);
});
