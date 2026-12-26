// WP-4F: writes the 2050 theme's icon index, `apps/game/src/ui/theme2050/iconIndex.json`: each ruleset id of the faction documents (units, structures, support objects and the generals'
// additions) to the `<faction>/<slug>` of its art in docs/skins/2050/<faction>/{icon,icon512,art}/<slug>.webp, and each object upgrade whose icon has been rendered
// (tools/skin-art/upgrade-icons.json) to its `<faction>/upgrade-<name>`, and the ids served by a render of a unit doing the action (tools/skin-art/ability-renders.json:
// every power, promotion, hack, uplink, firewall, player upgrade and unit ability with no model of its own) and by a drawn stand-in (tools/skin-art/glyph-icons.json) to theirs. Ids are made the way the content toolchain makes them (`u2050.` + the
// name in PascalCase, tools/content/lib/model.ts `idOf`), so the index follows the ruleset. `apps/game/tests/theme2050/icons.test.ts` rebuilds it and fails when the file is stale.
//   npx tsx scripts/make-2050-icon-index.ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pascal } from '../tools/content/lib/factionDocs';

const REPO = fileURLToPath(new URL('..', import.meta.url));
export const FACTION_SLUGS = ['argent', 'kiln', 'fray', 'null-directive'] as const;
export const ICON_INDEX_FILE = 'apps/game/src/ui/theme2050/iconIndex.json';
export const UPGRADE_ICONS_FILE = 'tools/skin-art/upgrade-icons.json';
export const GLYPH_ICONS_FILE = 'tools/skin-art/glyph-icons.json';
export const ABILITY_RENDERS_FILE = 'tools/skin-art/ability-renders.json';

/** Upgrades that have no picture of their own and wear an existing Kiln render: Coolant the venting purge-shells ability's, Heat Sinks the advanced furnace's. (The FI-6c Fray upgrades, Hard Cover, Tow Winch and Quick Hitch, have their own renders in ability-renders.json since 2026-11-17.) */
const REUSED_UPGRADE_ART: Record<string, string> = {
  'u2050.Upgrade_Coolant': 'kiln/ability-purge-shells',
  'u2050.Upgrade_HeatSinks': 'kiln/advanced-furnace',
  'u2050.Upgrade_AblativeAirframes': 'argent/upgrade-graphene-plating', // C1: the Argent aircraft armour upgrade wears the Graphene Plating render (an armour render nothing uses any more) until it has its own
};

/** Buttons that have no render of their own yet and wear an existing one. */
const REUSED_COMMAND_ART: Record<string, string> = {
  'u2050.Cmd_BreakerThermite': 'kiln/breaker', // Thermite Charge wears the Breaker's own render (the thermite charges on its belt) until it has its own
  'u2050.Cmd_BrandThermalPurge': 'kiln/ability-purge-shells', // Thermal Purge wears the Kiln's existing heat-venting icon until it has its own render
  'u2050.Cmd_SpindleHighDraw': 'null-directive/spindle', // High-Draw wears Spindle's existing scoped-rifle render
  'u2050.Cmd_MandateOverdraw': 'null-directive/mandate', // Overdraw wears the Mandate's own render
  'u2050.Cmd_RipperPounce': 'null-directive/ripper', // Pounce wears the Ripper's own render
  'u2050.Cmd_ThresherFlakMode': 'kiln/thresher', // the flak-mode toggle wears the Thresher's existing render, as High-Draw wears Spindle's
  'u2050.Cmd_FusionFurnaceOverdrive': 'kiln/power-stoke', // Track C (docs/plans/2050-long-term-income.md): the Overdrive toggle wears Stoke's heat glyph until it has its own render
  'u2050.Cmd_UpgradeOverdrive': 'kiln/fusion-furnace', // the Overdrive upgrade wears its Fusion Furnace until it has its own render
  'u2050.Cmd_PowerProject': 'fray/power-ghost-army', // F8: the Mirage's Project wears the Ghost Army render (the same decoys) until it has its own
  'u2050.Cmd_BuzzardLaunch': 'fray/ability-launch', // F9: the Buzzard's Launch wears the Razor's Launch render (the same throw)
  'u2050.Power_LocustRun': 'argent/ability-line-run', // F9: the Sky Rats capstone wears the Comet's line-run render until it has its own
  'u2050.Power_ScrapDetonation': 'fray/ability-detonate', // F12: the Wreckers capstone wears the Tick's detonate render until it has its own
  'u2050.Power_Turncoat': 'fray/ability-hijack', // F12: the Ghost Cell capstone wears the hijack render until it has its own
  'u2050.Cmd_MagpieEatWreck': 'fray/ability-tow-wreck', // Fray pass item 2: Eat Wreck wears the Tow wreck render until it has its own
  'u2050.Cmd_ReactorGridLease': 'null-directive/reactor', // Track E: the Lease Power toggle wears its Reactor until it has its own render
  'u2050.Cmd_UpgradeGridLease': 'null-directive/upgrade-hack-uplink', // the Grid Lease upgrade wears the Core's other uplink until it has its own render
  'u2050.Cmd_UpgradeSwarmExpansion': 'argent/upgrade-drone-hardening', // C2: Swarm Expansion wears the retired drone-upgrade render until it has its own
  'u2050.Power_StrikeCorridor': 'argent/ability-line-run', // L4: the Skyward capstone wears the Comet's line-run render until it has its own
  'u2050.Power_TotalNetwork': 'argent/power-mesh-hack', // L5: the Netrunner capstone wears the Mesh Hack render until it has its own
  'u2050.Power_StandFast': 'argent/power-hardline', // L5: the Hardlight capstone wears the Hardline render until it has its own
  'u2050.Power_FinalNotice': 'null-directive/writ', // N9: the Colossus capstone wears the Writ's render (the Decree's own stand-in) until it has its own
  'u2050.Power_Foreclosure': 'null-directive/power-blackout', // N9: the Grid capstone wears the Blackout render (enemy buildings going dark) until it has its own
  'u2050.Power_RapidPrintSurge': 'null-directive/fabricator', // N9: the Swarm capstone wears the Fabricator's render until it has its own
  'u2050.Cmd_CinderLineRun': 'kiln/power-smoke-line', // K10: the Cinder's line run wears the Smoke Line render (both draw a line) until it has its own
  'u2050.Power_Firebreak': 'kiln/power-smoke-line', // K11: the Firestorm capstone wears the Smoke Line render (both draw a line) until it has its own
  'u2050.Power_Unbroken': 'kiln/power-field-repair', // K13: the Ironclad capstone wears the Field Repair render until it has its own
  'u2050.Power_TotalMobilisation': 'kiln/power-overdrive', // K13: the Host capstone wears the Overdrive render until it has its own
  'u2050.Cmd_AuditMark': 'null-directive/stand-in-audit', // the Audit's Mark button wears the Audit's stand-in glyph (no render of its own yet)
  'u2050.Card_Trait': 'argent/power-fortify', // generals L3b: a trait promotion card that names no picture of its own (generals.json `art`) wears this one stand-in; book.ts `cardArt`
};

/** Objects whose icon is not found by their own name. A new unit drawn on another unit's model (`artOf` in tools/content/art-scale.json) names that unit's icon here until its own model is in; no unit is now. */
const REUSED_OBJECT_ART: Record<string, string> = {
  'u2050.Talon': 'argent/talon', // the four general units show their own redone pictures
  'u2050.Stratos': 'argent/stratos',
  'u2050.Rookery': 'argent/rookery',
  'u2050.Canopy': 'argent/canopy',
};

/** The capturable structures use their existing neutral renders in place of separately rendered icon and portrait sizes. */
const NEUTRAL_OBJECT_ART: Record<string, string> = {
  'u2050.obj.DroneTower': 'drone-tower',
  'u2050.obj.MisfireCannon': 'misfire-cannon',
  'u2050.obj.SolarTower': 'solar-tower',
  'u2050.obj.WarFactory': 'war-factory',
};

export const GENERALS_FILE = 'tools/content/generals.json';
/** The icon index id of a promotion card's own picture: `u2050.Card_HotPads` (book.ts `cardArt` reads it by the card's name). */
export const cardArtIdOf = (card: string): string => `u2050.Card_${pascal(card)}`;
/** The promotion cards of tools/content/generals.json: their kind and the picture they name. */
export const generalsCards = (repo: string = REPO): Record<string, { kind: string; art?: string }> =>
  (JSON.parse(readFileSync(join(repo, GENERALS_FILE), 'utf8')) as { cards?: Record<string, { kind: string; art?: string }> }).cards ?? {};

interface DocEntry { slug: string; name: string }
interface FactionDocLike { faction: { name: string }; units: DocEntry[]; structures: DocEntry[]; support: DocEntry[]; generals: { adds: DocEntry[] }[] }

/** The index from the faction documents: only entries whose 256 px icon exists are listed (a support object without art keeps the theme's own glyph). */
export function iconIndexOf(repo: string = REPO): { schema: 'gen.2050-icon-index/0'; icons: Record<string, string> } {
  const icons: Record<string, string> = {};
  for (const f of FACTION_SLUGS) {
    const doc = JSON.parse(readFileSync(join(repo, 'docs/skins/2050', `${f}.json`), 'utf8')) as FactionDocLike;
    const entries = [...doc.units, ...doc.structures, ...doc.support];
    for (const e of entries) {
      if (!existsSync(join(repo, 'docs/skins/2050', f, 'icon', `${e.slug}.webp`))) continue;
      icons[`u2050.${pascal(e.name)}`] = `${f}/${e.slug}`;
    }
  }
  // a decoy building wears the icon of the building it copies (the ability template with `decoys` names the structures, tools/content/assignments.json says which entry has it)
  const lib = (JSON.parse(readFileSync(join(repo, 'tools/content/archetypes/abilities.json'), 'utf8')) as { entries: Record<string, { decoys?: { of: string[] } }> }).entries;
  const assignments = (JSON.parse(readFileSync(join(repo, 'tools/content/assignments.json'), 'utf8')) as { factions: Record<string, { abilities?: Record<string, Record<string, { use?: string }>> }> }).factions;
  for (const f of FACTION_SLUGS) {
    const doc = JSON.parse(readFileSync(join(repo, 'docs/skins/2050', `${f}.json`), 'utf8')) as FactionDocLike;
    const used = new Set(Object.values(assignments[f]?.abilities ?? {}).flatMap((lines) => Object.values(lines).map((r) => r.use)));
    for (const [name, t] of Object.entries(lib)) {
      if (t.decoys === undefined || !used.has(name)) continue;
      for (const slug of t.decoys.of) {
        const real = [...doc.structures, ...doc.units].find((e) => e.slug === slug);
        const art = real === undefined ? undefined : icons[`u2050.${pascal(real.name)}`];
        if (real !== undefined && art !== undefined) icons[`u2050.Decoy${pascal(real.name)}`] = art;
      }
    }
  }
  for (const [id, art] of Object.entries(REUSED_OBJECT_ART)) {
    const [faction, slug] = art.split('/');
    if (existsSync(join(repo, 'docs/skins/2050', faction ?? '', 'icon', `${slug ?? ''}.webp`))) icons[id] = art;
  }
  for (const [id, slug] of Object.entries(NEUTRAL_OBJECT_ART)) {
    if (existsSync(join(repo, 'docs/skins/2050/neutral/art', `${slug}.webp`))) icons[id] = `neutral/${slug}`;
  }
  // an object upgrade wears its icon rendered from our models once it has one (tools/skin-art/upgrade-icons.json, render_upgrade_icons.py); until then the bar draws its badge
  const upgradeIcons = (JSON.parse(readFileSync(join(repo, UPGRADE_ICONS_FILE), 'utf8')) as { upgrades: Record<string, { faction: string; slug: string }> }).upgrades;
  for (const [id, u] of Object.entries(upgradeIcons)) {
    if (existsSync(join(repo, 'docs/skins/2050', u.faction, 'icon', `${u.slug}.webp`))) icons[id] = `${u.faction}/${u.slug}`;
  }
  // the stand-ins drawn for the Audit and the Veto until their renders are picked (tools/skin-art/glyph-icons.json, draw_glyph_icons.py): each lists the ids it serves
  const glyphIcons = (JSON.parse(readFileSync(join(repo, GLYPH_ICONS_FILE), 'utf8')) as { icons: Record<string, { ids: string[] }> }).icons;
  // and the abilities, powers, promotions and upgrades shown as renders of a unit doing the action (tools/skin-art/ability-renders.json, render_ability_icons.py);
  // one render can serve several buttons (`also`: a promotion's levels, a firewall's second level), each with its own icon file and ids
  const abilityRenders = (JSON.parse(readFileSync(join(repo, ABILITY_RENDERS_FILE), 'utf8')) as { icons: Record<string, { ids: string[]; also?: { key: string; ids: string[] }[] }> }).icons;
  const rendered = Object.entries(abilityRenders).flatMap(([art, r]) => [[art, r] as const, ...(r.also ?? []).map((a) => [a.key, a] as const)]);
  for (const [art, g] of [...Object.entries(glyphIcons), ...rendered]) {
    const [faction, slug] = art.split('/');
    if (!existsSync(join(repo, 'docs/skins/2050', faction ?? '', 'icon', `${slug ?? ''}.webp`))) continue;
    for (const id of g.ids) icons[id] = art;
  }
  // a promotion card's own picture, declared in the content (tools/content/generals.json `cards[name].art`): under `u2050.Card_<Card>`, the id the deck, the Rank panel and the bar
  // look a card up by (book.ts `cardArt`), and for a trait under its upgrade too, so the upgrade wears the card's picture wherever it is shown
  for (const [name, card] of Object.entries(generalsCards(repo))) {
    if (card.art === undefined) continue;
    const [faction, slug] = card.art.split('/');
    if (!existsSync(join(repo, 'docs/skins/2050', faction ?? '', 'icon', `${slug ?? ''}.webp`))) continue;
    icons[cardArtIdOf(name)] = card.art;
    if (card.kind === 'trait') icons[`u2050.Upgrade_Trait${pascal(name)}`] = card.art;
  }
  for (const [id, art] of Object.entries(REUSED_COMMAND_ART)) {
    const [faction, slug] = art.split('/');
    if (existsSync(join(repo, 'docs/skins/2050', faction ?? '', 'icon', `${slug ?? ''}.webp`))) icons[id] = art;
  }
  for (const [id, art] of Object.entries(REUSED_UPGRADE_ART)) {
    const [faction, slug] = art.split('/');
    if (existsSync(join(repo, 'docs/skins/2050', faction ?? '', 'icon', `${slug ?? ''}.webp`))) icons[id] = art;
  }
  // a promotion or a power named for a unit with a render (Science_Vigil unlocks the Vigil, Power_ReconDrone calls in the Recon Drone) wears that unit's icon, unless it has a picture of its own
  const named = [
    ...(JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules/sciences.json'), 'utf8')) as { entries: { id: string }[] }).entries,
    ...(JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules/specialPowers.json'), 'utf8')) as { entries: { id: string }[] }).entries,
  ];
  for (const { id } of named) {
    const unit = icons[`u2050.${id.replace(/^u2050\.(Science|Power)_/, '')}`];
    if (icons[id] === undefined && unit !== undefined) icons[id] = unit;
  }
  // a power that is bought with an upgrade (the hack uplink: a button with `needUpgrade` naming it) is unlocked by an upgrade that wears the power's picture unless it has a cameo of its own (the uplinks in ability-renders.json)
  const commands = (JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules/commands.json'), 'utf8')) as { entries: { action: string; specialPower: string | null; upgrade: string | null; options: string[] }[] }).entries;
  for (const c of commands) {
    if (c.action === 'specialPower' && c.options.includes('needUpgrade') && c.specialPower !== null && c.upgrade !== null && icons[c.specialPower] !== undefined && icons[c.upgrade] === undefined) icons[c.upgrade] = icons[c.specialPower] as string;
  }
  const sorted = Object.fromEntries(Object.entries(icons).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return { schema: 'gen.2050-icon-index/0', icons: sorted };
}

export const iconIndexText = (repo: string = REPO): string => `${JSON.stringify(iconIndexOf(repo), null, 2)}\n`;

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(join(REPO, ICON_INDEX_FILE), iconIndexText());
  console.log(`wrote ${ICON_INDEX_FILE}: ${Object.keys(iconIndexOf().icons).length} icons`);
}
