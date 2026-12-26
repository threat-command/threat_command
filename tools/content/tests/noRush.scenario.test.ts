// "No rush" (game setup, `SimConfig.noRushTicks`), the match half: Argent and Kiln skirmish AIs on the generated 2-player map (u2050.argent-vs-kiln-2p) with a 3-minute window (5400 ticks).
// In-process through the scenario runner, so a test can see who damaged whom each tick: an attack is damage one player's object does to an enemy player's, and with nobody else on the
// map any such damage in the window is the AI reaching out. The committed scenarios (packages/sim/scenarios/u2050/no-rush-3min-*.json) are run by the CLI below. The gate itself is
// packages/sim/src/aiplayer/noRush.ts; its unit tests are packages/sim/tests/aiplayer/noRush.test.ts.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateScenario } from '@threat-command/packs/sim';
import { compileContent, realParts, refMapBuilder, rulesetFromFiles, runScenario } from '@threat-command/sim';
import type { LibraryMap, ObjectId, ScenarioResult, SimEvent } from '@threat-command/sim';
import resolveMapRef from '../../../packages/mapkit/cli/mapRefs';
import { REPO } from './helpers';

const RULES = join(REPO, 'content/packs/u2050-rules/rules');
const KINDS = ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'specialPowers', 'skirmishAi'];
const DIR = join(REPO, 'packages/sim/scenarios/u2050');
const MATCH = join(DIR, 's-2p-12.json');
const POWERS = join(DIR, 'ai-abilities.json');
const COMMITTED = ['easy', 'normal', 'hard', 'defends'].map((n) => join(DIR, `no-rush-3min-${n}.json`));
const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const PACKS = join(REPO, 'content/packs');
const REFS = join(REPO, 'packages/mapkit/cli/mapRefs.ts');
/** Three minutes of game time at 30 ticks a second. */
const WINDOW = 5400;

let compiled: { ruleset: ReturnType<typeof rulesetFromFiles>; content: ReturnType<typeof compileContent> } | null = null;
function rules(): NonNullable<typeof compiled> {
  if (compiled === null) {
    const files: Record<string, { entries: unknown[] }> = {};
    for (const k of KINDS) if (existsSync(join(RULES, `${k}.json`))) files[k] = JSON.parse(readFileSync(join(RULES, `${k}.json`), 'utf8')) as { entries: unknown[] };
    const ruleset = rulesetFromFiles(files);
    compiled = { ruleset, content: compileContent(ruleset) };
  }
  return compiled;
}

interface Played {
  result: ScenarioResult;
  /** The first tick one player's object damaged an enemy player's, by the damaged player's id ("a" or "b"); absent when none did. */
  firstHit: Map<string, number>;
  /** Every special power fired: [tick, player index, power id]. */
  fired: [number, number, string][];
}

/** A match of the committed scenario `file` with `edit` applied to its document, played with the controllers on and no recorded hashes or checks. */
async function play(file: string, edit: (sc: Record<string, any>) => void): Promise<Played> {
  const doc = JSON.parse(readFileSync(file, 'utf8')) as Record<string, any>;
  delete doc['hashes'];
  doc['expect'] = [];
  edit(doc);
  const checked = validateScenario(doc);
  expect(checked.errors).toEqual([]);
  const sc = checked.value as never as { map: { ref: string }; players: { id: string }[] };
  const found = await resolveMapRef(sc.map.ref);
  if (found === null) throw new Error(`map ${sc.map.ref} is not in the library`);
  const library = new Map<string, LibraryMap>([[sc.map.ref, found]]);
  const { ruleset, content } = rules();
  const ownerOf = new Map<ObjectId, string>();
  const pending: SimEvent[] = [];
  const firstHit = new Map<string, number>();
  const fired: [number, number, string][] = [];
  const result = runScenario(checked.value as never, {
    content, ruleset, parts: realParts, mapBuilder: refMapBuilder(library),
    onEvents: (events) => { for (const e of events) { if (e.type === 'damaged') pending.push(e); if (e.type === 'specialPowerFired') fired.push([e.tick, e.player, e.power]); } },
    onTick: (_tick, world) => {
      for (const o of world.objects()) if (!ownerOf.has(o.id)) ownerOf.set(o.id, sc.players[o.owner - 1]?.id ?? `p${o.owner}`);
      for (const e of pending.splice(0)) {
        if (e.type !== 'damaged' || e.source === null) continue;
        const shooter = ownerOf.get(e.source);
        const victim = ownerOf.get(e.victim);
        if (shooter === undefined || victim === undefined || shooter === victim) continue;
        if (!firstHit.has(victim)) firstHit.set(victim, e.tick);
      }
    },
  });
  return { result, firstHit, fired };
}

const earliest = (p: Played): number => Math.min(...p.firstHit.values());

const cli = (args: string[]) => {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

describe('a 3-minute No rush window on the generated 2-player map', () => {
  it('easy: its first wave comes after three minutes, so it sends no attack inside the window even with no window set', async () => {
    // the difficulty ladder (docs/plans/DIFFICULTY_LADDER_2026-11-20.md) moved Easy's first wave later (waveAt 5 -> 8)
    const off = await play(MATCH, (sc) => { for (const p of sc.players) if (p.ai !== undefined) p.ai.difficulty = 'easy'; sc.run.maxTicks = WINDOW; });
    expect(off.result.ok).toBe(true);
    expect(off.firstHit.size).toBe(0);
  }, 120_000);

  for (const difficulty of ['normal', 'hard']) {
    it(`${difficulty}: the AIs that fight inside three minutes with no window send no attack before tick ${WINDOW} and attack soon after it`, async () => {
      const set = (sc: Record<string, any>): void => { for (const p of sc.players) if (p.ai !== undefined) p.ai.difficulty = difficulty; };
      // without the window they are in a firefight well before the end of it
      const off = await play(MATCH, (sc) => { set(sc); sc.run.maxTicks = WINDOW; });
      expect(off.firstHit.size).toBeGreaterThan(0);
      expect(earliest(off)).toBeLessThan(WINDOW - 1000);
      // with it: not one hit on either side until the window is over, and an attack in the next half minute
      const on = await play(MATCH, (sc) => { set(sc); sc.noRushTicks = WINDOW; sc.run.maxTicks = WINDOW + 900; });
      expect(on.result.ok).toBe(true);
      // both sides were hit (the map's third player "g" may be hit too: a missile in flight lands on its object whenever the AIs reach it; the ordering check below covers every victim)
      expect([...on.firstHit.keys()].filter((id) => id !== 'g' && id !== 'p0').sort()).toEqual(['a', 'b']);
      expect(earliest(on)).toBeGreaterThanOrEqual(WINDOW);
      // the half minute the comment above promises (900, not 600): Kiln item B's turret waits for spare power, which moved the first hit on hard from inside 20 s to 6016
      expect(earliest(on)).toBeLessThan(WINDOW + 900);
    }, 120_000);
  }

  it('a 1-minute window holds them for a minute and no longer', async () => {
    // the AIs' first wave is under way at about tick 3800, so a minute (1800 ticks) is over long before it: the window changes nothing and the game is the one with no window
    const none = await play(MATCH, (sc) => { sc.run.maxTicks = 5400; });
    const one = await play(MATCH, (sc) => { sc.noRushTicks = 1800; sc.run.maxTicks = 5400; });
    expect(earliest(one)).toBe(earliest(none));
    // ... while a window that is still open when the wave goes holds it until it closes
    const long = await play(MATCH, (sc) => { sc.noRushTicks = 4800; sc.run.maxTicks = 5400; });
    expect(earliest(none)).toBeLessThan(4800);
    expect(earliest(long)).toBeGreaterThanOrEqual(4800);
  }, 120_000);

  it('special powers wait for the end of the window, and are fired right after it', async () => {
    const off = await play(POWERS, (sc) => { sc.run.maxTicks = 6000; });
    expect(off.fired.length).toBeGreaterThanOrEqual(3);
    expect(Math.min(...off.fired.map((f) => f[0]))).toBeLessThan(WINDOW - 1500); // the ability match fires its first powers at about tick 3300
    const on = await play(POWERS, (sc) => { sc.noRushTicks = WINDOW; sc.run.maxTicks = 6000; });
    expect(on.fired.length).toBeGreaterThanOrEqual(3);
    // Powers aimed at the AI's own ground go out: FI-7 A2 Hardline (a wall across an approach to its own structure), FI-7 R1 Scrap Rain (scrap dropped near its own Chop Shop is economy, not
    // aggression), FI-7 K2 Conscription (two Levy batches beside its own Drill Yard or Hive: training) and FI-7 V Smoke Line (laid on its own ground, in front of the units that stand there;
    // the gate holds a line that starts outside it). Since the D2 roster work the Kiln AI holds the last two inside the window in this match (ticks 1932 and 3900).
    // Every other power waits for the window to end.
    const OWN_GROUND_POWERS = ['u2050.Power_Hardline', 'u2050.Power_ScrapRain', 'u2050.Power_Conscription', 'u2050.Power_SmokeLine'];
    const aimedOut = on.fired.filter((f) => !OWN_GROUND_POWERS.includes(f[2]));
    expect(Math.min(...aimedOut.map((f) => f[0]))).toBeGreaterThanOrEqual(WINDOW);
    // FI-7 F0: the old powers the AIs fired the moment the window closed are gone; the ones left (the hacks) the AI fires on its own rules, 391 ticks after the window in this match (it was under 120)
    expect(Math.min(...aimedOut.map((f) => f[0]))).toBeLessThan(WINDOW + 600);
    expect(on.firstHit.size).toBeGreaterThan(0);
    expect(earliest(on)).toBeGreaterThanOrEqual(WINDOW);
  }, 120_000);

  it('the committed scenarios hold their bounds and 250 recorded hashes each, replay from their command logs, and pass the checkpoint conformance (inside the window too)', () => {
    const r = cli([...COMMITTED, '--packs', PACKS, '--map-refs', REFS, '--replay', '--checkpoint', '4']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const n of ['easy', 'normal', 'hard', 'defends']) expect(r.out).toContain(`PASS  u2050.no-rush-3min-${n}`);
    expect(r.out.match(/250 recorded hashes match \(every 30 ticks\); 250 controller hashes match/g)?.length).toBe(4);
    expect(r.out.match(/: SAME/g)?.length).toBe(4);
    expect(r.out).toContain('4 passed, 0 failed, 0 skipped');
    expect(r.out).toContain('checkpoint conformance: 4 of 4 scenarios pass, 0 fail');
    expect(r.out).toMatch(/0 weaponFired events in ticks 0\.\.5400, expected 0/);
    expect(r.out).toMatch(/\d+ damaged events where \{"victim":"bk"\} in ticks 4200\.\.5400/);
  }, 300_000);

  it('a checkpoint taken inside the window restores to the same game (the team that waits on a held step waits on it still)', () => {
    const r = cli([COMMITTED[1] as string, '--packs', PACKS, '--map-refs', REFS, '--checkpoint-at', '3000,5300,5500', '--checkpoint-continue', '600']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoints: 3 of 3 reached');
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 120_000);
});
