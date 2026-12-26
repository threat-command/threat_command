// WP-4F: the 2050 bar's art and words from the real content: every command of the u2050 ruleset gets a picture (its unit's render icon, else a theme glyph) and a label from
// ui/strings/en.json (else the theme's own words); the icon index matches the faction documents and every file it names is in the bundle.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import { garrisonPips } from '@threat-command/client/ui/garrisonModel';
import { fieldCommands } from '@threat-command/client/ui/fieldOrders';
import { buildGrid } from '@threat-command/client/ui/controlBarModel';
import type { ButtonInfo } from '@threat-command/client/ui/controlBarModel';
import type { UiStringsV0 } from '@threat-command/packs';
import { bookDocs, factsOf, nameOf } from '../../src/ui/theme2050/book';
import { ICONS, artCounts, artUrl } from '../../src/ui/theme2050/icons';
import { GLYPHS } from '../../src/ui/theme2050/glyphs';
import { PROP_ENTRIES, propModelOf } from '../../src/render/propStandIns';
import { ICON_INDEX_FILE, iconIndexText } from '../../../../scripts/make-2050-icon-index';

const repo = fileURLToPath(new URL('../../../..', import.meta.url));
const rules = (kind: string): { entries: Record<string, unknown>[] } => JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules', `${kind}.json`), 'utf8')) as { entries: Record<string, unknown>[] };
const strings = JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/ui/strings/en.json'), 'utf8')) as UiStringsV0;
const commands = rules('commands').entries as { id: string; action: string; object: string | null; upgrade: string | null; specialPower?: string | null; sciences?: string[] }[];
const objects = rules('objects').entries as { id: string; label?: string | null; buildable?: string; components?: { type: string; config?: { containMax?: number } }[] }[];
const upgrades = rules('upgrades').entries as { id: string; label?: string | null }[];
const book = new CameoBook(bookDocs({ commands, objects, upgrades }, strings, ICONS));
/** Every button a render serves (tools/skin-art/ability-renders.json): an entry, then each of its `also` (a promotion's levels, a firewall's II, Hammerfall's upgrade), with its icon key. */
const renderButtons = (): { art: string; ids: string[] }[] => {
  const spec = JSON.parse(readFileSync(join(repo, 'tools/skin-art/ability-renders.json'), 'utf8')) as { icons: Record<string, { ids: string[]; also?: { key: string; ids: string[] }[] }> };
  return Object.entries(spec.icons).flatMap(([art, e]) => [{ art, ids: e.ids }, ...(e.also ?? []).map((a) => ({ art: a.key, ids: a.ids }))]);
};
/** The FI-7 promotion cards (the science ids without `Science_`); since slice I each wears the render of the power it unlocks (docs/plans/2050-fi7-powers.md section 4, I). */
const CARD_BUTTONS = ['RelayDrop', 'Blind', 'Hardline', 'Recall', 'CoolantBurst', 'SmokeLine', 'Stoke', 'Conscription', 'ScrapRain', 'GhostArmy', 'BoltOn', 'LeanDraw', 'Overclock'];
/** The FI-7 superweapons (S1 to S3), each replacing its faction's old one (the power ids without `Power_`). */
const SUPERWEAPONS = ['DroneCloud', 'DeepBore', 'Contagion'];
/** Each new FI-7 power's own render (slice I): a card's power and the card itself share it, a superweapon's power has it. */
const FI7_POWER_ART: Record<string, string> = {
  RelayDrop: 'argent/power-relay-drop', Blind: 'argent/power-blind', Hardline: 'argent/power-hardline', Recall: 'argent/power-recall',
  CoolantBurst: 'kiln/power-coolant-burst', SmokeLine: 'kiln/power-smoke-line', Stoke: 'kiln/power-stoke', Conscription: 'kiln/power-conscription',
  ScrapRain: 'fray/power-scrap-rain', GhostArmy: 'fray/power-ghost-army', BoltOn: 'fray/power-bolt-on',
  LeanDraw: 'null-directive/power-lean-draw', Overclock: 'null-directive/power-overclock',
  DroneCloud: 'argent/power-drone-cloud', DeepBore: 'kiln/power-deep-bore', Contagion: 'fray/power-contagion',
};
const renderedIds = (): string[] => renderButtons().flatMap((b) => b.ids);
const CIVIC_GARRISONS = [
  'Barn', 'Church', 'CivBlock', 'CivCottage', 'CivHouse', 'CivShop', 'CivWarehouse', 'Farmhouse', 'FireStation', 'Hospital',
  'Motel', 'PoliceStation', 'RowShop', 'SkiLodge', 'Supermarket', 'TownHouse',
];

describe('the 2050 icon index', () => {
  it('is what the faction documents make today (scripts/make-2050-icon-index.ts), and covers every object except map props, civic garrisons, the neutral supply dock and helpers', () => {
    expect(readFileSync(join(repo, ICON_INDEX_FILE), 'utf8')).toBe(iconIndexText(repo));
    const missing = objects.map((o) => o.id).filter((id) => ICONS[id] === undefined);
    // Static props are drawn by the prop layer. Only the named civic garrisons below are exempt among selectable structures: they use that layer plus an occupied-building badge.
    expect(missing.filter((id) => !id.startsWith('u2050.prop.'))).toEqual([
      'u2050.BlindRange', 'u2050.BlindSight', 'u2050.BreakerCharge', 'u2050.ContagionSeed', 'u2050.DeepBoreTrail', 'u2050.DroneCloudSwarm', 'u2050.Field_KilnBurnField', 'u2050.Field_Slag', 'u2050.Field_TrojanPulseField', 'u2050.FirebreakSegment', 'u2050.HardlineWall', 'u2050.LocustGnat', 'u2050.RelayDropAnchor', 'u2050.ScrapRainPile', 'u2050.SensorStakeStake', 'u2050.ShadeMunition', 'u2050.Shot_ArtilleryShell', 'u2050.Shot_BallisticMissile', 'u2050.Shot_GuidedMissile', 'u2050.Shot_UnguidedRocket', 'u2050.SmokeLineSegment', 'u2050.SnarePostFree', 'u2050.StrikeCorridorStriker', 'u2050.SupplyDock', 'u2050.VigilWall', 'u2050.Wreck',
      ...CIVIC_GARRISONS.map((name) => `u2050.garrison.${name}`),
    ]);
  });

  it.each(CIVIC_GARRISONS)('draws the %s garrison through the civic prop and occupied badge paths', (name) => {
    const id = `u2050.garrison.${name}`;
    const prop = `u2050.prop.${name}`;
    expect(propModelOf(id)).toBe(prop);
    expect(PROP_ENTRIES[prop]).toBeDefined();
    expect(PROP_ENTRIES[id]).toBe(PROP_ENTRIES[prop]);
    const capacity = objects.find((o) => o.id === id)?.components?.find((c) => c.type === 'container.garrison')?.config?.containMax ?? 0;
    expect(garrisonPips(1, capacity, 2)).toMatchObject({ filled: 1, colorOf: 2 });
    expect(garrisonPips(0, capacity, 0)).toBeNull();
  });

  it.each([
    ['u2050.obj.DroneTower', 'neutral/drone-tower'],
    ['u2050.obj.MisfireCannon', 'neutral/misfire-cannon'],
    ['u2050.obj.SolarTower', 'neutral/solar-tower'],
    ['u2050.obj.WarFactory', 'neutral/war-factory'],
  ])('gives %s the existing neutral render as its icon and selection portrait', async (id, art) => {
    expect(ICONS[id]).toBe(art);
    const cameo = book.object(id);
    expect(cameo.button?.atlas).toBe(`icon:${id}`);
    expect(cameo.portrait?.atlas).toBe(`portrait:${id}`);
    const render = await artUrl('render', art);
    expect(render).toBeTruthy();
    expect(await artUrl('icon', art)).toBe(render);
    expect(await artUrl('portrait', art)).toBe(render);
  });

  it('names pictures the bundle carries: 122 icons, 122 portraits and the renders', () => {
    const c = artCounts();
    expect(c.icons).toBeGreaterThanOrEqual(122);
    expect(c.portraits).toBeGreaterThanOrEqual(122);
    expect(c.renders).toBeGreaterThanOrEqual(122);
  });
});

describe('the 2050 book', () => {
  it('gives every command of the ruleset a picture and a label', () => {
    expect(commands.length).toBeGreaterThan(100);
    for (const c of commands) {
      const art = book.command(c.id);
      expect(art.image, c.id).not.toBeNull();
      expect(art.label?.text, c.id).toBeTruthy();
    }
  });

  it('draws the Thermal Purge button with the existing Kiln heat-venting icon', async () => {
    const cmd = 'u2050.Cmd_BrandThermalPurge';
    expect(book.command(cmd)).toMatchObject({ image: { atlas: `icon:${cmd}` }, label: { text: 'Thermal Purge' } });
    expect(ICONS[cmd]).toBe('kiln/ability-purge-shells');
    expect(await artUrl('icon', ICONS[cmd]!)).toBeTruthy();
  });

  it('draws the Thermite Charge button with the existing Breaker render', async () => {
    const cmd = 'u2050.Cmd_BreakerThermite';
    expect(book.command(cmd)).toMatchObject({ image: { atlas: `icon:${cmd}` }, label: { text: 'Thermite Charge' } });
    expect(ICONS[cmd]).toBe('kiln/breaker');
    expect(await artUrl('icon', ICONS[cmd]!)).toBeTruthy();
  });

  it('draws High-Draw in Spindle’s control bar with its existing scoped-rifle render and tooltip', async () => {
    const cmd = 'u2050.Cmd_SpindleHighDraw';
    const sets = rules('commandSets').entries as { id: string; slots: { slot: number; command: string }[] }[];
    const slot = sets.find((s) => s.id === 'u2050.Set_Spindle')?.slots.find((s) => s.command === cmd)?.slot;
    expect(slot).toBe(1);
    const [cell] = buildGrid([{ slot: slot!, command: cmd, action: 'specialPower', object: null, upgrade: null, state: 'active', cost: 0, timeSec: 0 }], book);
    expect(cell).toMatchObject({ image: { atlas: `icon:${cmd}` }, label: { text: 'High-Draw' }, tooltip: expect.stringContaining('costs 2 extra power') });
    expect(ICONS[cmd]).toBe('null-directive/spindle');
    const url = await artUrl('icon', ICONS[cmd]!);
    expect(url).toBeTruthy();
    expect(url).toBe(await artUrl('icon', ICONS['u2050.Spindle']!));
  });

  it('draws a train or build button with its unit\'s render and names it from the strings', () => {
    const sabre = book.command('u2050.Cmd_TrainSabre');
    expect(sabre.image?.atlas).toBe('icon:u2050.Sabre');
    expect(sabre.label?.text).toBe('Sabre');
    expect(sabre.tooltip).toBe('Fast, well-armoured tank with a coilgun. The default answer to enemy armour.');
    expect(book.object('u2050.Sabre').portrait?.atlas).toBe('portrait:u2050.Sabre');
  });

  it('draws Rally point and Sell as their shared renders, with the theme\'s words where the strings have none', () => {
    const rally = book.command('u2050.Cmd_Rally');
    expect([rally.image?.atlas, ICONS['u2050.Cmd_Rally'], rally.label?.text]).toEqual(['icon:u2050.Cmd_Rally', 'shared/order-rally', 'Rally point']);
    const sell = book.command('u2050.Cmd_Sell');
    expect([sell.image?.atlas, ICONS['u2050.Cmd_Sell'], sell.label?.text]).toEqual(['icon:u2050.Cmd_Sell', 'shared/order-sell', 'Sell']);
  });

  it('names each object-upgrade button after its own upgrade, never after the ability line it sits under', () => {
    expect(book.command('u2050.Cmd_UpgradePlasmaInjectors').label?.text).toBe('Plasma Injectors');
    // every object-upgrade button of the ruleset has a label that is an upgrade's own name, and the labels of the buttons in one command set never repeat
    const upgradeNames = new Set(upgrades.map((u) => u.label));
    // (the Bison's Thermite Bomb reads "Fit Thermite Bomb", to tell it from the power that drops the bomb)
    const ownName = (t: string | undefined): boolean => upgradeNames.has(t ?? '') || (t?.startsWith('Fit ') === true && upgradeNames.has(t.slice(4)));
    for (const c of commands.filter((x) => x.action === 'objectUpgrade')) expect(ownName(book.command(c.id).label?.text), c.id).toBe(true);
    const sets = rules('commandSets').entries as { id: string; slots: { command: string }[] }[];
    for (const set of sets) {
      const ups = set.slots.map((b) => b.command).filter((id) => commands.find((c) => c.id === id)?.action === 'objectUpgrade').map((id) => book.command(id).label?.text);
      expect(new Set(ups).size, set.id).toBe(ups.length);
    }
  });

  it('draws every object upgrade with its icon rendered from our models (tools/skin-art/upgrade-icons.json), and an upgrade without one with its badge', () => {
    const objectUpgrades = commands.filter((c) => c.action === 'objectUpgrade');
    expect(objectUpgrades.length).toBe(3); // FI-6c-1: the HE and Blight Payloads went; Base Stealth (the open map) is the fifth; the object upgrades left after the Zero Hour strip (FI-1) and the mines of FI-6b-1
    for (const c of objectUpgrades) {
      const id = c.upgrade as string;
      expect(ICONS[id], id).toMatch(/^(argent|kiln|fray)\/upgrade-[a-z-]+$/);
      expect(book.command(c.id).image?.atlas, c.id).toBe(`icon:${id}`);
      expect(book.upgrade(id)?.atlas, id).toBe(`icon:${id}`);
    }
    expect(ICONS['u2050.Upgrade_RailRotors']).toBe('kiln/upgrade-rail-rotors');
    expect(ICONS['u2050.Upgrade_EMPMines']).toBeUndefined();
    // the badge stays the fallback: the same rules with one icon missing draw that upgrade's letters
    const lacking = Object.fromEntries(Object.entries(ICONS).filter(([k]) => k !== 'u2050.Upgrade_RailRotors'));
    const without = new CameoBook(bookDocs({ commands, objects, upgrades }, strings, lacking));
    expect(without.command('u2050.Cmd_UpgradeRailRotors').image?.atlas).toBe('badge:RAI');
    expect(without.command('u2050.Cmd_UpgradePlasmaInjectors').image?.atlas).toBe('icon:u2050.Upgrade_PlasmaInjectors');
  });

  it('draws each faction\'s hack power, the uplink upgrade that unlocks it and its two firewalls with their renders (tools/skin-art/ability-renders.json), I and II apart', () => {
    const UPLINK_ART: Record<string, string> = { argent: 'argent/upgrade-mesh-uplink', kiln: 'kiln/upgrade-wire-uplink', fray: 'fray/upgrade-street-uplink', 'null-directive': 'null-directive/upgrade-hack-uplink' };
    const hacks: [string, string, string, string][] = [
      // faction, power, the upgrade bought at the headquarters that unlocks it (no promotion any more), the power's art (the uplink has its own: <faction>/upgrade-<name>-uplink)
      ['argent', 'MeshHack', 'MeshUplink', 'argent/power-mesh-hack'],
      ['kiln', 'WireHack', 'WireUplink', 'kiln/power-wire-hack'],
      ['fray', 'StreetHack', 'StreetUplink', 'fray/power-street-hack'],
      ['null-directive', 'Hack', 'HackUplink', 'null-directive/power-hack'],
    ];
    for (const [faction, power, uplink, art] of hacks) {
      expect(ICONS[`u2050.Power_${power}`], faction).toBe(art);
      expect(book.command(`u2050.Cmd_Power${power}`).image?.atlas, faction).toBe(`icon:u2050.Power_${power}`);
      expect(ICONS[`u2050.Upgrade_${uplink}`], `${faction}: the uplink has a cameo of its own, not its power's`).toBe(UPLINK_ART[faction] as string);
      expect(book.command(`u2050.Cmd_Upgrade${uplink}`).image?.atlas, faction).toBe(`icon:u2050.Upgrade_${uplink}`);
      expect(ICONS[`u2050.Science_${power}`], `${faction}: no promotion is left to draw`).toBeUndefined();
    }
    const firewalls = ['MeshFirewall', 'AirGap', 'Scrambler', 'Firewall'];
    const arts = new Set<string>();
    for (const name of firewalls) {
      for (const level of ['I', 'II']) {
        const id = `u2050.Upgrade_${name}${level}`;
        const art = ICONS[id];
        expect(art, id).toMatch(new RegExp(`^(argent|kiln|fray|null-directive)/upgrade-[a-z-]+-${level.length}$`));
        expect(book.command(`u2050.Cmd_Upgrade${name}${level}`).image?.atlas, id).toBe(`icon:${id}`);
        arts.add(art as string);
      }
    }
    expect(arts.size).toBe(8); // eight files: no two firewalls, and never a level I and its II, share a picture
    // every id the pictures name (the renders and the two drawn stand-ins) is a power, a science, an upgrade, a command or an object of the rules, and no id is drawn twice
    // ... or one of Fray's field orders, which are in no command set and get their buttons from the units that carry them (fieldOrders.ts `fieldCommands`: Tow and Set down)
    const known = new Set([...[...rules('specialPowers').entries, ...rules('sciences').entries, ...upgrades, ...commands, ...objects, ...fieldCommands(objects as { id: string; components?: { type: string; config?: unknown }[] }[])].map((e) => e['id'] as string)]);
    const drawn = JSON.parse(readFileSync(join(repo, 'tools/skin-art/glyph-icons.json'), 'utf8')) as { icons: Record<string, { ids: string[] }> };
    const drawnIds = Object.values(drawn.icons).flatMap((e) => e.ids);
    expect(drawnIds).toEqual(['u2050.Audit', 'u2050.Veto']); // the stand-ins, until their model renders are picked; every other drawn picture became a render (2026-11-15)
    const ids = [...renderedIds(), ...drawnIds];
    expect(renderedIds().length).toBe(109); // N9: Stalker Firmware's science is gone (the four Stalker Firmware cards declare its picture, generals.json `art`): 114 before; // The Hush Pulse reuses the projector render; the Fray refits replace the old kit bindings.
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(known.has(id), id).toBe(true);
  });

  it('draws every command with no model of its own but the two stand-ins with a render of a unit doing the action (tools/skin-art/ability-renders.json; solar.io, 2026-11-15)', () => {
    const rendered = renderButtons();
    expect(rendered.length).toBe(96); // B8: the four flush-upgrade renders went (-4). Earlier: 2026-12-14: the Plow wears the Plating Kit render (+1 entry); the three kit renders went (-3); 2026-12-12: the two Mine Sweep renders went (-2); 2026-11-25: Pack Up and Reroute renders went (-2 entries); the five commands (Guard, Guard area, Evacuate, Rally point, Sell), 2026-11-23; Tungsten Rounds; // FI-6: the five Argent upgrade renders went;  FI-7 G: the three old superweapon renders went; FI-7 slice I: one render per new power, 18; // FI-7 F0 removed the old powers' and sciences' renders; // the FI-6c Fray renders (2026-11-17): Override, Launch, Latch, the Tick's Detonate, Resurrect, three Pack up, two Unpack, Hard Cover, Tow Winch and Quick Hitch; FI-6c-12: the Sell Scrap render; FI-6c-6: the Skitter Hop render; FI-6c-1: the Disguise render went; // one icon file per button: 94 renders, plus the 27 levels of nine promotions, the four firewalls' II and Hammerfall's upgrade, each a render with its tag
    for (const { art, ids } of rendered) {
      const [faction, slug] = art.split('/') as [string, string];
      for (const id of ids) {
        expect(ICONS[id], id).toBe(art);
        if (commands.some((c) => c.id === id)) expect(book.command(id).image?.atlas, id).toBe(`icon:${id}`);
      }
      for (const folder of ['icon', 'icon512']) expect(existsSync(join(repo, 'docs/skins/2050', faction, folder, `${slug}.webp`)), `${folder}/${slug}`).toBe(true);
    }
    // each render's master (1024 px, outside the bundle) is kept beside the icons, and the hand-drawn SVG pictures are gone
    const spec = JSON.parse(readFileSync(join(repo, 'tools/skin-art/ability-renders.json'), 'utf8')) as { icons: Record<string, unknown> };
    for (const art of Object.keys(spec.icons)) {
      const [faction, slug] = art.split('/') as [string, string];
      expect(existsSync(join(repo, 'docs/skins/2050', faction, 'ability-art', `${slug}.webp`)), art).toBe(true);
    }
    expect(existsSync(join(repo, 'tools/skin-art/svg-icons'))).toBe(false);
    // the pilot's five Kiln abilities, as solar.io judged them
    const want: Record<string, string> = {
      'u2050.Cmd_VesperGrapple': 'kiln/ability-grapple', 'u2050.Cmd_VesperYank': 'kiln/ability-yank', 'u2050.Cmd_VesperFlashover': 'kiln/ability-flashover',
      'u2050.Cmd_BreakerHarpoon': 'kiln/ability-harpoon', 'u2050.Cmd_RamCharge': 'kiln/ability-charge',
    };
    for (const [cmd, art] of Object.entries(want)) expect(ICONS[cmd], cmd).toBe(art);
    // a firewall's two levels are one render each, every level its own file (its tag), so I, II and III never share a picture
    expect(ICONS['u2050.Upgrade_AirGapII']).toBe('kiln/upgrade-air-gap-2');
  });

  it('draws each FI-6c Fray button with a render of its own Fray unit doing it, not the Kiln, Argent or other Fray picture it wore as a placeholder (2026-11-17)', () => {
    const want: Record<string, string> = {
      'u2050.Cmd_JackJackOverride': 'fray/ability-override', 'u2050.Cmd_RazorLaunch': 'fray/ability-launch', 'u2050.Cmd_TickLatch': 'fray/ability-latch',
      'u2050.Cmd_TickDetonate': 'fray/ability-tick-detonate', 'u2050.Cmd_NomadResurrect': 'fray/ability-resurrect', 'u2050.Cmd_HideoutPack': 'fray/ability-hideout-pack',
      'u2050.Cmd_CachePack': 'fray/ability-cache-pack', 'u2050.Cmd_CampPack': 'fray/ability-camp-pack', 'u2050.Cmd_ArkUnpack': 'fray/ability-ark-unpack',
      'u2050.Cmd_CaravanUnpack': 'fray/ability-caravan-unpack',
    };
    for (const [cmd, art] of Object.entries(want)) {
      expect(ICONS[cmd], cmd).toBe(art);
      expect(book.command(cmd).image?.atlas, cmd).toBe(`icon:${cmd}`);
    }
    const upgradeArt: Record<string, string> = { HardCover: 'fray/upgrade-hard-cover', TowWinch: 'fray/upgrade-tow-winch', QuickHitch: 'fray/upgrade-quick-hitch' };
    for (const [name, art] of Object.entries(upgradeArt)) {
      expect(ICONS[`u2050.Upgrade_${name}`], name).toBe(art);
      expect(book.command(`u2050.Cmd_Upgrade${name}`).image?.atlas, name).toBe(`icon:u2050.Upgrade_${name}`);
    }
    // the renders they borrowed serve only their own buttons again
    expect(ICONS['u2050.Cmd_WireTap']).toBe('fray/ability-tap');
    expect(ICONS['u2050.Cmd_TrojanDetonate']).toBe('fray/ability-detonate');
    expect(ICONS['u2050.Cmd_TowWreck']).toBe('fray/ability-tow-wreck');
    expect(ICONS['u2050.Upgrade_FortifiedStructures']).toBe('fray/upgrade-fortified-structures');
  });

  it('draws each new FI-7 power with a render of its own, and each promotion card with the render of the power it unlocks (docs/plans/2050-fi7-powers.md section 4, I)', () => {
    expect(Object.keys(FI7_POWER_ART).sort()).toEqual([...CARD_BUTTONS, ...SUPERWEAPONS].sort());
    expect(new Set(Object.values(FI7_POWER_ART)).size).toBe(16); // one render per power, none shared (2026-11-25: Pack Up and Reroute went)
    for (const [power, art] of Object.entries(FI7_POWER_ART)) {
      const [faction, slug] = art.split('/') as [string, string];
      expect(ICONS[`u2050.Power_${power}`], power).toBe(art);
      // the shortcut column (left of the bar) draws it too
      expect(book.command(`u2050.Cmd_Shortcut${power}`).image?.atlas, power).toBe(`icon:u2050.Power_${power}`);
      for (const folder of ['icon', 'icon512', 'ability-art']) expect(existsSync(join(repo, 'docs/skins/2050', faction, folder, `${slug}.webp`)), `${folder}/${slug}`).toBe(true);
    }
    // the card is bought on the promotion panel: its science and its button wear its power's render
    const standard: Record<string, string> = { RelayDrop: 'u2050.Cmd_PromoteCard_Standard_R2_RelayDrop', Blind: 'u2050.Cmd_PromoteCard_Standard_R2_Blind', Hardline: 'u2050.Cmd_PromoteCard_Standard_R3_Hardline', Recall: 'u2050.Cmd_PromoteCard_Standard_R3_Recall', CoolantBurst: 'u2050.Cmd_PromoteCard_Standard_R2_CoolantBurst', SmokeLine: 'u2050.Cmd_PromoteCard_Standard_R2_SmokeLine', Stoke: 'u2050.Cmd_PromoteCard_Standard_R3_Stoke', Conscription: 'u2050.Cmd_PromoteCard_Standard_R3_Conscription', ScrapRain: 'u2050.Cmd_PromoteCard_Standard_R2_ScrapRain', GhostArmy: 'u2050.Cmd_PromoteCard_Standard_R2_GhostArmy', BoltOn: 'u2050.Cmd_PromoteCard_Standard_R3_BoltOn' }; // Argent buys them as cards (generals L3b), Kiln since K13 and Fray since F12
    // the Null Directive buys them as cards too (N9): Lean Draw wears its science's render, Reactor Overclock the picture its card declares (generals.json `art`; the card's name is not the power's)
    standard['LeanDraw'] = 'u2050.Cmd_PromoteCard_Standard_R2_LeanDraw';
    standard['Overclock'] = 'u2050.Cmd_PromoteCard_Standard_R3_ReactorOverclock';
    const cardAtlas: Record<string, string> = { Overclock: 'icon:u2050.Card_ReactorOverclock' };
    expect(ICONS['u2050.Card_ReactorOverclock']).toBe(FI7_POWER_ART['Overclock']);
    for (const card of CARD_BUTTONS) {
      expect(ICONS[`u2050.Science_${card}`], card).toBe(FI7_POWER_ART[card]);
      expect(book.command(standard[card] ?? `u2050.Cmd_Promote${card}`).image?.atlas, card).toBe(cardAtlas[card] ?? `icon:u2050.Science_${card}`);
    }
    // no new power wears an old power's picture: the three superweapons' renders are their own, not the beam's, the missile's or the missile storm's
    for (const old of ['argent/power-orbital-lance', 'kiln/power-sunfall', 'fray/power-hailstorm']) expect(Object.values(FI7_POWER_ART)).not.toContain(old);
  });

  it('gives every button of the ruleset a picture: a render or a drawn stand-in (the five commands, rally, sell, guard, guard area and evacuate, are renders since 2026-11-23, no longer designed glyphs)', () => {
    const designed = new Set<string>();
    const placeholders = commands.map((c) => [c.id, book.command(c.id).image?.atlas ?? null] as const).filter(([, a]) => a === null || !(a.startsWith('icon:') || designed.has(a)));
    // nothing is without a picture: the 15 promotion cards that wore the drawn science badge since FI-7 F0 wear their powers' renders since slice I
    expect(placeholders.map(([id]) => id)).toEqual([]);
    expect(commands.length).toBe(470); // merge of the Kiln and Fray tracks (420: see below) and the Null Directive track (+54 over the shared base 309); the count is the sum, re-pinned from the regenerated rules
  });

  it('gives every promotion card of generals.json a picture in the deck and the Rank panel, and no two cards of one ladder rank the same picture (I1: the 27 trait cards wore one stand-in)', () => {
    const file = JSON.parse(readFileSync(join(repo, 'tools/content/generals.json'), 'utf8')) as { cards: Record<string, { kind: string; art?: string }>; ladders: { faction: string; general: string | null; ranks: Record<string, string[]> }[] };
    const pascal = (s: string): string => s.split(/[^A-Za-z0-9]+/).filter((w) => w !== '').map((w) => w[0]!.toUpperCase() + w.slice(1)).join('');
    // the deck and the Rank panel both draw `book.command(<the card's button>).image` (promotionModel.ts buildPromotion); the picture is the file its icon id names
    const picture = (ladder: string, rank: string, card: string): string | undefined => {
      const atlas = book.command(`u2050.Cmd_PromoteCard_${ladder}_R${rank}_${pascal(card)}`).image?.atlas;
      return atlas?.startsWith('icon:') === true ? ICONS[atlas.slice('icon:'.length)] : undefined;
    };
    let seen = 0;
    for (const l of file.ladders) {
      const ladder = l.general === null ? 'Standard' : pascal(l.general);
      for (const [rank, names] of Object.entries(l.ranks)) {
        const pics = names.map((n) => picture(ladder, rank, n));
        names.forEach((n, i) => {
          const pic = pics[i];
          expect(pic, `${ladder} rank ${rank} ${n}`).toMatch(/^[a-z-]+\/[a-z0-9-]+$/);
          expect(existsSync(join(repo, 'docs/skins/2050', `${pic ?? ''}`.split('/')[0] ?? '', 'icon', `${`${pic ?? ''}`.split('/')[1] ?? ''}.webp`)), `${n}: ${pic}`).toBe(true);
          // a card that names its picture in the content wears that one
          const declared = file.cards[n]?.art;
          if (declared !== undefined) expect(pic, n).toBe(declared);
          seen++;
        });
        expect(new Set(pics).size, `${ladder} rank ${rank}: ${names.join(', ')} -> ${pics.join(', ')}`).toBe(names.length);
      }
    }
    expect(seen).toBe(192); // 48 Argent, 48 Kiln (K13), 48 Fray (F12) and the Null Directive's four ladders (N9)
    // each trait card has a picture of its own, declared in generals.json, and the trait's upgrade wears it too
    const traits = Object.entries(file.cards).filter(([, c]) => c.kind === 'trait');
    // Argent's 28 each have one of their own, and so do Kiln's 25 (K13) and Fray's 28; the Null Directive's traits (N9) wear a picture the art track will replace, so they share (the four Stalker Firmware cards, the three Field Command cards) and borrow Argent's
    const nullOnly = new Set(file.ladders.filter((l) => l.faction === 'null-directive').flatMap((l) => Object.values(l.ranks).flat()));
    for (const l of file.ladders.filter((x) => x.faction !== 'null-directive')) for (const names of Object.values(l.ranks)) for (const nm of names) nullOnly.delete(nm);
    const ownTraits = traits.filter(([nm]) => !nullOnly.has(nm));
    expect(ownTraits.length).toBe(81); // 28 Argent, K13: 25 Kiln traits on stand-in renders and 28 Fray
    expect(new Set(ownTraits.map(([, c]) => c.art)).size).toBe(81);
    for (const [nm, c] of traits) {
      expect(c.art, nm).toBeDefined();
      expect(ICONS[`u2050.Upgrade_Trait${pascal(nm)}`], nm).toBe(c.art);
    }
    // a card with no picture of its own still has one: a trait falls back to the shared stand-in
    const bare = Object.fromEntries(Object.entries(ICONS).filter(([k]) => !k.startsWith('u2050.Card_') || k === 'u2050.Card_Trait'));
    const old = new CameoBook(bookDocs({ commands, objects, upgrades }, strings, bare));
    expect(old.command('u2050.Cmd_PromoteCard_Hardlight_R2_OverchargedPylons').image?.atlas).toBe('icon:u2050.Card_Trait');
  });

  it('draws every promotion card button of the twelve ladders (four each of Argent, Kiln and Fray): a trait card its own picture, a power card its power\'s render, a unit card its unit\'s (generals L3b, I1)', () => {
    const cards = commands.filter((c) => c.id.startsWith('u2050.Cmd_PromoteCard_'));
    expect(cards.length).toBe(192); // 48 each for Argent, Kiln, Fray and the Null Directive's four ladders (N9)
    const art = (id: string): string | null | undefined => book.command(id).image?.atlas;
    expect(art('u2050.Cmd_PromoteCard_Standard_R2_WideMesh')).toBe('icon:u2050.Card_WideMesh');
    expect(art('u2050.Cmd_PromoteCard_Hardlight_R3_WideMesh')).toBe('icon:u2050.Card_WideMesh'); // one card, one picture, on every ladder it sits on
    expect(art('u2050.Cmd_PromoteCard_Standard_R5_Overclock')).toBe('icon:u2050.Card_Overclock'); // not the Null Directive's Overclock power, which shares the name
    expect(art('u2050.Cmd_PromoteCard_Skyward_R2_Overwatch')).toBe('icon:u2050.Card_Overwatch');
    expect(art('u2050.Cmd_PromoteCard_Hardlight_R2_Canopy')).toBe('icon:u2050.Canopy');
    expect(art('u2050.Cmd_PromoteCard_Netrunner_R2_Rookery')).toBe('icon:u2050.Rookery');
    expect(art('u2050.Cmd_PromoteCard_Netrunner_R2_RelayDrop')).toBe('icon:u2050.Science_RelayDrop');
    expect(art('u2050.Cmd_PromoteCard_Skyward_R5_StrikeCorridor')).toBe('icon:u2050.Power_StrikeCorridor');
    expect(art('u2050.Cmd_PromoteCard_Hardlight_R5_StandFast')).toBe('icon:u2050.Power_StandFast');
    expect(art('u2050.Cmd_PromoteCard_Netrunner_R5_TotalNetwork')).toBe('icon:u2050.Power_TotalNetwork');
    for (const c of cards) expect(art(c.id), c.id).toMatch(/^icon:/);
    expect(cards.filter((c) => art(c.id) === 'icon:u2050.Card_Trait').length).toBe(0); // the stand-in is only the fallback now
    expect(cards.filter((c) => art(c.id)?.startsWith('icon:u2050.Card_') === true).length).toBe(126); // 30 Argent trait card buttons (28 cards; Wide Mesh sits on three ladders), 28 Kiln ones (K13), Fray's 30 and the Null Directive's 38 (N9: 34 trait buttons and the four Reactor Overclock buttons)
    expect(art('u2050.Cmd_PromoteCard_Standard_R2_ScrapRain')).toBe('icon:u2050.Science_ScrapRain'); // F12: a Fray power card wears its power's render
    expect(art('u2050.Cmd_PromoteCard_Wreckers_R5_ScrapDetonation')).toBe('icon:u2050.Power_ScrapDetonation'); // a capstone wears its stand-in until it has its own
    expect(art('u2050.Cmd_PromoteCard_GhostCell_R5_Turncoat')).toBe('icon:u2050.Power_Turncoat');
    expect(art('u2050.Cmd_PromoteCard_SkyRats_R5_LocustRun')).toBe('icon:u2050.Power_LocustRun');
    expect(art('u2050.Cmd_PromoteCard_Wreckers_R2_Heap')).toBe('icon:u2050.Heap'); // unit cards wear their units' icons
    expect(cards.filter((c) => ['Canopy', 'Rookery'].some((u) => art(c.id) === `icon:u2050.${u}`)).length).toBe(2);
  });

  it('tells the bar\'s power buttons apart: each general power, its shortcut and its promotion share a picture, and each level of a promotion has its own', () => {
    // the shortcut column (left of the bar) and the headquarters grid show the same picture for a power
    for (const p of ['Blackout']) {
      expect(book.command(`u2050.Cmd_Shortcut${p}`).image?.atlas, p).toBe(`icon:u2050.Power_${p}`);
      expect(book.command(`u2050.Cmd_Power${p}`).image?.atlas, p).toBe(`icon:u2050.Power_${p}`);
    }
    // a player upgrade draws its own picture, not the badge's letters
    expect(book.command('u2050.Cmd_UpgradePlasmaInjectors').image?.atlas).toBe('icon:u2050.Upgrade_PlasmaInjectors');
  });

  it('draws Guard and Guard Area (slots 13 and 14 of every armed mobile unit) with their own renders, and keeps their two line glyphs apart for any other guard button', () => {
    const sets = rules('commandSets').entries as { id: string; slots: { slot: number; command: string }[] }[];
    const sabre = sets.find((s) => s.id === 'u2050.Set_Military')?.slots ?? []; // the Sabre's set is the shared military set once its escort drones are cut (FI-1)
    expect([sabre.find((s) => s.slot === 13)?.command, sabre.find((s) => s.slot === 14)?.command]).toEqual(['u2050.Cmd_Guard', 'u2050.Cmd_GuardArea']);
    const guard = book.command('u2050.Cmd_Guard');
    const area = book.command('u2050.Cmd_GuardArea');
    expect([guard.image?.atlas, ICONS['u2050.Cmd_Guard'], guard.label?.text]).toEqual(['icon:u2050.Cmd_Guard', 'shared/order-guard', 'Guard']);
    expect([area.image?.atlas, ICONS['u2050.Cmd_GuardArea'], area.label?.text]).toEqual(['icon:u2050.Cmd_GuardArea', 'shared/order-guard-area', 'Guard area']);
    expect(guard.image?.atlas).not.toBe(area.image?.atlas);
    expect(GLYPHS.guardArea.d).not.toBe(GLYPHS.guard.d);
    // the area glyph is the ring (four arcs) plus a shield: five subpaths, the guard glyph a shield with its inner rim: two
    expect([GLYPHS.guard.d.split('M').length - 1, GLYPHS.guardArea.d.split('M').length - 1]).toEqual([2, 5]);
  });

  it('fills the bar\'s grid through the shared model (buildGrid) with those pictures and names', () => {
    const b = (slot: number, command: string, action: string, object: string | null): ButtonInfo => ({ slot, command, action, object, upgrade: null, state: 'active', cost: 100, timeSec: 5 } as unknown as ButtonInfo);
    const cells = buildGrid([b(1, 'u2050.Cmd_BuildFusionPlant', 'dozerConstruct', 'u2050.FusionPlant'), b(13, 'u2050.Cmd_Rally', 'setRallyPoint', null)], book);
    expect(cells[0]).toMatchObject({ label: { text: 'Fusion Plant' }, image: { atlas: 'icon:u2050.FusionPlant' } });
    expect(cells[12]).toMatchObject({ label: { text: 'Rally point' }, image: { atlas: 'icon:u2050.Cmd_Rally' } });
  });

  it('names an id from the strings, then the ruleset, then the id itself; the role line is the strings\'', () => {
    const s = new Map(strings.strings.map((x) => [x.key.toLowerCase(), x.value]));
    expect(nameOf(s, new Map(), 'u2050.AdvancedFusionFurnace')).toBe('Advanced Fusion Furnace');
    expect(nameOf(new Map(), new Map([['u2050.Foo', 'Foo Label']]), 'u2050.Foo')).toBe('Foo Label');
    expect(nameOf(new Map(), new Map(), 'u2050.SupplyDock')).toBe('Supply Dock');
    expect(factsOf(s, 'u2050.Sabre').role).toBe('Main battle tank');
  });
});
