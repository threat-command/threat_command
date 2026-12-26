// Generals slice G1 on the real 2050 ruleset and the real sim host, through the save maker's own path (the page's setup builder, `rulesSkirmishOf`): a slot's general is the player upgrade it owns at
// tick 0 and a Standard slot owns none; a Fray slot keeps its mode and a Kiln slot takes a general (K12); a save made from a match with a general reloads and plays on, and the descriptor that the save keeps names the general.
import { describe, expect, it } from 'vitest';
import type { CompiledMap } from '@threat-command/mapkit';
import { parseSave } from '@threat-command/client/save/format';
import { slotsForGame } from '../../src/ui/theme2050/setupModel';
import { directSetup } from '../../src/ui/theme2050/directStart';
import type { SkirmishSlotSetup } from '../../src/sim/protocol';import { SimHost } from '../../src/sim/simHost';
import type { TestSaveSpec } from '../../../../scripts/testSaves/specs';
import { compileMap, generals2050, host, loadSave, makeSave, modes2050, rules2050, setupOf, simSetupOf } from '../../../../scripts/testSaves/lib';

const SKYWARD = 'u2050.Upgrade_GeneralSkyward';
const HARDLIGHT = 'u2050.Upgrade_GeneralHardlight';
const NETRUNNER = 'u2050.Upgrade_GeneralNetrunner';
const IRONCLAD = 'u2050.Upgrade_GeneralIronclad';
const HOST = 'u2050.Upgrade_GeneralHost';
const FIRESTORM = 'u2050.Upgrade_GeneralFirestorm';
const AGGRESSIVE = 'u2050.Upgrade_ModeAggressive';
const DEFENSIVE = 'u2050.Upgrade_ModeDefensive';

const specOf = (slots: TestSaveSpec['slots'], over: Partial<TestSaveSpec> = {}): TestSaveSpec => ({
  id: 'g1-test', title: 'G1 test', minutes: 1, seed: 7, form: { seed: 1101, players: slots.length, size: 'S' }, slots, noRush: 5, focus: '', ...over,
});
const upgradesOf = (h: SimHost, player: number): string[] => [...(h.currentWorld as NonNullable<SimHost['currentWorld']>).players[player]!.upgrades].sort();

let mapOf: CompiledMap | undefined;
/** The sim host started at tick 0 for a spec, by the same steps `makeSave` takes (setup, the slots the game starts with, the page's builder), with `random` fixed. */
async function started(spec: TestSaveSpec, random: () => number = () => 0): Promise<{ h: SimHost; slots: SkirmishSlotSetup[]; skirmish: NonNullable<ReturnType<typeof simSetupOf>['skirmish']> }> {
  const setup = setupOf(spec);
  mapOf ??= await compileMap(setup);
  const slots = slotsForGame(setup, random, modes2050(), generals2050());
  const sim = simSetupOf(setup, slots, mapOf, null);
  const x = host();
  x.h.handle({ t: 'init', setup: sim });
  if (x.h.currentWorld === null) throw new Error(`the sim did not start: ${x.posted.filter((p) => p.t === 'error').map((p) => (p as { message: string }).message).join('; ')}`);
  return { h: x.h, slots, skirmish: sim.skirmish as NonNullable<typeof sim.skirmish> };
}

describe('the grant, on the real ruleset', () => {
  it('an Argent slot with the general Skyward owns its upgrade at tick 0 and no mode upgrade; the Null Directive slot owns Grid\'s (N8: no mode)', async () => {
    const a = await started(specOf([{ mode: 'human', side: 'argent', general: 'skyward' }, { mode: 'normal', side: 'null-directive', general: 'grid' }]));
    expect((a.h.currentWorld as NonNullable<SimHost['currentWorld']>).tick).toBe(0);
    expect(upgradesOf(a.h, 1)).toEqual([SKYWARD]);
    expect(upgradesOf(a.h, 2)).toEqual(['u2050.Upgrade_GeneralGrid']); // a Null Directive slot takes a general like the rest, and no mode
    expect(a.slots[0]).toMatchObject({ faction: 'u2050.FactionArgent', general: 'skyward' });
    expect(a.slots[0]).not.toHaveProperty('mode');
    expect(a.slots[1]).toMatchObject({ faction: 'u2050.FactionNullDirective', general: 'grid' });
    expect(a.slots[1]).not.toHaveProperty('mode');
    expect(a.skirmish.generalUpgrades).toEqual({ skyward: SKYWARD, hardlight: HARDLIGHT, netrunner: NETRUNNER, ironclad: IRONCLAD, host: HOST, firestorm: FIRESTORM, wreckers: 'u2050.Upgrade_GeneralWreckers', 'ghost-cell': 'u2050.Upgrade_GeneralGhostCell', 'sky-rats': 'u2050.Upgrade_GeneralSkyRats', swarm: 'u2050.Upgrade_GeneralSwarm', colossus: 'u2050.Upgrade_GeneralColossus', grid: 'u2050.Upgrade_GeneralGrid' }); // Kiln's three and F11: Fray's three join the table, and the Null Directive's three (N0)
    expect(a.skirmish.modeUpgrades).toBeUndefined(); // no faction has modes: the table is not sent
  }, 120_000);

  it('a Standard Argent slot owns neither a general\'s upgrade nor a mode\'s', async () => {
    const a = await started(specOf([{ mode: 'human', side: 'argent' }, { mode: 'normal', side: 'argent', general: 'standard' }]));
    expect(upgradesOf(a.h, 1)).toEqual([]);
    expect(upgradesOf(a.h, 2)).toEqual([]);
    expect(a.slots.map((s) => s.general)).toEqual(['standard', 'standard']);
  }, 120_000);

  it('a Null Directive mirror (N8: it has generals): Standard owns nothing, a Swarm slot owns its upgrade, and the general table is sent', async () => {
    const a = await started(specOf([{ mode: 'human', side: 'null-directive' }, { mode: 'normal', side: 'null-directive', general: 'swarm' }]));
    expect(a.skirmish.generalUpgrades).toMatchObject({ swarm: 'u2050.Upgrade_GeneralSwarm', colossus: 'u2050.Upgrade_GeneralColossus', grid: 'u2050.Upgrade_GeneralGrid' });
    expect(upgradesOf(a.h, 1)).toEqual([]);
    expect(upgradesOf(a.h, 2)).toEqual(['u2050.Upgrade_GeneralSwarm']);
  }, 120_000);

  it('a Kiln slot with a general owns that general\'s upgrade at tick 0 and no mode upgrade; a Standard Kiln slot owns none (K12: Kiln takes a general, not a mode)', async () => {
    const a = await started(specOf([{ mode: 'human', side: 'kiln', general: 'ironclad' }, { mode: 'normal', side: 'kiln', general: 'host' }]));
    expect(upgradesOf(a.h, 1)).toEqual([IRONCLAD]);
    expect(upgradesOf(a.h, 2)).toEqual([HOST]);
    expect(a.slots.map((x) => x.general)).toEqual(['ironclad', 'host']);
    for (const sl of a.slots) expect(sl).not.toHaveProperty('mode');
    const std = await started(specOf([{ mode: 'human', side: 'kiln' }, { mode: 'normal', side: 'kiln', general: 'standard' }]));
    expect(upgradesOf(std.h, 1)).toEqual([]);
    expect(upgradesOf(std.h, 2)).toEqual([]);
  }, 120_000);

  it('an AI slot set to random owns one of the three generals for a fixed random, never Standard, and the slot is marked hidden', async () => {
    const seen = new Set<string>();
    for (const [r, want] of [[0, SKYWARD], [0.4, HARDLIGHT], [0.99, NETRUNNER]] as const) {
      const a = await started(specOf([{ mode: 'human', side: 'kiln' }, { mode: 'normal', side: 'argent', general: 'random' }]), () => r);
      expect(upgradesOf(a.h, 2)).toEqual([want]);
      expect(a.slots[1]).toMatchObject({ generalHidden: true });
      expect(a.slots[1]?.general).not.toBe('random');
      expect(a.slots[1]?.general).not.toBe('standard');
      seen.add(want);
    }
    expect(seen.size).toBe(3);
  }, 120_000);

  it('an AI with no general picked, on Argent or on a Random faction that lands on Argent, owns a general\'s upgrade at tick 0 (never Standard) and is marked hidden', async () => {
    const fixed = await started(specOf([{ mode: 'human', side: 'kiln' }, { mode: 'normal', side: 'argent' }]), () => 0.4);
    expect(upgradesOf(fixed.h, 2)).toEqual([HARDLIGHT]);
    expect(fixed.slots[1]).toMatchObject({ general: 'hardlight', generalHidden: true });
    // the faction is drawn first (0: Argent, the first side), then the general (0.99: Netrunner)
    const draws = [0, 0.99];
    const any = await started(specOf([{ mode: 'human', side: 'kiln' }, { mode: 'normal', side: 'random' }]), () => draws.shift() ?? 0);
    expect(any.slots[1]).toMatchObject({ faction: 'u2050.FactionArgent', general: 'netrunner', generalHidden: true });
    expect(upgradesOf(any.h, 2)).toEqual([NETRUNNER]);
  }, 120_000);

  it('refuses to start a descriptor whose slot has a general and a mode, and one naming a general the table lacks', async () => {
    const a = await started(specOf([{ mode: 'human', side: 'argent', general: 'skyward' }, { mode: 'normal', side: 'kiln' }]));
    const sim = simSetupOf(setupOf(specOf([{ mode: 'human', side: 'argent', general: 'skyward' }, { mode: 'normal', side: 'kiln' }])), a.slots, mapOf as CompiledMap, null);
    const both = { ...sim, skirmish: { ...sim.skirmish!, slots: [{ ...a.slots[0]!, mode: 'aggressive' }, a.slots[1]!] } };
    const x = host();
    x.h.handle({ t: 'init', setup: both });
    expect(x.posted.some((m) => m.t === 'error' && /never both/.test(m.message))).toBe(true);
    const lacking = { ...sim, skirmish: { ...sim.skirmish!, generalUpgrades: { hardlight: HARDLIGHT } } };
    const y = host();
    y.h.handle({ t: 'init', setup: lacking });
    expect(y.posted.some((m) => m.t === 'error' && /skyward/.test(m.message))).toBe(true);
  }, 120_000);
});

describe('a direct start', () => {
  it('&general=skyward on a seed link grants the upgrade to player 1 through the shell\'s own steps (the link\'s setup, the slots the game starts with, the page\'s builder, the host)', async () => {
    rules2050(); // the page has loaded the ruleset (and so the sides) before a link starts
    const setup = await directSetup(new URLSearchParams('mapseed=1101&mapsize=S&general=skyward'), async () => 2, generals2050());
    const slots = slotsForGame(setup, () => 0, modes2050(), generals2050());
    const sim = simSetupOf(setup, slots, await compileMap(setup), null);
    const x = host();
    x.h.handle({ t: 'init', setup: sim });
    expect(upgradesOf(x.h, 1)).toEqual([SKYWARD]);
    // the same link without &general= is a Standard Argent
    const plain = await directSetup(new URLSearchParams('mapseed=1101&mapsize=S'), async () => 2, generals2050());
    const y = host();
    y.h.handle({ t: 'init', setup: simSetupOf(plain, slotsForGame(plain, () => 0, modes2050(), generals2050()), await compileMap(plain), null) });
    expect(upgradesOf(y.h, 1)).toEqual([]);
  }, 180_000);
});

describe('a save made from a match with a general', () => {
  it('names the general in its start descriptor, reloads by replaying across the handover without the world diverging, and the player still owns the general\'s upgrade', async () => {
    const spec = specOf([{ mode: 'human', side: 'argent', general: 'skyward' }, { mode: 'easy', side: 'argent', general: 'random' }], { id: 'g1-save', minutes: 4 });
    const made = await makeSave(spec);
    const start = parseSave(JSON.parse(JSON.stringify(made.save))).start as unknown as { setup: { generals?: string[] }; slots: SkirmishSlotSetup[] };
    expect(start.setup.generals).toEqual(['skyward', 'random']);
    expect(start.slots[0]).toMatchObject({ general: 'skyward' });
    expect(start.slots[1]).toMatchObject({ general: 'skyward', generalHidden: true }); // the maker's fixed random draws the first general
    const { result, h } = await loadSave(parseSave(JSON.parse(JSON.stringify(made.save))), false);
    expect(result, 'the reload').toMatchObject({ ok: true, tick: made.save.sim.tick, hash: made.save.sim.hash, via: 'replay' });
    expect(upgradesOf(h, 1)).toContain(SKYWARD);
    expect(upgradesOf(h, 2)).toContain(SKYWARD);
    expect(upgradesOf(h, 1)).not.toContain(AGGRESSIVE);
  }, 600_000);
});
