// The thirteen committed test saves (content/test-saves, docs/qa/test-saves.md): each loads the way the page loads a save (map made again from the start descriptor and checked against its
// logicHash, the worker restoring the checkpoint) and reaches the hashes the file says; two also replay from the start across the handover. When the rules, the sim or the generator
// change, the failure names the save: `npm run test-saves` makes them again.
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSave } from '@threat-command/client/save/format';
import { SPECS } from '../../../../scripts/testSaves/specs';
import { REPO, loadSave } from '../../../../scripts/testSaves/lib';
import type { World } from '@threat-command/sim';

const file = (id: string): string => `${REPO}content/test-saves/${id}.tcsave`;
const read = (id: string) => parseSave(JSON.parse(readFileSync(file(id), 'utf8')));

describe('the test saves', () => {
  it('are the specs\' thirteen files, 2050 games started in progress, small enough to commit, and cover all four factions, all difficulties, 2 to 4 players and five stages', () => {
    expect(SPECS).toHaveLength(13);
    const saves = SPECS.map((s) => read(s.id));
    let bytes = 0;
    for (const s of SPECS) bytes += statSync(file(s.id)).size;
    expect(bytes).toBeLessThan(8 * 1024 * 1024);
    expect(saves.every((s) => s.meta.game === '2050' && s.start.kind === '2050.skirmish' && (s.start as { prelude?: unknown }).prelude !== undefined && s.sim.state === undefined)).toBe(true);
    const mine = saves.map((s) => s.meta.players[0]?.faction);
    for (const f of ['Argent', 'Kiln', 'Fray']) expect(mine.filter((x) => x === `u2050.Faction${f}`).length).toBeGreaterThanOrEqual(3);
    expect(mine.filter((x) => x === 'u2050.FactionNullDirective')).toHaveLength(1);
    expect(new Set(saves.flatMap((s) => s.meta.players.slice(1).map((p) => p.difficulty)))).toEqual(new Set(['easy', 'normal', 'hard']));
    expect(new Set(saves.map((s) => s.meta.players.length))).toEqual(new Set([2, 3, 4]));
    expect(new Set(saves.map((s) => s.meta.tick))).toEqual(new Set([9000, 12600, 14400, 18000, 21600, 36000])); // 14400 is argent-1v1-hard-mid, moved to 8:00 by the Zero Hour strip (40b62cad)
    expect(saves.some((s) => s.meta.players.some((p) => p.team !== undefined))).toBe(true);
  });

  for (const spec of SPECS) {
    it(`${spec.id} loads to its saved hashes by replaying the opening, with the person in control`, async () => {
      const save = read(spec.id);
      const { result, h, ms } = await loadSave(save, false);
      expect(result, spec.id).toMatchObject({ ok: true, tick: save.sim.tick, hash: save.sim.hash, controllersHash: save.sim.controllersHash, via: 'replay' });
      console.log(`load ${spec.id}: ${ms} ms`);
      const w = h.currentWorld as World;
      expect(w.players[1]?.type).toBe('human');
      // the page starts every 2050 game with one superweapon per player, and that setting is hashed: a load that lacks it plays another world (the browser refused the Fray save at tick 300)
      expect(w.superweaponRestriction).toBe(1);
      expect(w.objects().filter((o) => o.owner === 1 && o.template.kinds.includes('structure')).length).toBeGreaterThanOrEqual(4);
    }, 600_000);
  }
});
