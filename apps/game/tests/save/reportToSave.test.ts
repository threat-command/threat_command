// `npm run reports -- save` (scripts/reportToSave.ts): a report of a synthetic 2050 game (a generated map, one person against an Easy AI, a few logged player orders) becomes a save the
// game loads. The report is made by running the real sim host the way the page does and keeping what the reporter keeps (tick, world hash, content hash, the command log, a setup with its
// ruleset and map bytes taken out). The converter sees only that, so it has to rebuild the map, ruleset and orders itself.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { parseSave } from '@threat-command/client/save/format';
import type { World } from '@threat-command/sim';
import type { ReportContext } from '../../../../packages/client/src/report/model';
import { main, parseSaveArgs, saveFromReport } from '../../../../scripts/reportToSave';
import type { ReportCommand } from '../../../../scripts/reportToSave';
import { compileMap, generals2050, host, loadSave, modes2050, setupOf, simSetupOf } from '../../../../scripts/testSaves/lib';
import type { TestSaveSpec } from '../../../../scripts/testSaves/specs';
import { slotsForGame } from '../../src/ui/theme2050/setupModel';
import { SaveService } from '../../src/save/saveService';
import type { SaveHost } from '../../src/save/saveService';
import type { FromSim } from '../../src/sim/protocol';

const TICKS = 360;
const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');

/** A game as the page runs it, and the report it would leave at `TICKS`. `hashAt200` is the world's own hash at tick 200 of that run. */
async function playedGame(slotSpecs: TestSaveSpec['slots'] = [{ mode: 'human', side: 'fray' }, { mode: 'easy', side: 'argent' }], faction = 'u2050.FactionFray') {
  const setup = setupOf({
    id: 'r', title: 'r', minutes: 0, seed: 61, focus: '', noRush: 5, cash: 12000, queueLimit: 15,
    form: { seed: 4711, players: 2, size: 'S', symmetry: 'auto', water: 'none', roads: 'some', layout: 'auto' },
    slots: slotSpecs,
  });
  const compiled = await compileMap(setup);
  const slots = slotsForGame(setup, () => 0, modes2050(), generals2050());
  const sim = simSetupOf(setup, slots, compiled, null);
  const x = host();
  x.h.handle({ t: 'init', setup: sim as never });
  const w = x.h.currentWorld as World;
  const mine = w.objects().filter((o) => o.owner === 1 && o.slots.locomotion !== undefined).map((o) => o.id);
  expect(mine.length).toBeGreaterThan(0);
  let hashAt200 = '';
  for (let t = 1; t <= TICKS; t++) {
    if (t === 50) w.enqueue({ type: 'move', player: 1, objects: mine, to: { x: 300, y: 300 } } as never, 'player');
    if (t === 120) w.enqueue({ type: 'stop', player: 1, objects: mine } as never, 'player');
    if (t === 130) w.enqueue({ type: 'move', player: 1, objects: mine, to: { x: 500, y: 450 } } as never, 'player');
    x.h.stepOnce(true);
    if (t === 200) hashAt200 = hex(w.hash());
  }
  x.h.handle({ t: 'report', id: 1, pause: true });
  const rep = x.posted.find((p) => p.t === 'report') as Extract<FromSim, { t: 'report' }> & { hash: string; contentHash: string; commandLog: ReportCommand[] };
  // what the reporter keeps of the setup: the skirmish block, the seed, the map's meta (the generator settings and hashes), no ruleset and no map bytes
  const kept = { kind: 'rules', seed: 61, files: { objects: { omitted: 'ruleset file', entries: 1 } }, spawns: [], map: { map: { id: compiled.id, meta: compiled.map.meta } }, skirmish: (sim as unknown as { skirmish: object }).skirmish };
  const context = {
    game: '2050', map: { id: compiled.id, logicHash: compiled.logicHash, seed: 61, identity: null },
    sim: { tick: rep.tick, worldHash: rep.hash, pausedBefore: false, contentHash: rep.contentHash, commandCount: rep.commandLog.length, commandsFile: 'commands.json', setup: kept },
    player: { index: 1, faction }, selection: { ids: [], templates: [] }, camera: { x: 812.5, y: 477.25, zoom: 640, yaw: 0.25 }, build: { id: 'abc1234567', gitSha: null, dirty: false },
  } as unknown as ReportContext;
  return { context, commands: rep.commandLog, hashAt200, reportHash: rep.hash };
}

describe('a report becomes a save', () => {
  it('converts to a save whose load reaches the report\'s world hash at the report\'s tick, with the report\'s camera, and the game service accepts it', async () => {
    const g = await playedGame();
    expect(g.context.sim?.tick).toBe(TICKS);
    expect(g.commands.filter((c) => c.source === 'player')).toHaveLength(3);
    const r = await saveFromReport({ id: 'syn', context: g.context, commands: g.commands });
    expect(r.hashMatches).toBe(true);
    expect(r.worldHash).toBe(g.reportHash);
    expect(r.commandsUsed).toBe(3);

    const save = parseSave(JSON.parse(JSON.stringify({ ...r.save, thumbnail: null })));
    expect(save.meta).toMatchObject({ game: '2050', tick: TICKS, map: { id: g.context.map.id } });
    expect(save.sim.hash).toBe(g.reportHash);
    expect(save.client.camera).toEqual({ x: 812.5, y: 477.25, zoom: 640, yaw: 0.25 });
    expect(save.meta.players.map((p) => [p.faction, p.kind, p.difficulty])).toEqual([['u2050.FactionFray', 'human', null], ['u2050.FactionArgent', 'ai', 'easy']]);
    expect(save.start).toMatchObject({ kind: '2050.skirmish', map: { logicHash: g.context.map.logicHash } });
    expect((save.start as { setup: { model: { cash: number; queueLimit: number; noRush: number } } }).setup.model).toMatchObject({ cash: 12000, queueLimit: 15, noRush: 5 });

    // the load the page does: the map generated again, the setup rebuilt from the save's start, the log replayed to the hashes
    const loaded = await loadSave(save, false);
    expect(loaded.result).toMatchObject({ ok: true, tick: TICKS, hash: g.reportHash, via: 'replay' });
    expect(hex((loaded.h.currentWorld as World).hash())).toBe(g.reportHash);

    // SaveService accepts it as a 2050 skirmish of this build
    const stub = { content: { id: '2050' } } as unknown as SaveHost;
    const service = new SaveService(stub, async () => new MemoryContentStore(), 'b');
    service.register('2050.skirmish', async () => undefined);
    expect(service.check(save)).toBeNull();
  }, 240_000);

  it('a report of a game with a general converts to a save that names it: the setup\'s general beside its mode, a drawn random one as the key it drew, still hidden in the slot', async () => {
    const g = await playedGame([{ mode: 'human', side: 'argent', general: 'netrunner' }, { mode: 'easy', side: 'argent', general: 'random' }], 'u2050.FactionArgent');
    const r = await saveFromReport({ id: 'syn', context: g.context, commands: g.commands });
    expect(r.hashMatches).toBe(true);
    const save = parseSave(JSON.parse(JSON.stringify({ ...r.save, thumbnail: null })));
    const start = save.start as unknown as { setup: { generals?: string[]; modes?: string[] }; slots: { general?: string; generalHidden?: boolean; mode?: string }[] };
    expect(start.setup.generals).toEqual(['netrunner', 'skyward']); // the maker's fixed random draws the first general
    expect(start.setup.modes).toEqual(['', '']);
    expect(start.slots.map((x) => [x.general, x.generalHidden, x.mode])).toEqual([['netrunner', undefined, undefined], ['skyward', true, undefined]]);
    const loaded = await loadSave(save, false);
    expect(loaded.result).toMatchObject({ ok: true, tick: TICKS, hash: g.reportHash, via: 'replay' });
    const upgrades = (n: number): string[] => [...(loaded.h.currentWorld as World).players[n]!.upgrades];
    expect(upgrades(1)).toContain('u2050.Upgrade_GeneralNetrunner');
    expect(upgrades(2)).toContain('u2050.Upgrade_GeneralSkyward');
  }, 240_000);

  it('--until keeps the commands up to that tick: the save is that game at tick 200 and plays on to the report\'s hash', async () => {
    const g = await playedGame();
    const r = await saveFromReport({ id: 'syn', context: g.context, commands: g.commands }, { until: 200 });
    expect(r.hashMatches).toBeNull();
    expect(r.tick).toBe(200);
    expect(r.worldHash).toBe(g.hashAt200);
    expect(r.commandsUsed).toBe(3);
    expect(r.save.sim.log.filter((c) => c.source === 'player').map((c) => c.tick)).toEqual([50, 120, 130]);
    const early = await saveFromReport({ id: 'syn', context: g.context, commands: g.commands }, { until: 100 });
    expect(early.commandsUsed).toBe(1);
    expect(early.save.sim.log.filter((c) => c.source === 'player').map((c) => c.tick)).toEqual([50]);
    // loaded at 200 and played on 160 ticks, the world is the report's world (nothing but the logged orders and the AI's own were left out)
    const loaded = await loadSave(r.save, false);
    expect(loaded.result).toMatchObject({ ok: true, tick: 200, hash: g.hashAt200 });
    for (let i = 0; i < TICKS - 200; i++) loaded.h.stepOnce(true);
    expect(hex((loaded.h.currentWorld as World).hash())).toBe(g.reportHash);
  }, 240_000);

  it('refuses what it cannot rebuild the same: a tick past the report, another ruleset, another game', async () => {
    const g = await playedGame();
    await expect(saveFromReport({ id: 'syn', context: g.context, commands: g.commands }, { until: TICKS + 1 })).rejects.toThrow(/--until must be a whole tick from 1 to 360/);
    const otherRules = { ...g.context, sim: { ...g.context.sim!, contentHash: 'deadbeef' } } as ReportContext;
    await expect(saveFromReport({ id: 'syn', context: otherRules, commands: g.commands })).rejects.toThrow(/contentHash .* the report has deadbeef/);
    const dropped = g.commands.filter((c) => c.source !== 'player' || c.tick !== 120);
    await expect(saveFromReport({ id: 'syn', context: g.context, commands: dropped })).rejects.toThrow(/world hash/);
    await expect(saveFromReport({ id: 'syn', context: { ...g.context, game: 'zh' } as ReportContext, commands: g.commands })).rejects.toThrow(/only 2050/);
  }, 240_000);

  it('the command line: reads <id>/commands.json, writes the file, and rejects bad arguments', async () => {
    expect(parseSaveArgs(['abc', '--until', '120', '--out', 'x.tcsave'])).toEqual({ id: 'abc', until: 120, out: 'x.tcsave' });
    expect(() => parseSaveArgs(['abc'])).toThrow(/usage/);
    expect(() => parseSaveArgs(['abc', '--until', 'soon', '--out', 'x'])).toThrow(/whole tick/);
    const dir = mkdtempSync(join(tmpdir(), 'rep-save-'));
    try {
      const g = await playedGame();
      const { mkdirSync, writeFileSync } = await import('node:fs');
      mkdirSync(join(dir, 'r1'));
      writeFileSync(join(dir, 'r1', 'commands.json'), JSON.stringify({ schema: 'gen.report-commands/1', tick: TICKS, commands: g.commands }));
      const out = join(dir, 'out', 'syn.tcsave');
      const lines: string[] = [];
      const log = console.log;
      console.log = (s: string) => void lines.push(s);
      let code: number;
      try { code = await main(['r1', '--out', out], dir, () => ({ summary: { id: 'r1', dir: join(dir, 'r1') }, context: g.context })); } finally { console.log = log; }
      expect(code).toBe(0);
      expect(lines.join('\n')).toContain(`world hash ${g.reportHash} = the report's`);
      expect(parseSave(readFileSync(out, 'utf8')).sim.hash).toBe(g.reportHash);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 240_000);
});
