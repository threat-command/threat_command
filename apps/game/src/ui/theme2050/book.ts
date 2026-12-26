// The 2050 control bar's art and words as a `CameoBook` (WP-4F): the ruleset's commands, objects and upgrades turned into the cameo documents the bar already reads
// (docs/formats/ui.md), so `buildGrid` and `buildQueue` work unchanged. Pictures are the unit renders' icons (iconIndex.json), one "atlas" per picture; an object upgrade draws the
// icon rendered from our models when it has one (tools/skin-art/render_upgrade_icons.py); a hack power, its promotion and a firewall draw their pictures from tools/skin-art/draw_glyph_icons.py;
// the five orders on every faction's bar (guard, guard area, evacuate, rally, sell) draw the renders listed under their command ids (tools/skin-art/ability-renders.json, `shared/order-*`); a command with
// no picture (an upgrade not yet rendered, a command added to the rules before its render) takes one of the theme's line glyphs. Labels and tooltips are `ui/strings/en.json` (`u2050.cmd_trainsabre.label`, `.tip`); the few commands the strings do not
// cover get the theme's own words. Pure: documents in, documents out.
import type { UiCameosV0, UiCameoV0, UiImagesV0, UiImageV0, UiStringsV0 } from '@threat-command/packs';
import type { GlyphName } from './glyphs';

/** The pixel size of the icon pictures (docs/skins/2050/<faction>/icon), the portraits (icon512) and the glyph tiles. */
export const ICON_PX = 256;
export const PORTRAIT_PX = 512;
export const GLYPH_PX = 128;

export interface RulesSlice {
  /** `specialPower` and `sciences` let a power's button, and the promotion that unlocks it, draw the power's own picture when it has one. */
  commands: readonly { id: string; action: string; object: string | null; upgrade: string | null; specialPower?: string | null; sciences?: readonly string[] }[];
  objects: readonly { id: string; label?: string | null }[];
  upgrades: readonly { id: string; label?: string | null }[];
}

/** The image names the book uses: `icon:<id>`, `portrait:<id>`, `glyph:<name>`. Each is its own atlas of that id. */
export const iconImage = (id: string): string => `icon:${id}`;
export const portraitImage = (id: string): string => `portrait:${id}`;
export const glyphImage = (g: GlyphName): string => `glyph:${g}`;
/** An upgrade button's placeholder picture: the upgrade glyph over the first three letters of its name, until the upgrade's icon is rendered (`badge:<LETTERS>`). */
export const badgeImage = (label: string): string => `badge:${label.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase()}`;

/** The glyph a command draws when it has no unit render, by its action (EA `CommandButton::m_command`, the importer's `action`). */
export function glyphOfAction(action: string): GlyphName {
  switch (action) {
    case 'setRallyPoint': return 'rally';
    case 'sell': return 'sell';
    case 'playerUpgrade': case 'objectUpgrade': case 'fitKit': return 'upgrade';
    case 'stop': return 'stop';
    case 'guard': case 'guardWithoutPursuit': case 'guardFlyingUnitsOnly': return 'guard';
    case 'guardZone': return 'guardArea';
    case 'attackMove': return 'attackMove';
    case 'evacuate': case 'exitContainer': return 'evacuate';
    case 'specialPower': case 'specialPowerFromShortcut': case 'specialPowerConstruct': case 'specialPowerConstructFromShortcut': case 'toggleOvercharge': return 'power';
    case 'purchaseScience': return 'science';
    case 'dozerConstruct': return 'structure';
    default: return 'unit';
  }
}

/** The theme's own label and tooltip for a command the strings do not name (`theme2050.<action>.label` / `.tip`). */
export const ACTION_WORDS: Readonly<Record<string, { label: string; tip: string }>> = {
  setRallyPoint: { label: 'Rally point', tip: 'Click the ground: new units gather there.' },
  sell: { label: 'Sell', tip: 'Take the structure down for part of its cost.' },
  stop: { label: 'Stop', tip: 'Stop what the selection is doing.' },
  guard: { label: 'Guard', tip: 'Click the ground or a unit to guard it.' },
  guardWithoutPursuit: { label: 'Guard in place', tip: 'Guard without chasing.' },
  guardFlyingUnitsOnly: { label: 'Guard the air', tip: 'Guard against aircraft only.' },
  guardZone: { label: 'Guard area', tip: 'Drag out a circle on the ground: the squad spreads over it, patrols it and fights whatever enters.' },
  attackMove: { label: 'Attack move', tip: 'Move there, fighting whatever is met on the way.' },
  evacuate: { label: 'Evacuate', tip: 'Everyone inside gets out.' },
  exitContainer: { label: 'Exit', tip: 'Let this one out.' },
  toggleOvercharge: { label: 'Overcharge', tip: 'More power for a while, at a cost to the structure.' },
  dozerConstructCancel: { label: 'Cancel', tip: 'Stop building and get the money back.' },
  // Fray's field orders (FI-5f UI, fieldOrders.ts): in no command set, so the theme words them
  towWreck: { label: 'Tow wreck', tip: 'Click a wreck: a Tinker (Defensive mode) or a Bandit hitches it and drags it at a reduced speed. Set it down in a line to block vehicles and give infantry cover. A Bandit that sets one down at its Chop Shop breaks it up for scrap and money.' },
  releaseWreck: { label: 'Set down', tip: 'Leave the wreck where it hangs, as a wall, or break it up for scrap and money when a Bandit is at its Chop Shop. A wall needs clear ground under it.' },
};

const lower = (s: string): string => s.toLowerCase();
/** A promotion card's science: `u2050.Science_Card_<Ladder>_R<rank>_<Card>`; group 1 is the card's PascalCase name. */
const CARD_SCIENCE = /^u2050\.Science_Card_[A-Za-z]+_R\d_([A-Za-z0-9]+)$/;
/** The icon index key of the one stand-in every trait card wears (scripts/make-2050-icon-index.ts lists it under REUSED_COMMAND_ART). */
export const TRAIT_CARD_ART = 'u2050.Card_Trait';
/** The icon index key of a card's own picture is this and the card's PascalCase name (`u2050.Card_HotPads`, scripts/make-2050-icon-index.ts `cardArtIdOf`). */
export const CARD_ART_PREFIX = 'u2050.Card_';
/** The actions of a button that fires a special power with no object of its own (a construct power draws its object). */
const POWER_ACTIONS: ReadonlySet<string> = new Set(['specialPower', 'specialPowerFromShortcut']);

export interface BookDocs { images: UiImagesV0; cameos: UiCameosV0; strings: UiStringsV0 }

/**
 * The cameo documents of the 2050 ruleset. `icons` is iconIndex.json's map (ruleset id to `<faction>/<slug>`); `strings` is `ui/strings/en.json`. Every command of the ruleset gets a
 * cameo: its picture is the render of the object it trains or builds, else the glyph of its action; its label and tooltip are the strings' `.label` and `.tip`, else the theme's words.
 */
export function bookDocs(rules: RulesSlice, strings: UiStringsV0, icons: Readonly<Record<string, string>>): BookDocs {
  const have = new Set(strings.strings.map((s) => lower(s.key)));
  const images = new Map<string, UiImageV0>();
  const add = (name: string, px: number): string => { images.set(lower(name), { name, atlas: name, rect: [0, 0, px, px], rotated: false }); return name; };
  const extra: { key: string; value: string }[] = [];
  const cameos: UiCameoV0[] = [];
  for (const o of rules.objects) {
    if (icons[o.id] === undefined) continue;
    cameos.push({ kind: 'objects', id: o.id, buttonImage: add(iconImage(o.id), ICON_PX), selectPortrait: add(portraitImage(o.id), PORTRAIT_PX), upgradeCameos: [], textLabel: null, descriptLabel: null });
  }
  // an upgrade with a rendered icon (iconIndex.json lists it once tools/skin-art/render_upgrade_icons.py has made it) draws it; the others keep the glyph or their badge
  const upgradeArt = (id: string | null): string | null => (id !== null && icons[id] !== undefined ? add(iconImage(id), ICON_PX) : null);
  for (const u of rules.upgrades) cameos.push({ kind: 'upgrades', id: u.id, buttonImage: upgradeArt(u.id) ?? add(glyphImage('upgrade'), GLYPH_PX), selectPortrait: null, upgradeCameos: [], textLabel: null, descriptLabel: null });
  // a power with a picture of its own (the hack powers, tools/skin-art/ability-renders.json) draws it, and so does the promotion that unlocks it (its science); the other powers keep the glyph
  const upgradeIds = new Set(rules.upgrades.map((u) => u.id));
  // a general's promotion card (`Science_Card_<Ladder>_R<n>_<Card>`, tools/content/build-cards.ts) wears, by its name: the picture the content gives it (generals.json `art`, listed in the
  // index as `Card_<Card>`), else the trait stand-in when the card is a trait (an upgrade `Upgrade_Trait<Card>` exists), else its power's render (the power's science or the power), else its
  // unit's (Canopy, Rookery)
  const cardArt = (c: RulesSlice['commands'][number]): string | null => {
    for (const sc of c.sciences ?? []) {
      const name = CARD_SCIENCE.exec(sc)?.[1];
      if (name === undefined) continue;
      const own = `${CARD_ART_PREFIX}${name}`;
      const id = icons[own] !== undefined ? own
        : upgradeIds.has(`u2050.Upgrade_Trait${name}`) ? TRAIT_CARD_ART : [`u2050.Science_${name}`, `u2050.Power_${name}`, `u2050.${name}`].find((k) => icons[k] !== undefined);
      if (id !== undefined && icons[id] !== undefined) return add(iconImage(id), ICON_PX);
    }
    return null;
  };
  const powerArt = (c: RulesSlice['commands'][number]): string | null => {
    const id = POWER_ACTIONS.has(c.action) ? c.specialPower ?? null : c.action === 'purchaseScience' ? c.sciences?.find((s) => icons[s] !== undefined) ?? null : null;
    return id !== null && icons[id] !== undefined ? add(iconImage(id), ICON_PX) : c.action === 'purchaseScience' ? cardArt(c) : null;
  };
  for (const c of rules.commands) {
    const target = c.object;
    const labelKey = `${lower(c.id)}.label`;
    const isUpgrade = c.action === 'objectUpgrade' || c.action === 'playerUpgrade' || c.action === 'fitKit';
    const labelText = isUpgrade ? strings.strings.find((s) => lower(s.key) === labelKey)?.value ?? null : null;
    // after the object's render, a picture made for this very button (ability-renders.json keys a doctrine, a charge's detonator or a weapon mode by its command id), then its upgrade's or power's
    const picture = target !== null && icons[target] !== undefined ? iconImage(target)
      : icons[c.id] !== undefined ? add(iconImage(c.id), ICON_PX)
      : (isUpgrade ? upgradeArt(c.upgrade) : powerArt(c)) ?? (labelText !== null && badgeImage(labelText) !== 'badge:' ? add(badgeImage(labelText), GLYPH_PX) : add(glyphImage(glyphOfAction(c.action)), GLYPH_PX));
    const tipKey = `${lower(c.id)}.tip`;
    const words = ACTION_WORDS[c.action];
    let textLabel: string | null = have.has(labelKey) ? labelKey : null;
    let descriptLabel: string | null = have.has(tipKey) ? tipKey : null;
    if (textLabel === null && words !== undefined) { textLabel = `theme2050.${lower(c.action)}.label`; extra.push({ key: textLabel, value: words.label }); }
    if (descriptLabel === null && words !== undefined) { descriptLabel = `theme2050.${lower(c.action)}.tip`; extra.push({ key: descriptLabel, value: words.tip }); }
    // the object's own name when the strings have no label for its button (a command added to the ruleset after the strings were made)
    if (textLabel === null && target !== null && have.has(`${lower(target)}.name`)) textLabel = `${lower(target)}.name`;
    if (descriptLabel === null && target !== null && have.has(`${lower(target)}.desc`)) descriptLabel = `${lower(target)}.desc`;
    cameos.push({ kind: 'commands', id: c.id, buttonImage: picture, selectPortrait: null, upgradeCameos: [], textLabel, descriptLabel });
  }
  const all = [...strings.strings.map((s) => ({ key: lower(s.key), value: s.value })), ...extra].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const imageList = [...images.values()].sort((a, b) => (lower(a.name) < lower(b.name) ? -1 : 1));
  return {
    images: { schema: 'gen.ui-images/0', atlases: imageList.map((i) => i.atlas), images: imageList },
    cameos: { schema: 'gen.ui-cameos/0', cameos },
    strings: { schema: 'gen.strings/0', language: strings.language, strings: all },
  };
}

/** A ruleset id's display name: the strings' `.name`, else the ruleset's label, else the id's tail spaced out (`u2050.SupplyDock` is Supply Dock). */
export function nameOf(strings: ReadonlyMap<string, string>, labels: ReadonlyMap<string, string>, id: string): string {
  return strings.get(`${lower(id)}.name`) ?? labels.get(id) ?? id.slice(id.indexOf('.') + 1).replace(/^Upgrade_/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
}

/** The role and the strong / weak lines of a ruleset id (the portrait's second line and the tooltip's facts), when the strings have them. */
export function factsOf(strings: ReadonlyMap<string, string>, id: string): { role: string | null; strong: string | null; weak: string | null } {
  const k = lower(id);
  return { role: strings.get(`${k}.role`) ?? null, strong: strings.get(`${k}.strong`) ?? null, weak: strings.get(`${k}.weak`) ?? null };
}
