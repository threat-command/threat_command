// The test-save maker and the page build the sim setup of a 2050 rules skirmish from ONE builder (`rulesSkirmishOf`, apps/game/src/sim/rulesSkirmish.ts). Before it, the maker built the block
// by hand and left out `aiAssist` (the Easy/Hard AI handicap), so seven committed saves recorded a world the page does not play and a real page refused them ("the world diverged by tick 300"),
// while `npm run test-saves -- --check` and testSaves.test.ts, replaying with the same hand-built setup, agreed with themselves. These tests state the handicap by hand (not through the
// code under test) and check it on what the save maker sends, and on what a committed save is replayed with.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSave } from '@threat-command/client/save/format';
import { compileMission } from '../../../../packages/packs/src/mission';
import type { MissionDoc } from '../../../../packages/packs/src/mission';
import { slotsForGame } from '../../src/ui/theme2050/setupModel';
import { rulesSkirmishOf } from '../../src/sim/rulesSkirmish';
import { SPECS } from '../../../../scripts/testSaves/specs';
import { REPO, compileMap, generals2050, modes2050, setupOf, simSetupOf, simSetupOfSave } from '../../../../scripts/testSaves/lib';

const EASY = { income: 1, buildTime: 0.9, armor: 0.9, damage: 0.9, range: 1, sight: 1 };
const HARD = { income: 1, buildTime: 1.08, armor: 1.08, damage: 1.08, range: 1, sight: 1 };
/** The handicap a slot with this level carries, by hand: Easy and Hard have one, Medium and a person have none. */
const handicap = (level: string | null | undefined): typeof EASY | undefined => (level === 'easy' ? EASY : level === 'hard' ? HARD : undefined);
const expectedAiAssist = (levels: readonly (string | null | undefined)[], kinds: readonly string[]): { player: number; assist: typeof EASY }[] | undefined => {
  const out = levels.flatMap((l, i) => (kinds[i] === 'ai' && handicap(l) !== undefined ? [{ player: i + 1, assist: handicap(l) as typeof EASY }] : []));
  return out.length === 0 ? undefined : out;
};

describe('the test-save maker sends the setup the page sends', () => {
  for (const id of ['argent-1v1-hard-mid', 'kiln-1v1-easy-late', 'kiln-1v1-normal-late']) {
    it(`${id}: the sim setup carries the AI handicap of its slots`, async () => {
      const spec = SPECS.find((s) => s.id === id)!;
      const setup = setupOf(spec);
      const slots = slotsForGame(setup, () => 0, modes2050(), generals2050());
      const sent = simSetupOf(setup, slots, await compileMap(setup), null).skirmish!;
      const want = expectedAiAssist(spec.slots.map((s) => s.mode), spec.slots.map((s) => (s.mode === 'human' ? 'human' : 'ai')));
      if (id === 'kiln-1v1-normal-late') expect(want).toBeUndefined();
      else expect(want).toHaveLength(1);
      expect(sent.aiAssist).toEqual(want);
      // and it is exactly what the page's builder makes of the same choices
      expect(sent).toEqual(rulesSkirmishOf({ slots, startingCash: setup.model.cash, modes: modes2050(), generals: generals2050(), ...(setup.model.noRush === undefined ? {} : { noRush: setup.model.noRush }), ...(setup.model.queueLimit === undefined ? {} : { queueLimit: setup.model.queueLimit }) }));
    }, 120_000);
  }

  it('a spec that names generals: the page builder and the save maker send the same block, with the general table, the slot\'s general and no mode on an Argent slot', async () => {
    const base = SPECS.find((s) => s.id === 'argent-1v1-hard-mid')!;
    const spec = { ...base, slots: [{ ...base.slots[0]!, general: 'skyward' }, { mode: 'hard' as const, side: 'argent' as const, general: 'random' }] };
    const setup = setupOf(spec);
    const slots = slotsForGame(setup, () => 0.5, modes2050(), generals2050());
    const sent = simSetupOf(setup, slots, await compileMap(setup), null).skirmish!;
    expect(sent.generalUpgrades).toEqual({ skyward: 'u2050.Upgrade_GeneralSkyward', hardlight: 'u2050.Upgrade_GeneralHardlight', netrunner: 'u2050.Upgrade_GeneralNetrunner', ironclad: 'u2050.Upgrade_GeneralIronclad', host: 'u2050.Upgrade_GeneralHost', firestorm: 'u2050.Upgrade_GeneralFirestorm', 'ghost-cell': 'u2050.Upgrade_GeneralGhostCell', 'sky-rats': 'u2050.Upgrade_GeneralSkyRats', wreckers: 'u2050.Upgrade_GeneralWreckers', swarm: 'u2050.Upgrade_GeneralSwarm', colossus: 'u2050.Upgrade_GeneralColossus', grid: 'u2050.Upgrade_GeneralGrid' }); // the Null Directive's three (N0), and Kiln's three (K12) and Fray's three (F11) are in the table too
    expect(sent.slots?.map((x) => [x.general, x.generalHidden, x.mode])).toEqual([['skyward', undefined, undefined], ['hardlight', true, undefined]]);
    expect(sent).toEqual(rulesSkirmishOf({ slots, startingCash: setup.model.cash, modes: modes2050(), generals: generals2050(), ...(setup.model.noRush === undefined ? {} : { noRush: setup.model.noRush }) }));
    // a spec that names none sends no general table and Standard on its Argent slot: the setup the maker always made
    const plain = setupOf(base);
    const plainSent = simSetupOf(plain, slotsForGame(plain, () => 0, modes2050(), generals2050()), await compileMap(plain), null).skirmish!;
    expect(plainSent.slots?.[0]).toMatchObject({ general: 'standard' });
    expect(plainSent.generalUpgrades).toBeDefined();
    expect(plain.generals).toBeUndefined();
  }, 120_000);

  for (const spec of SPECS) {
    it(`${spec.id}: the committed save is replayed with the handicap its slots carry`, async () => {
      const save = parseSave(JSON.parse(readFileSync(`${REPO}content/test-saves/${spec.id}.tcsave`, 'utf8')));
      const slots = (save.start as unknown as { slots: { kind: string; difficulty: string | null }[] }).slots;
      const sent = (await simSetupOfSave(save)).skirmish!;
      expect(sent.aiAssist).toEqual(expectedAiAssist(slots.map((s) => s.difficulty), slots.map((s) => s.kind)));
    }, 120_000);
  }
});

describe('a mission save keeps its mission', () => {
  it('start.mission survives simSetupOfSave: the setup plays the mission, not a plain skirmish', async () => {
    const save = parseSave(JSON.parse(readFileSync(`${REPO}content/test-saves/${SPECS[0]!.id}.tcsave`, 'utf8')));
    const doc = JSON.parse(readFileSync(`${REPO}content/campaign/act1/landfall.json`, 'utf8')) as MissionDoc;
    const mission = { id: doc.id, difficulty: 'easy' as const, mission: compileMission(doc, 'easy') };
    expect((await simSetupOfSave(save)).skirmish!.mission).toBeUndefined();
    const withMission = { ...save, start: { ...save.start, mission } } as typeof save;
    expect((await simSetupOfSave(withMission)).skirmish!.mission).toEqual(mission);
  }, 120_000);
});
