// P5, skirmish modes (docs/plans/2050-originality.md section 15): the two mode upgrades the toolchain makes, the bonuses Design hung on them, and the
// manifest that tells the page which upgrade each mode grants. Expectations are written out here; the scenario packages/sim/scenarios/u2050/modes proves the numbers in the sim.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO, entriesOf, objectOf, toolchain } from './helpers';

type Any = Record<string, any>;
const json = (rel: string): Any => JSON.parse(readFileSync(join(REPO, rel), 'utf8')) as Any;

describe('the mode upgrades', () => {
  const upgrade = (id: string): Any => entriesOf(toolchain().built, 'upgrades').find((e) => e['id'] === id) as Any;

  it('are two player upgrades that cost nothing and are bought nowhere', () => {
    for (const id of ['u2050.Upgrade_ModeDefensive', 'u2050.Upgrade_ModeAggressive']) {
      expect(upgrade(id)).toMatchObject({ type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true });
      for (const c of entriesOf(toolchain().built, 'commands')) expect((c as Any)['upgrade']).not.toBe(id);
    }
    expect(upgrade('u2050.Upgrade_ModeDefensive').label).toBe('Defensive');
    expect(upgrade('u2050.Upgrade_ModeAggressive').label).toBe('Aggressive');
  });

  it('have a name and a line of words for the Tooltip', () => {
    const strings = (json('content/packs/u2050-rules/ui/strings/en.json').strings as Any[]).map((e) => [e.key, e.value]);
    expect(strings).toEqual(expect.arrayContaining([['u2050.upgrade_modedefensive.name', 'Defensive'], ['u2050.upgrade_modeaggressive.name', 'Aggressive']]));
    expect(strings.find(([k]) => k === 'u2050.upgrade_modedefensive.desc')?.[1]).toContain('hidden from opponents');
  });

  it('are the roster\'s, so a match that filters by roster still owns them', () => {
    expect(toolchain().built.roster.upgrades).toEqual(expect.arrayContaining(['u2050.Upgrade_ModeDefensive', 'u2050.Upgrade_ModeAggressive']));
  });
});

describe('the mode bonuses (Design, docs/plans/2050-originality.md section 15)', () => {
  const objects = (): Any[] => entriesOf(toolchain().built, 'objects') as Any[];
  const holders = (upgrade: string): string[] => objects().filter((o) => (o['components'] as Any[]).some((c) => (c.config?.triggeredBy ?? []).includes(upgrade))).map((o) => o['id'] as string).sort();

  it('Defensive: the Defensive looks are the generals\' now, not a mode: Kiln\'s Cool defences, the Blockhouse and Rotary Turret looks are the Ironclad general\'s (the scorch component and the heat component\'s coolUpgrade read its upgrade), the Tinker\'s the Ghost Cell general\'s, the Sentinel\'s and Veto\'s (more armour and shared damage) the Grid general\'s; Argent and Kiln defences carry no health bonus any more; the Relay Pylon\'s arc gun is Argent\'s Hardlight general now, not a mode', () => {
    // the Blockhouse, Rotary Turret and Tinker hold the Defensive look (upgrade.modelCondition user1, FI-5f); the Flak Nest's +25 percent placeholder is gone; the Relay Pylon no longer holds the mode (the Hardlight general does)
    expect(holders('u2050.Upgrade_ModeDefensive')).toEqual([]); // every faction has generals, so the Defensive look is a general's: Kiln's defences hold the Ironclad general's (K12), the Tinker the Ghost Cell general's (F11), the Sentinel and Veto the Grid general's (N8)
    expect(holders('u2050.Upgrade_GeneralIronclad').filter((id) => id.endsWith('Blockhouse') || id.endsWith('RotaryTurret'))).toEqual(['u2050.Blockhouse', 'u2050.RotaryTurret']);
    expect((objectOf(toolchain().built, 'u2050.FlakNest').components as Any[]).some((c) => c.type === 'upgrade.maxHealth'), 'Flak Nest').toBe(false);
    const sentinel = objectOf(toolchain().built, 'u2050.Sentinel');
    expect((objectOf(toolchain().built, 'u2050.Veto').components as Any[]).find((c) => c.key === 'up.GeneralGrid.0')).toMatchObject({ type: 'upgrade.armorSet', config: { triggeredBy: ['u2050.Upgrade_GeneralGrid'] } }); // the Veto is in the Lattice too (C4)
    expect((sentinel.components as Any[]).find((c) => c.key === 'up.GeneralGrid.0')).toMatchObject({ type: 'upgrade.armorSet', config: { triggeredBy: ['u2050.Upgrade_GeneralGrid'] } });
    expect((sentinel.components as Any[]).find((c) => c.type === 'lattice')).toMatchObject({ config: { range: 200, requiresUpgrade: 'u2050.Upgrade_GeneralGrid' } });
    expect((objectOf(toolchain().built, 'u2050.Veto').components as Any[]).find((c) => c.type === 'lattice')).toMatchObject({ config: { range: 200, requiresUpgrade: 'u2050.Upgrade_GeneralGrid' } });
    expect((sentinel.components as Any[]).find((c) => c.type === 'body.structure').config.maxHealth).toBe(650); // no health bonus any more
    // the +25 percent placeholder is gone from Argent and Kiln
    for (const id of ['u2050.Interceptor', 'u2050.RailBattery', 'u2050.Blockhouse', 'u2050.RotaryTurret']) {
      expect((objectOf(toolchain().built, id).components as Any[]).some((c) => c.type === 'upgrade.maxHealth' && (c.config.triggeredBy ?? []).includes('u2050.Upgrade_ModeDefensive')), id).toBe(false);
    }
    // Argent's Defensive units are the Hardlight general's: the same weapon-set and look modules, triggered by its upgrade
    const pylon = objectOf(toolchain().built, 'u2050.RelayPylon');
    expect((pylon.components as Any[]).find((c) => c.type === 'upgrade.weaponSet')).toMatchObject({ config: { triggeredBy: ['u2050.Upgrade_GeneralHardlight'] } });
    expect((pylon.components as Any[]).find((c) => c.type === 'upgrade.modelCondition')).toMatchObject({ config: { triggeredBy: ['u2050.Upgrade_GeneralHardlight'] } });
    // Cool defences: both Kiln defences scorch and run cool under the Ironclad general (K12; it was Kiln's Defensive mode), and the Fusion Furnace has no field any more (Smog is gone)
    for (const id of ['u2050.Blockhouse', 'u2050.RotaryTurret']) {
      const comps = objectOf(toolchain().built, id).components as Any[];
      expect(comps.find((c) => c.type === 'scorchField'), id).toMatchObject({ config: { weapon: `u2050.Weapon_${id.slice(6)}Burn`, requiresUpgrade: 'u2050.Upgrade_GeneralIronclad' } });
      expect(comps.find((c) => c.type === 'heat'), id).toMatchObject({ config: { coolUpgrade: 'u2050.Upgrade_GeneralIronclad' } });
      expect(comps.find((c) => c.type === 'upgrade.modelCondition'), id).toMatchObject({ config: { triggeredBy: ['u2050.Upgrade_GeneralIronclad'] } });
    }
    expect(((objectOf(toolchain().built, 'u2050.FusionFurnace').components as Any[])).some((c) => c.type === 'scorchField' || c.type === 'smogField')).toBe(false);
    // the other heat objects carry no cool upgrade: Aggressive and every other Kiln unit still burn
    expect((objectOf(toolchain().built, 'u2050.Ram').components as Any[]).find((c) => c.type === 'heat')).toMatchObject({ config: { coolUpgrade: '' } });
  });

  it('Aggressive gives a unit, not a bonus: no object has a module for it', () => {
    expect(holders('u2050.Upgrade_ModeAggressive')).toEqual([]);
  });
});

describe('the manifest and the committed files agree', () => {
  const modes = (json('content/games/2050.json').setup as Any).modes as Any[];

  it('the 2050 manifest names the two modes in the order the setup lists them, each with the upgrade the ruleset has', () => {
    expect(modes.map((m) => [m.key, m.label, m.upgrade])).toEqual([['defensive', 'Defensive', 'u2050.Upgrade_ModeDefensive'], ['aggressive', 'Aggressive', 'u2050.Upgrade_ModeAggressive']]);
    const committed = json('content/packs/u2050-rules/rules/upgrades.json').entries as Any[];
    for (const m of modes) expect(committed.find((u) => u.id === m.upgrade)).toMatchObject({ type: 'player' });
  });

  it('Zero Hour and the test game have no modes: no setup control, no grant', () => {
    expect((json('content/games/zh.json').setup as Any | undefined)?.modes).toBeUndefined();
    expect((json('content/games/test-native.json').setup as Any | undefined)?.modes).toBeUndefined();
    expect(readFileSync(join(REPO, 'content/packs/u2050-rules/rules/upgrades.json'), 'utf8')).toContain('Upgrade_ModeDefensive');
  });
});

describe('the Aggressive assets, built only by an Aggressive player (assignments.json production)', () => {
  const herald = (): Any => objectOf(toolchain().built, 'u2050.Herald');

  it("is buildable, waits for the Grid general's upgrade alone, and is on Grid's Fabricator bar (not the base one) and the roster", () => {
    expect(herald().buildable).toBe('yes');
    expect(herald().prerequisites).toEqual([{ upgrade: 'u2050.Upgrade_GeneralGrid' }]);
    const fab = entriesOf(toolchain().built, 'commandSets').find((s) => s['id'] === 'u2050.Set_Fabricator_Grid') as Any;
    const base = entriesOf(toolchain().built, 'commandSets').find((s) => s['id'] === 'u2050.Set_Fabricator') as Any;
    const train = entriesOf(toolchain().built, 'commands').find((c) => c['id'] === 'u2050.Cmd_TrainHerald') as Any;
    expect(train).toMatchObject({ action: 'unitBuild', object: 'u2050.Herald' });
    expect((fab.slots as Any[]).map((s) => s.command)).toContain('u2050.Cmd_TrainHerald');
    expect((base.slots as Any[]).map((s) => s.command)).not.toContain('u2050.Cmd_TrainHerald');
    expect(toolchain().built.roster.objects).toContain('u2050.Herald');
  });

  it('the Null Directive\'s Aggressive unit, on its factory\'s bar and waiting for the Aggressive mode alone (Argent\'s, Kiln\'s and Fray\'s went to generals); the other objects with an upgrade prerequisite are the Argent, Kiln and Fray general units and the five later Null Directive entries and the Writ', () => {
    const withUpgrade = entriesOf(toolchain().built, 'objects')
      .filter((o) => ((o as Any)['prerequisites'] as Any[]).some((p) => 'upgrade' in p))
      .map((o) => (o as Any)['id']).sort();
    // the five later Null Directive entries and the Writ wait for Escalation Protocol, not a mode; the Canopy, Forward Relay, Rookery, Stratos and Talon wait for an Argent general and the Cinder, Crucible, Forge Crawler and Stoker for a Kiln one (generals.json), not a mode
    // F12: the Buzzard, Heap and Mirage wait for their general's unit card (Sky Rats, Wreckers, Ghost Cell), the Gnat for the Sky Rats general
    expect(withUpgrade).toEqual(['u2050.Auger', 'u2050.Batch', 'u2050.Blackout', 'u2050.Buzzard', 'u2050.Canopy', 'u2050.Cinder', 'u2050.Crucible', 'u2050.Decree', 'u2050.ForgeCrawler', 'u2050.ForwardRelay', 'u2050.Gnat', 'u2050.Heap', 'u2050.Herald', 'u2050.Lien', 'u2050.Mandate', 'u2050.Mirage', 'u2050.Phalanx', 'u2050.Rookery', 'u2050.Spindle', 'u2050.Stoker', 'u2050.Stratos', 'u2050.Talon', 'u2050.WarRig', 'u2050.Writ']);
    expect(objectOf(toolchain().built, 'u2050.ForwardRelay').prerequisites).toEqual([{ upgrade: 'u2050.Upgrade_GeneralNetrunner' }]); // Argent's Aggressive unit is the Netrunner general's
    const sets = entriesOf(toolchain().built, 'commandSets') as Any[];
    expect(objectOf(toolchain().built, 'u2050.Herald').prerequisites).toEqual([{ upgrade: 'u2050.Upgrade_GeneralGrid' }]); // the Null Directive's Aggressive unit is the Grid general's
    expect(objectOf(toolchain().built, 'u2050.ForgeCrawler').prerequisites).toEqual([{ upgrade: 'u2050.Upgrade_GeneralHost' }]); // Kiln's Aggressive unit is the Host general's
    expect(objectOf(toolchain().built, 'u2050.Crucible').prerequisites).toContainEqual({ upgrade: 'u2050.Upgrade_GeneralIronclad' });
    // F11: the War Rig waits for the Wreckers general, not a mode, and Standard's Chop Shop bar does not list it
    expect(objectOf(toolchain().built, 'u2050.WarRig').prerequisites).toEqual([{ upgrade: 'u2050.Upgrade_GeneralWreckers' }]);
    expect(objectOf(toolchain().built, 'u2050.WarRig').buildable).toBe('yes');
    expect((sets.find((s) => s['id'] === 'u2050.Set_ChopShop').slots as Any[]).map((s) => s.command)).not.toContain('u2050.Cmd_TrainWarRig');
  });
});
