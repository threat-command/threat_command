// L2/L3 of docs/plans/2050-generals-build.md: the card sets are data (`generals.json` cards and ladders) compiled into wrapper sciences, command sets, trait upgrades and game bonus rows. The
// committed file builds the table below; edited copies of it are refused with the reason. Expected values are written out.
import { describe, expect, it } from 'vitest';
import { buildRules } from '../build-rules';
import type { BuiltRules } from '../build-rules';
import { loadArchetypes } from '../lib/archetypes';
import { loadGenerals, parseGeneralsFile } from '../lib/generals';
import { loadModel } from '../lib/model';
import { REPO, clone, entriesOf } from './helpers';

type Any = Record<string, any>;

const real = (): Any => JSON.parse(JSON.stringify(loadGenerals(REPO)));
const build = (edit?: (g: Any) => void): BuiltRules => {
  const g = real();
  edit?.(g);
  const parsed = parseGeneralsFile(g);
  return buildRules({ lib: loadArchetypes(), models: loadModel(REPO, undefined, parsed) });
};
const refused = (edit: (g: Any) => void, pattern: RegExp): void => { expect(() => build(edit)).toThrow(pattern); };

let committed: BuiltRules | null = null;
const built = (): BuiltRules => (committed ??= build());
const science = (b: BuiltRules, id: string): Any => entriesOf(b, 'sciences').find((s) => s['id'] === id) as Any;

describe('the committed cards in the built rules', () => {
  it('make 192 cards: three at each of ranks 2 to 5 on each of sixteen ladders (Argent\'s four, Kiln\'s four, K13, Fray\'s four, F12, and the Null Directive\'s four, N9), every one cost 1', () => {
    const rows = built().cards;
    expect(rows).toHaveLength(192);
    for (const [faction, ladders] of [['argent', ['Standard', 'Skyward', 'Hardlight', 'Netrunner']], ['kiln', ['Standard', 'Ironclad', 'Host', 'Firestorm']], ['fray', ['Standard', 'Wreckers', 'GhostCell', 'SkyRats']], ['null-directive', ['Standard', 'Swarm', 'Colossus', 'Grid']]] as const) {
      for (const ladder of ladders) {
        for (const rank of [2, 3, 4, 5]) expect(rows.filter((r) => r.faction === faction && r.ladder === ladder && r.rank === rank), `${faction} ${ladder} rank ${rank}`).toHaveLength(3);
      }
    }
    for (const r of rows) expect(science(built(), r.science), r.science).toMatchObject({ purchaseCost: 1, grantable: true });
  });

  it('gives Fray\'s unit cards the unit science, its power cards the power science (the capstones too) and its trait cards their upgrade, and a clashing key prints as one name', () => {
    const rows = built().cards.filter((r) => r.faction === 'fray');
    const row = (ladder: string, rank: number, card: string) => rows.find((r) => r.ladder === ladder && r.rank === rank && r.card === card)!;
    expect(row('Wreckers', 2, 'Heap')).toMatchObject({ kind: 'unit', grants: ['u2050.Science_Unit_Heap'] });
    expect(row('GhostCell', 2, 'Mirage').grants).toEqual(['u2050.Science_Unit_Mirage']);
    expect(row('SkyRats', 2, 'Buzzard').grants).toEqual(['u2050.Science_Unit_Buzzard']);
    expect(row('Wreckers', 5, 'Scrap Detonation')).toMatchObject({ kind: 'power', grants: ['u2050.Science_ScrapDetonation'] });
    expect(row('GhostCell', 5, 'Turncoat').grants).toEqual(['u2050.Science_Turncoat']);
    expect(row('SkyRats', 5, 'Locust Run').grants).toEqual(['u2050.Science_LocustRun']);
    expect(row('Standard', 2, 'Scrap Rain').grants).toEqual(['u2050.Science_ScrapRain']);
    expect(row('Standard', 4, 'Welded Plating')).toMatchObject({ kind: 'trait', grants: ['u2050.Upgrade_TraitWeldedPlating'] });
    expect(row('Wreckers', 4, 'Welded Plating').grants).toEqual(['u2050.Upgrade_TraitWeldedPlating']); // one card on two ladders
    expect(row('SkyRats', 5, 'Cheap Rotors').grants).toEqual(['u2050.Upgrade_TraitCheapRotors']);
    for (const id of ['u2050.Science_ScrapDetonation', 'u2050.Science_Turncoat', 'u2050.Science_LocustRun']) expect(science(built(), id), id).toMatchObject({ purchaseCost: 0, grantable: true });
    // 15 power, 3 unit and 30 trait wrappers on four ladders: the Standard ladder has 3 power cards, each general ladder 4 (a capstone) and a rank-2 unit card
    expect(rows.filter((r) => r.kind === 'power')).toHaveLength(15);
    expect(rows.filter((r) => r.kind === 'unit')).toHaveLength(3);
    expect(rows.filter((r) => r.kind === 'trait')).toHaveLength(30);
  });

  it('gives a unit card the unit science, a power card its power science and a trait card its upgrade', () => {
    const rows = built().cards.filter((r) => r.faction === 'argent' || r.faction === 'kiln');
    const row = (ladder: string, rank: number, card: string) => rows.find((r) => r.ladder === ladder && r.rank === rank && r.card === card)!;
    expect(row('Skyward', 2, 'Overwatch')).toMatchObject({ kind: 'trait', science: 'u2050.Science_Card_Skyward_R2_Overwatch', grants: ['u2050.Upgrade_TraitOverwatch'] });
    expect(row('Hardlight', 2, 'Canopy').grants).toEqual(['u2050.Science_Unit_Canopy']);
    expect(row('Netrunner', 2, 'Rookery').grants).toEqual(['u2050.Science_Unit_Rookery']);
    expect(row('Skyward', 5, 'Strike Corridor')).toMatchObject({ kind: 'power', grants: ['u2050.Science_StrikeCorridor'] });
    expect(row('Netrunner', 5, 'Total Network').grants).toEqual(['u2050.Science_TotalNetwork']);
    expect(row('Hardlight', 5, 'Stand Fast').grants).toEqual(['u2050.Science_StandFast']);
    expect(row('Standard', 4, 'Long Optics')).toMatchObject({ kind: 'trait', grants: ['u2050.Upgrade_TraitLongOptics'] });
    // K13: the Kiln ladders (a card whose name two ladders share is keyed by its ladder: Ironclad Long Barrels prints as Long Barrels)
    expect(row('Ironclad', 2, 'Crucible')).toMatchObject({ kind: 'unit', grants: ['u2050.Science_Unit_Crucible'] });
    expect(row('Host', 2, 'Stoker').grants).toEqual(['u2050.Science_Unit_Stoker']);
    expect(row('Firestorm', 2, 'Cinder').grants).toEqual(['u2050.Science_Unit_Cinder']);
    expect(row('Ironclad', 5, 'Unbroken')).toMatchObject({ kind: 'power', grants: ['u2050.Science_Unbroken'] });
    expect(row('Host', 5, 'Total Mobilisation').grants).toEqual(['u2050.Science_TotalMobilisation']);
    expect(row('Firestorm', 5, 'Firebreak').grants).toEqual(['u2050.Science_Firebreak']);
    expect(row('Ironclad', 4, 'Ironclad Long Barrels')).toMatchObject({ kind: 'trait', science: 'u2050.Science_Card_Ironclad_R4_IroncladLongBarrels', grants: ['u2050.Upgrade_TraitIroncladLongBarrels'] });
    expect(row('Standard', 4, 'Standard Long Barrels')).toMatchObject({ kind: 'trait', science: 'u2050.Science_Card_Standard_R4_StandardLongBarrels' });
    expect(row('Standard', 2, 'Coolant Burst').grants).toEqual(['u2050.Science_CoolantBurst']);
  });

  it('keeps the powers behind their cards: the underlying science costs nothing and nothing buys it', () => {
    for (const id of ['u2050.Science_StrikeCorridor', 'u2050.Science_TotalNetwork', 'u2050.Science_StandFast', 'u2050.Science_RelayDrop']) {
      expect(science(built(), id), id).toMatchObject({ purchaseCost: 0, grantable: true });
    }
    expect(science(built(), 'u2050.Science_Unit_Stratos')).toBeUndefined(); // the Stratos is from the start now, so no card science
    expect(science(built(), 'u2050.Science_Unit_Canopy')).toMatchObject({ purchaseCost: 0 });
  });

  it('makes the weapon-bonus rows each card names', () => {
    const rows = (entriesOf(built(), 'gameData')[0] as Any).weaponBonuses as Any[];
    expect(rows.find((r) => r.condition === 'trait.LongOptics.0')).toEqual({ condition: 'trait.LongOptics.0', field: 'range', percent: 110 });
    expect(rows.find((r) => r.condition === 'trait.StrafingRuns.0')).toEqual({ condition: 'trait.StrafingRuns.0', field: 'damage', percent: 115 });
  });

  it('Overwatch makes the Stratos\'s Mesh reach 25% further and its gun follow it, and Skyward\'s Relay Drop spawns two Talons', () => {
    const up = entriesOf(built(), 'upgrades').find((u) => u['id'] === 'u2050.Upgrade_TraitOverwatch') as Any;
    expect(up.playerEffects).toEqual({ factors: { 'mesh.reach.stratos': 1.25 } });
    const stratosAura = ((entriesOf(built(), 'objects') as Any[]).find((o) => o['id'] === 'u2050.Stratos')!.components as Any[]).find((c) => c.type === 'aura')!;
    expect(stratosAura.config).toMatchObject({ reachFactor: 'mesh.reach.stratos' });
    const rows = (entriesOf(built(), 'gameData')[0] as Any).weaponBonuses as Any[];
    expect(rows.find((r) => r.condition === 'trait.Overwatch.0')).toEqual({ condition: 'trait.Overwatch.0', field: 'range', percent: 125 });
    const stratos = (entriesOf(built(), 'objects') as Any[]).find((o) => o['id'] === 'u2050.Stratos')!;
    expect((stratos.components as Any[]).find((c) => c.key === 'trait.Overwatch.bonus.0')).toMatchObject({ type: 'upgrade.weaponBonus', config: { triggeredBy: ['u2050.Upgrade_TraitOverwatch'], condition: 'trait.Overwatch.0' } });
    const relayDrop = ((entriesOf(built(), 'objects') as Any[]).find((o) => o['id'] === 'u2050.CommandHub')!.components as Any[]).find((c) => c.type === 'power.spawn' && c.config.specialPower === 'u2050.Power_RelayDrop')!;
    expect(relayDrop.config.upgradeOcls).toEqual([{ science: 'u2050.Science_Card_Skyward_R3_RelayDrop', ocl: 'u2050.OCL_RelayDropTalons' }]);
    const talons = (entriesOf(built(), 'objectCreationLists') as Any[]).find((o) => o['id'] === 'u2050.OCL_RelayDropTalons')!;
    expect(talons.steps).toMatchObject([
      { objects: ['u2050.RelayPylon'], count: 1 },
      { objects: ['u2050.Talon'], count: 2 },
      { objects: ['u2050.RelayDropAnchor'], count: 1 },
    ]);
  });
});

describe('a card label', () => {
  it('prints on the panel where the key differs: two cards with different keys and one label build, and each button and science is called by the label', () => {
    const b = build((g) => { g.cards['Wide Mesh'].label = 'Long Barrels'; g.cards['Long Optics'].label = 'Long Barrels'; });
    const rows = b.cards.filter((r) => r.card === 'Wide Mesh' || r.card === 'Long Optics');
    expect(rows.map((r) => `${r.ladder}/${r.card}`).sort()).toEqual(['Hardlight/Wide Mesh', 'Netrunner/Wide Mesh', 'Standard/Long Optics', 'Standard/Wide Mesh']);
    for (const r of rows) {
      expect(b.labels[r.command], r.card).toEqual({ label: 'Long Barrels', tip: expect.any(String) });
      expect(science(b, r.science), r.card).toMatchObject({ label: 'Long Barrels' });
    }
    expect(new Set(rows.map((r) => r.science)).size).toBe(4);
    expect(entriesOf(b, 'upgrades').find((u) => u['id'] === 'u2050.Upgrade_TraitWideMesh')).toMatchObject({ label: 'Long Barrels' });
  });
  it('is the key when there is no label, and a blank or non-text label is refused', () => {
    expect(built().labels[built().cards.find((r) => r.card === 'Wide Mesh')!.command]!.label).toBe('Wide Mesh');
    refused((g) => { g.cards['Wide Mesh'].label = ' '; }, /label must be the name the panel prints/);
    refused((g) => { g.cards['Wide Mesh'].label = 4; }, /label must be the name the panel prints/);
  });
});

describe('the build refuses a card set that is wrong', () => {
  const card = (g: Any, name: string): Any => g.cards[name];
  const ladder = (g: Any, general: string | null): Any => g.ladders.find((l: Any) => l.general === general);

  it('a trait key outside the vocabulary, and a price (cost) with the reason', () => {
    refused((g) => { card(g, 'Wide Mesh').effects.speed = [{ kinds: ['vehicle'], percent: 10 }]; }, /unknown trait key "speed"/);
  });
  it('a trait card with a cost builds (K7: refunds use the price paid) as playerEffects.cost on its upgrade, naming units only', () => {
    const b = build((g) => { card(g, 'Wide Mesh').effects.cost = [{ kinds: ['vehicle'], percent: -30 }]; });
    const up = entriesOf(b, 'upgrades').find((u) => u['id'] === 'u2050.Upgrade_TraitWideMesh') as Any;
    expect(up.playerEffects.cost).toHaveLength(1);
    expect(up.playerEffects.cost[0].percent).toBe(-30);
    expect(up.playerEffects.cost[0].objects.length).toBeGreaterThan(0);
    for (const id of up.playerEffects.cost[0].objects as string[]) expect(((entriesOf(b, 'objects').find((o) => o['id'] === id) as Any).kinds as string[]), id).not.toContain('structure');
    refused((g) => { card(g, 'Wide Mesh').effects.cost = [{ kinds: ['structure'], percent: -10 }]; }, /is a structure; a trait price change reaches units only/);
  });
  it('an unknown factor, a weapon-bonus field that is not damage, range or rateOfFire, and a start level that is not a rank', () => {
    refused((g) => { card(g, 'Wide Mesh').effects.factors = { 'mesh.sight': 2 }; }, /unknown factor "mesh.sight"/);
    refused((g) => { card(g, 'Long Optics').effects.weaponBonus[0].field = 'accuracy'; }, /field must be one of/);
    refused((g) => { card(g, 'Veteran Crews').effects.startVeterancy[0].level = 'legend'; }, /level must be one of/);
  });
  it('a selector that selects nothing', () => {
    refused((g) => { delete card(g, 'Hardened Plating').effects.health[0].kinds; delete card(g, 'Hardened Plating').effects.health[0].notKinds; }, /selects nothing/);
  });
  it('a set that is not three different cards, a card the library does not have, and a rank outside 2 to 5', () => {
    refused((g) => { ladder(g, null).ranks['2'] = ['Relay Drop', 'Blind']; }, /must name three different cards/);
    refused((g) => { ladder(g, null).ranks['2'] = ['Relay Drop', 'Blind', 'Blind']; }, /must name three different cards/);
    refused((g) => { ladder(g, null).ranks['2'][2] = 'Mystery Card'; }, /"Mystery Card", which is not in cards/);
    refused((g) => { ladder(g, null).ranks['6'] = ['Relay Drop', 'Blind', 'Wide Mesh']; }, /the ladder has ranks 2 to 5/);
  });
  it('a second ladder for one general, and a general with no ladder', () => {
    refused((g) => { g.ladders.push(clone(ladder(g, 'skyward'))); }, /a second ladder for/);
    refused((g) => { g.ladders = g.ladders.filter((l: Any) => l.general !== 'netrunner'); }, /netrunner/);
  });
  it('a card name that is not words', () => {
    refused((g) => { g.cards['lower case'] = card(g, 'Wide Mesh'); }, /the name starts with a capital letter/);
  });
  it('a unit card whose unit is not added by a card, and a unit added by a card that no card of its general grants', () => {
    refused((g) => { card(g, 'Canopy').unit = 'talon'; }, /talon/);
    refused((g) => { ladder(g, 'hardlight').ranks['2'] = ['Wide Mesh', 'Blind', 'Hot Pads']; }, /canopy/i);
  });
  it('a power card whose power is not one a card grants', () => {
    refused((g) => { g.cards['Wide Mesh'] = { kind: 'power', power: 'No Such Power', text: 'x' }; }, /No Such Power/);
  });
});
