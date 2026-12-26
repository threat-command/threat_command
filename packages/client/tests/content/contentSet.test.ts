// The content set (docs/formats/content-set.md): the manifest fields the page reads, the ids helpers, and the stock game's sides as the page derives them from its ruleset.
import { describe, expect, it } from 'vitest';
import { activeContentSet, contentSetOf, hasActiveContentSet, generalUpgradeTable, mapIdOf, modeUpgradeTable, setActiveContentSet } from '../../src/content/contentSet';
import { readFileSync } from 'node:fs';
import { localName, namespaceOf, qualify } from '../../src/content/ids';
import { factionRowsOf, sideTable } from '../../src/content/sides';
import { STOCK_FACTIONS, STOCK_MANIFEST, stockContent } from '../ui/sides';

const manifest = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  schema: 'gen.game/0', id: 'tn', label: 'Test native', namespace: 'tn', packs: { rules: 'tn-rules', maps: 'tn-maps', skin: 'tn-skin' }, ...over,
});

describe('contentSetOf', () => {
  it('reads the packs, namespace, roster, default map, sides and UI kind', () => {
    const c = stockContent();
    expect(c).toMatchObject({
      id: 'zh', namespace: 'zh', layout: { rules: 'zh-rules', maps: 'zh-maps', skin: 'zh-skin' }, roster: 'zh-all-sides', defaultMap: 'zh.tournament-desert',
      rosterAliases: { core: 'zh-core-m6', m6b: 'zh-usa-china-m6b' }, ui: { kind: 'wnd', fallback: 'html' },
    });
    expect(c.sides).toHaveLength(12);
  });

  it('a game that says nothing else uses the HTML UI, every playable faction, no roster, no default map, and a front-door card', () => {
    expect(contentSetOf(manifest())).toMatchObject({ roster: null, defaultMap: null, sides: 'ruleset', ui: { kind: 'html' }, rosterAliases: {}, frontDoor: 'card' });
    expect(contentSetOf(manifest({ frontDoor: 'none' })).frontDoor).toBe('none');
    expect(() => contentSetOf(manifest({ frontDoor: 'hidden' }))).toThrow(/frontDoor/);
  });

  it('a game offers no skirmish modes unless the manifest lists them, and Zero Hour lists none', () => {
    expect(contentSetOf(manifest()).modes).toEqual([]);
    expect(stockContent().modes).toEqual([]);
  });

  it('reads setup.modes in order, as the setup lists them, with the upgrade each grants', () => {
    const modes = [{ key: 'calm', label: 'Calm', upgrade: 'tn.Upgrade_Calm' }, { key: 'rage', label: 'Rage', upgrade: 'tn.Upgrade_Rage' }];
    const c = contentSetOf(manifest({ setup: { modes } }));
    expect(c.modes).toEqual(modes);
    expect(modeUpgradeTable(c.modes)).toEqual({ calm: 'tn.Upgrade_Calm', rage: 'tn.Upgrade_Rage' });
  });

  it('refuses modes that are not { key, label, upgrade }, repeat a key, or use the setup\'s own "random"', () => {
    expect(() => contentSetOf(manifest({ setup: { modes: [{ key: 'a', label: 'A' }] } }))).toThrow(/setup.modes must be/);
    expect(() => contentSetOf(manifest({ setup: { modes: 'all' } }))).toThrow(/setup.modes must be/);
    const m = { key: 'a', label: 'A', upgrade: 'tn.Upgrade_A' };
    expect(() => contentSetOf(manifest({ setup: { modes: [m, m] } }))).toThrow(/unique/);
    expect(() => contentSetOf(manifest({ setup: { modes: [{ ...m, key: 'random' }] } }))).toThrow(/random/);
  });

  it('the 2050 manifest in the repo lists Defensive then Aggressive, so Defensive is the default', () => {
    const c = contentSetOf(JSON.parse(readFileSync(new URL('../../../../content/games/2050.json', import.meta.url), 'utf8')));
    expect(c.modes).toEqual([{ key: 'defensive', label: 'Defensive', upgrade: 'u2050.Upgrade_ModeDefensive' }, { key: 'aggressive', label: 'Aggressive', upgrade: 'u2050.Upgrade_ModeAggressive' }]);
  });

  it('reads setup.generals in order with the faction and upgrade of each, and a game without them has none', () => {
    expect(contentSetOf(manifest()).generals).toEqual([]);
    expect(stockContent().generals).toEqual([]);
    const generals = [{ key: 'ace', faction: 'tn.FactionA', label: 'Ace', upgrade: 'tn.Upgrade_GeneralAce' }, { key: 'bolt', faction: 'tn.FactionA', label: 'Bolt', upgrade: 'tn.Upgrade_GeneralBolt' }];
    const c = contentSetOf(manifest({ setup: { generals } }));
    expect(c.generals).toEqual(generals);
    expect(generalUpgradeTable(c.generals)).toEqual({ ace: 'tn.Upgrade_GeneralAce', bolt: 'tn.Upgrade_GeneralBolt' });
  });

  it('refuses generals that are not { key, faction, label, upgrade }, repeat a key, or use the setup\'s own "random" or "standard"', () => {
    const g = { key: 'a', faction: 'tn.F', label: 'A', upgrade: 'tn.Upgrade_A' };
    expect(() => contentSetOf(manifest({ setup: { generals: [{ key: 'a', label: 'A', upgrade: 'u' }] } }))).toThrow(/setup.generals must be/);
    expect(() => contentSetOf(manifest({ setup: { generals: 'all' } }))).toThrow(/setup.generals must be/);
    expect(() => contentSetOf(manifest({ setup: { generals: [g, g] } }))).toThrow(/unique/);
    expect(() => contentSetOf(manifest({ setup: { generals: [{ ...g, key: 'random' }] } }))).toThrow(/random/);
    expect(() => contentSetOf(manifest({ setup: { generals: [{ ...g, key: 'standard' }] } }))).toThrow(/standard/);
  });

  it('the 2050 manifest in the repo lists the generals of Argent, Kiln, Fray and the Null Directive', () => {
    const c = contentSetOf(JSON.parse(readFileSync(new URL('../../../../content/games/2050.json', import.meta.url), 'utf8')));
    expect(c.generals.map((g) => [g.key, g.faction, g.upgrade])).toEqual([
      ['skyward', 'u2050.FactionArgent', 'u2050.Upgrade_GeneralSkyward'], ['hardlight', 'u2050.FactionArgent', 'u2050.Upgrade_GeneralHardlight'], ['netrunner', 'u2050.FactionArgent', 'u2050.Upgrade_GeneralNetrunner'],
      ['ironclad', 'u2050.FactionKiln', 'u2050.Upgrade_GeneralIronclad'], ['host', 'u2050.FactionKiln', 'u2050.Upgrade_GeneralHost'], ['firestorm', 'u2050.FactionKiln', 'u2050.Upgrade_GeneralFirestorm'],
      ['wreckers', 'u2050.FactionFray', 'u2050.Upgrade_GeneralWreckers'], ['ghost-cell', 'u2050.FactionFray', 'u2050.Upgrade_GeneralGhostCell'], ['sky-rats', 'u2050.FactionFray', 'u2050.Upgrade_GeneralSkyRats'], // F11
      ['swarm', 'u2050.FactionNullDirective', 'u2050.Upgrade_GeneralSwarm'], ['colossus', 'u2050.FactionNullDirective', 'u2050.Upgrade_GeneralColossus'], ['grid', 'u2050.FactionNullDirective', 'u2050.Upgrade_GeneralGrid'],
    ]);
  });

  it('refuses a manifest that does not name its packs, namespace or schema, saying which', () => {
    expect(() => contentSetOf(manifest({ packs: { rules: 'a', maps: 'b' } }))).toThrow(/tn: packs must name/);
    expect(() => contentSetOf(manifest({ namespace: 'Has Space' }))).toThrow(/tn: namespace/);
    expect(() => contentSetOf(manifest({ schema: 'gen.game/1' }))).toThrow(/schema is "gen.game\/1"/);
    expect(() => contentSetOf(manifest({ ui: { kind: 'canvas' } }))).toThrow(/ui.kind/);
    expect(() => contentSetOf(manifest({ setup: { sides: [{ key: 'x' }] } }))).toThrow(/setup.sides/);
    expect(() => contentSetOf(null)).toThrow(/not an object/);
  });

  it('the active content set is one the page set, and asking before that is an error', () => {
    setActiveContentSet(null);
    expect(hasActiveContentSet()).toBe(false);
    expect(() => activeContentSet()).toThrow(/no content set is active/);
    setActiveContentSet(stockContent());
    expect(activeContentSet().id).toBe('zh');
    setActiveContentSet(null);
  });

  it('a bare map slug is a map of the game\'s namespace; an id is taken as it is', () => {
    const tn = contentSetOf(manifest());
    expect(mapIdOf(tn, 'dunes')).toBe('tn.dunes');
    expect(mapIdOf(tn, 'zh.alpine-assault')).toBe('zh.alpine-assault');
    expect(mapIdOf(stockContent(), 'tournament-desert')).toBe('zh.tournament-desert');
  });
});

describe('ids', () => {
  it('strips a namespace of any game, and only a namespace', () => {
    expect(localName('zh.AmericaTankCrusader')).toBe('AmericaTankCrusader');
    expect(localName('tn.Tank')).toBe('Tank');
    expect(localName('ZH.Tank')).toBe('Tank');
    expect(localName('AirF_Tank')).toBe('AirF_Tank');
    expect(localName('Tank.v2')).toBe('v2'); // the first dot is the namespace's
    expect(namespaceOf('tn.Tank')).toBe('tn');
    expect(namespaceOf('Tank')).toBeNull();
    expect(qualify('tn', 'Tank')).toBe('tn.Tank');
    expect(qualify('tn', 'zh.Tank')).toBe('zh.Tank');
  });
});

describe('the sides of a game', () => {
  /** The twelve sides the setup offered before they came from the ruleset (key, faction id, label, army), typed by hand. */
  const OLD_TABLE: readonly (readonly [string, string, string, string])[] = [
    ['usa', 'zh.FactionAmerica', 'USA', 'usa'], ['usaAirForce', 'zh.FactionAmericaAirForceGeneral', 'USA Air Force General', 'usa'],
    ['usaLaser', 'zh.FactionAmericaLaserGeneral', 'USA Laser General', 'usa'], ['usaSuperWeapon', 'zh.FactionAmericaSuperWeaponGeneral', 'USA Super Weapon General', 'usa'],
    ['china', 'zh.FactionChina', 'China', 'china'], ['chinaTank', 'zh.FactionChinaTankGeneral', 'China Tank General', 'china'],
    ['chinaInfantry', 'zh.FactionChinaInfantryGeneral', 'China Infantry General', 'china'], ['chinaNuke', 'zh.FactionChinaNukeGeneral', 'China Nuke General', 'china'],
    ['gla', 'zh.FactionGLA', 'GLA', 'gla'], ['glaDemolition', 'zh.FactionGLADemolitionGeneral', 'GLA Demolition General', 'gla'],
    ['glaStealth', 'zh.FactionGLAStealthGeneral', 'GLA Stealth General', 'gla'], ['glaToxin', 'zh.FactionGLAToxinGeneral', 'GLA Toxin General', 'gla'],
  ];

  it('the stock ruleset and zh.json give exactly the twelve sides the setup always offered, in the same order, with the Boss general left out', () => {
    const table = sideTable(stockContent().sides, STOCK_FACTIONS);
    expect(table.map(([key, s]) => [key, s.faction, s.label, s.family])).toEqual(OLD_TABLE);
  });

  it('"ruleset" offers every playable faction in the ruleset\'s order under its id, labelled from the ruleset', () => {
    const table = sideTable('ruleset', [
      { id: 'tn.FactionA', label: 'Alpha', baseSide: 'a', playable: true }, { id: 'tn.FactionB', label: null, baseSide: 'b', playable: true }, { id: 'tn.Neutral', label: 'Neutral', baseSide: 'n', playable: false },
    ]);
    expect(table.map(([key, s]) => [key, s.faction, s.label, s.family])).toEqual([['tn.FactionA', 'tn.FactionA', 'Alpha', 'a'], ['tn.FactionB', 'tn.FactionB', 'FactionB', 'b']]);
  });

  it('a listed faction the ruleset lacks is left out, not invented', () => {
    expect(sideTable([{ key: 'a', faction: 'tn.FactionA' }, { key: 'z', faction: 'tn.Missing' }], [{ id: 'tn.FactionA', label: 'A', baseSide: 'a', playable: true }]).map(([k]) => k)).toEqual(['a']);
  });

  it('reads faction rows out of a loaded factions file and skips entries that are not factions', () => {
    expect(factionRowsOf([{ id: 'tn.F', label: 'F', baseSide: 'f', playable: true }, { id: 3 }, { id: 'tn.G', baseSide: 'g', playable: false }]))
      .toEqual([{ id: 'tn.F', label: 'F', baseSide: 'f', playable: true }, { id: 'tn.G', label: null, baseSide: 'g', playable: false }]);
  });

  it('the manifest the tests read is the one in the repo', () => {
    expect((STOCK_MANIFEST as { id: string }).id).toBe('zh');
  });
});
