// The install's audio catalogue (`gen.audio/0`, docs/formats/audio.md) as the game's sound lookup: a cue ("ack.select", "fire", "eva.lowPower" ...) of the client's
// cue vocabulary (cues.ts) to the files of the audio event that plays for it. The install names its events by convention, not by a table the importer carries
// (the unit and weapon links stay in the skin's unmapped keys), so a cue is resolved by the same convention:
//
//   a unit's voice   <Unit>VoiceSelect / VoiceMove / VoiceAttack / VoiceCreate        Unit = the template id without its faction word, general prefix and class word
//   a weapon         <Unit>Weapon of the unit that fired, else the weapon id           (RangerWeapon, HumveeWeapon, PatriotBatteryWeapon, ...)
//   a death          <Unit>Die, else VoiceDie                                           (structures: BuildingDie)
//   EVA              the EvaEvent of the cue, the dialog of the viewer's side            (BaseUnderAttack -> EvaUSA_BaseUnderAttack)
//   radar            MiscAudio.ini's key of the cue                                       (radarNotifyUnitUnderAttackSound)
//
// Look milestone (WP-C): the links of `links.ts` (the object's own Voice* and Sound* keys, the weapon's FireSound, the FX list sounds of a death, the builder's VoiceTaskComplete, the upgrade's
// ResearchSound, the power's InitiateSound) are tried FIRST; the convention above is the fallback for what the links do not name. A cue with no event stays with the synthesised stand-in.
//
// A skin catalogue (the 2050 game's pack, `gen.audio/0` with a `skin` marker) is for the 2050 game's own objects: units, weapons and deaths are found by their
// ruleset names (`u2050.Sabre` -> `SabreVoiceSelect`), the announcer is the viewer's own side (`u2050.FactionArgent` -> `Argent`), and its EVA events also carry the
// lines the install has no EvaEvent for (BuildingComplete, UnitUnderAttack, Victory, Defeat). The marker also turns on the lookups only a skin has (income, fly-bys, a
// weapon or ability by its own id). `layeredCatalog(skin, base)` asks the skin first and a base for what the skin lacks. `fileRoot` prefixes the skin's file paths so the
// player can tell whose file a hit names.
// Pure: the document in, a lookup out (the links are read at lookup time, so they may arrive after the catalogue is made).
import type { AudioEventsV0, AudioEventV0 } from '@threat-command/packs';
import { activeAudioLinks } from './links';
import { PRIORITY } from './budget';
import { categoryWord, isFirewallUpgrade } from './hacking';
import { FORWARD_RELAY_BEAM } from './munitions';

/**
 * What a cue resolves to: the files, and what the budget needs (`budget.ts`): the event's identity (`limit` counts instances of it), its `Priority`, `Type` flags and ranges.
 * A hit that names none of those (a hand-written catalog) is a normal-priority, local, rangeless sound.
 */
export interface CatalogHit {
  files: string[];
  volume: number;
  limit: number;
  /** The audio event id; the unit a `limit` counts. */
  id?: string;
  /** 0 lowest to 4 critical. */
  priority?: number;
  shrouded?: boolean;
  global?: boolean;
  interrupt?: boolean;
  minRange?: number;
  maxRange?: number;
  /** A `DialogEvent` (announcer speech, streamed): it takes a speech channel. */
  speech?: boolean;
}

/** The music of a game screen: `MusicMenu`, `MusicSetup`, `MusicGame`, `MusicScore` (and `MusicVictory`, `MusicDefeat`) events of the skin's catalogue. */
export type MusicState = 'menu' | 'setup' | 'game' | 'score' | 'victory' | 'defeat';
export interface SoundCatalog {
  find(name: string, variant: string | undefined, by?: string, structure?: boolean): CatalogHit | null;
  /** The audio event with this id (FX `sound` nuggets name events, not cues); null when the catalogue has none. Look milestone seam (`LookAudio.playEvent`). */
  event?(id: string): CatalogHit | null;
  /** The track of a screen's music, or null when the catalogue has none (the player then plays its generated stand-in). */
  music?(state: MusicState): CatalogHit | null;
}

const CLASS_WORDS = ['Tank', 'Vehicle', 'Infantry', 'Jet', 'Building'] as const;
/** Voices played when nothing says how many may sound at once (the INI's `Limit = 0` is unlimited). */
const DEFAULT_LIMIT = 6;

/** The names the install may call a template by, most specific first: `zh.AmericaTankCrusader` gives TankCrusader, Crusader, CrusaderTank; a dozer also DozerUSA. */
export function unitStems(templateId: string): string[] {
  // the pack prefix is lower-case letters and digits (`zh.`, `u2050.`), the general prefix letters and an underscore (`AirF_`)
  const noPrefix = templateId.replace(PACK_PREFIX, '').replace(/^[A-Za-z]+_/, '');
  const faction = /^(America|China|GLA)/.exec(noPrefix)?.[1] ?? null;
  const core = faction === null ? noPrefix : noPrefix.slice(faction.length);
  const out: string[] = [core];
  for (const c of CLASS_WORDS) {
    if (core.startsWith(c) && core.length > c.length) out.push(core.slice(c.length), core.slice(c.length) + c);
    if (core.endsWith(c) && core.length > c.length) out.push(core.slice(0, -c.length));
  }
  if (faction !== null) {
    const tag = faction === 'America' ? 'USA' : faction;
    for (const s of [...out]) out.push(`${s.replace(/^(Vehicle|Tank|Infantry)/, '')}${tag}`);
  }
  return [...new Set(out)].filter((s) => s !== '');
}

const PACK_PREFIX = /^[a-z][a-z0-9]*\./;

/**
 * A power with no sound of its own in the skin that borrows another's, by the power's id without the pack word: the Argent Hush's silence pulse plays the Splicer's disable
 * (`Ability_SplicerDisableBuilding`, the pack's "shutdown" recipe: a world sound everyone near hears). Consulted after the power's own names, so a sound made for it later wins.
 */
const REUSED_INITIATE: Readonly<Record<string, string>> = { Ability_HushPulse: 'Ability_SplicerDisableBuilding' };

export interface CatalogOptions {
  /** Prepended to every file path a hit names (`pack:u2050-audio/`): the player reads it from the skin, not the install. */
  fileRoot?: string;
}

const WEAPON_TAILS = /(Gun|Cannon|Missile|MissileWeapon|Launcher|Rocket|Weapon)s?$/;

export function catalogFromAudio(doc: AudioEventsV0, viewerSide: string | null, opts: CatalogOptions = {}): SoundCatalog {
  const byId = new Map<string, AudioEventV0>();
  for (const e of doc.events) byId.set(e.id.toLowerCase(), e);
  const eva = new Map(doc.eva.map((e) => [e.id.toLowerCase(), e]));
  const misc = new Map(doc.misc.map((m) => [m.key.toLowerCase(), m.event]));
  const side = viewerSide?.toLowerCase() ?? null;
  const root = opts.fileRoot ?? '';

  const hit = (e: AudioEventV0 | undefined): CatalogHit | null => {
    if (e === undefined || e.files.length === 0) return null;
    return {
      files: root === '' ? e.files : e.files.map((f) => root + f), volume: Math.min(1.2, Math.max(0, e.volume) / 100), limit: e.limit > 0 ? e.limit : DEFAULT_LIMIT,
      id: e.id, priority: PRIORITY[e.priority ?? 'normal'] ?? PRIORITY.normal,
      shrouded: (e.type ?? []).includes('shrouded'), global: (e.type ?? []).includes('global'), interrupt: (e.control ?? []).includes('interrupt'),
      minRange: e.minRange ?? 0, maxRange: e.maxRange ?? 0, speech: e.kind === 'dialog',
    };
  };
  const firstOf = (names: readonly string[]): CatalogHit | null => {
    for (const n of names) {
      const h = hit(byId.get(n.toLowerCase()));
      if (h !== null) return h;
    }
    return null;
  };
  const evaLine = (eventId: string): CatalogHit | null => {
    const e = eva.get(eventId.toLowerCase());
    if (e === undefined || side === null) return null;
    const sounds = (e.sideSounds.find((s) => s.side.toLowerCase() === side) ?? e.sideSounds.find((s) => side.startsWith(s.side.toLowerCase())))?.sounds ?? [];
    return firstOf(sounds);
  };
  /** The names a template's events may carry (`unitStems`: a 2050 `u2050.Sabre` is `Sabre`, the install's `AmericaTankCrusader` is `Crusader`). */
  const stemsOf = (template: string): string[] => unitStems(template);
  const voice = (suffix: string, template: string | undefined): CatalogHit | null => (template === undefined ? null : firstOf(stemsOf(template).map((s) => `${s}${suffix}`)));
  /** The audio event the links name for a cue of an object, as a hit. */
  const linked = (template: string | undefined, cue: string): CatalogHit | null => {
    if (template === undefined || template === '') return null;
    const e = activeAudioLinks().objectCue(template, cue);
    return e === null ? null : hit(byId.get(e.toLowerCase()));
  };
  const linkedEvent = (event: string | null): CatalogHit | null => (event === null ? null : hit(byId.get(event.toLowerCase())));
  /** `EvaUSA_Victory`: the side word of the dialogs is USA, China or GLA whatever the general. */
  const sideWord = side === null ? null : side.startsWith('america') ? 'USA' : side.startsWith('china') ? 'China' : side.startsWith('gla') ? 'GLA' : null;

  return {
    event: (id) => hit(byId.get(id.toLowerCase())),
    music: (state) => firstOf([`Music${state[0]?.toUpperCase() ?? ''}${state.slice(1)}`]),
    find(name, variant, by, structure) {
      switch (name) {
        // a structure has no voice: its own `<Stem>Select` event, else the generic `BuildingSelect`
        case 'ack.select': return linked(variant, 'select') ?? voice('VoiceSelect', variant) ?? (structure === true ? voice('Select', variant) ?? firstOf(['BuildingSelect']) : null);
        case 'ack.move': return linked(variant, 'move') ?? voice('VoiceMove', variant);
        case 'ack.attack': return linked(variant, 'attack') ?? voice('VoiceAttack', variant);
        case 'eva.unitReady': return linked(variant, 'create') ?? voice('VoiceCreate', variant);
        // the builder's VoiceTaskComplete (the dozer's `DozerUSAVoiceBuildComplete`): the cue's variant is the builder
        case 'eva.buildingComplete': return linked(variant, 'taskComplete') ?? evaLine('BuildingComplete');
        case 'fire': {
                    const stems = by === undefined ? [] : stemsOf(by);
          const weapon = variant === undefined ? null : variant.replace(PACK_PREFIX, ''); // `u2050.` has digits: the pack prefix rule, as for units
          const fromLinks = variant === undefined ? null : linkedEvent(activeAudioLinks().weaponFire(variant));
          if (fromLinks !== null) return fromLinks;
          // a skin names a weapon's own sound by its id (`Weapon_WardenStunGrenade`): it wins over the shooter's everyday gun.
          // Skin catalogues only, so the install's lookup order is unchanged (the Zero Hour game keeps its own sounds).
          const own = doc.skin !== undefined && weapon !== null ? firstOf(variant === FORWARD_RELAY_BEAM ? [weapon, 'Weapon_VigilPointDefense'] : [weapon]) : null;
          if (own !== null) return own;
          return firstOf([
            ...stems.map((s) => `${s}Weapon`),
            ...(weapon === null ? [] : [weapon, `${weapon.replace(WEAPON_TAILS, '')}Weapon`, `${weapon}Weapon`]),
          ]);
        }
        // a blow landing on an object: its own `<Unit>Hit`, else its class's `Hit<Class>` (HitVehicle, HitInfantry, HitStructure, HitAircraft)
        case 'hit': return firstOf([...(variant === undefined || variant === '' ? [] : stemsOf(variant).map((s) => `${s}Hit`)),
          ...(by === undefined ? [] : [`Hit${by[0]?.toUpperCase() ?? ''}${by.slice(1)}`])]);
        case 'death.unit': return linked(variant, 'die') ?? firstOf(variant === undefined ? [] : stemsOf(variant).flatMap((s) => [`${s}Die`, `${s}VoiceDie`]));
        case 'death.structure': return linked(variant, 'die') ?? firstOf(['BuildingDie']);
        // the UI and game-state hooks: events named by convention (docs/skins/2050/audio.md), the install's MiscAudio keys are not read (the Zero Hour game keeps its own sounds)
        // income paid, and the Drop Pad drone's pass: skin events only, so the install's catalogue (Zero Hour) is unchanged
        case 'cash': return doc.skin === undefined ? null : firstOf(['CashReceived']);
        case 'flyby': return doc.skin === undefined || variant === undefined || variant === '' ? null : firstOf(stemsOf(variant).map((s) => `${s}Flyby`));
        // a structure's idle hum (`CoreAmbient`, `ReactorAmbient`): the same stem rule as its select; skin events only (Zero Hour's structures keep their own sounds), and no fallback:
        // a structure with no hum of its own is silent, not given a generic loop
        case 'loop.start': return doc.skin === undefined || structure !== true ? null : (by === 'damaged' ? voice('AmbientDamaged', variant) : null) ?? voice('Ambient', variant);
        case 'movement.loop': {
          if (doc.skin === undefined || variant === undefined) return null;
          const e = byId.get(variant.toLowerCase());
          return e?.control?.includes('loop') === true ? hit(e) : null;
        }
        // step 3 (2026-11-11, docs/plans/2050-projectiles.md): a munition's impact by its kind (`DetonationMissile`, `DetonationShell`, `DetonationBallistic`), and the
        // point-defence and jamming stings of a munition (`MunitionShotDown`, `MunitionJammed`). Skin catalogues only; the Zero Hour catalogue has none of them
        case 'detonation': return doc.skin === undefined || variant === undefined ? null : firstOf([`Detonation${variant[0]?.toUpperCase() ?? ''}${variant.slice(1)}`]);
        case 'munition.shotDown': return doc.skin === undefined ? null : firstOf(['MunitionShotDown']);
        case 'munition.jammed': return doc.skin === undefined ? null : firstOf(['MunitionJammed']);
        case 'ui.click': return firstOf(['UiClick']);
        case 'ui.queueAdd': return firstOf(['UiQueueAdd']);
        case 'ui.queueCancel': return firstOf(['UiQueueCancel']);
        case 'ui.placeOk': return firstOf(['UiPlaceOk']);
        case 'ui.placeInvalid': return firstOf(['UiPlaceInvalid']);
        case 'eva.insufficientFunds': return evaLine('InsufficientFunds') ?? firstOf(['UiInsufficientFunds']);
        case 'eva.baseUnderAttack': return evaLine('BaseUnderAttack');
        case 'eva.lowPower': return evaLine('LowPower');
        // a Firewall upgrade has its own announcer line in a skin that has one (`EvaArgent_FirewallOnline`); every other upgrade, and a side without that line, keep the generic one
        case 'eva.upgradeComplete': return (doc.skin !== undefined && variant !== undefined && isFirewallUpgrade(variant) ? evaLine('FirewallOnline') : null)
          ?? (variant === undefined ? null : linkedEvent(activeAudioLinks().upgradeResearch(variant))) ?? evaLine('UpgradeComplete');
        // hacking (2050 skin only; the Zero Hour catalogue has none of these events): the warning and launch stings are events of the pack, the lines are the viewer's own
        // announcer: `Eva<Side>_Hacked<Category>` for the target, else the generic `Eva<Side>_HackIncoming`. A side with no announcer (Null Directive) gets the sting alone.
        case 'hack.incoming': return doc.skin === undefined ? null : firstOf(['HackIncoming']);
        case 'hack.launch': return doc.skin === undefined ? null : firstOf(['HackLaunch']);
        case 'hack.restored': return doc.skin === undefined ? null : firstOf(['HackRestored']);
        case 'hack.firewall': return doc.skin === undefined ? null : firstOf(['Firewall']);
        case 'ui.modePick': return doc.skin === undefined ? null : firstOf([variant === 'aggressive' ? 'ModePickAggressive' : 'ModePickDefensive']);
        case 'ui.rankUp': return doc.skin === undefined ? null : firstOf(['UiRankUp']);
        case 'eva.hackIncoming': return doc.skin === undefined ? null : (categoryWord(variant) === '' ? null : evaLine(`Hacked${categoryWord(variant)}`)) ?? evaLine('HackIncoming');
        case 'eva.hackLaunched': return doc.skin === undefined ? null : evaLine('HackLaunched');
        // the Null Directive's Blackout (skin catalogues only): the stings are events of the pack (`BlackoutIncoming`, `BlackoutLaunch`, `BlackoutRestored`), the lines the viewer's own announcer's
        // (`Eva<Side>_BlackoutIncoming`, `_BlackoutLaunched`, `_BlackoutRestored`). A side with no such line, or no pack event, is silent for it
        case 'blackout.incoming': return doc.skin === undefined ? null : firstOf(['BlackoutIncoming']);
        case 'blackout.launch': return doc.skin === undefined ? null : firstOf(['BlackoutLaunch']);
        case 'blackout.restored': return doc.skin === undefined ? null : firstOf(['BlackoutRestored']);
        case 'eva.blackoutIncoming': return doc.skin === undefined ? null : evaLine('BlackoutIncoming');
        case 'eva.blackoutLaunched': return doc.skin === undefined ? null : evaLine('BlackoutLaunched');
        case 'eva.blackoutRestored': return doc.skin === undefined ? null : evaLine('BlackoutRestored');
        // Null Directive's brown-out tiers: lines of that side only (skin catalogues; another side has no such event and is silent)
        case 'eva.brownoutTier2': return doc.skin === undefined ? null : evaLine('BrownoutTier2');
        case 'eva.brownoutTier3': return doc.skin === undefined ? null : evaLine('BrownoutTier3');
        case 'eva.brownoutRecovered': return doc.skin === undefined ? null : evaLine('BrownoutRecovered');
        case 'eva.systemsRestored': return doc.skin === undefined ? null : evaLine('SystemsRestored');
        // a power's InitiateSound by the links; a skin also names it by the power's id (`Ability_LancerPaintTarget`), and a power with a launch and a landing
        // (the Nomad's jet pack) names its launch `<id>Launch`: that is looked up first, so the plain id still serves every power with one sound
        case 'power.initiate': return variant === undefined ? null : linkedEvent(activeAudioLinks().powerInitiate(variant))
          ?? (doc.skin !== undefined ? firstOf([`${variant.replace(PACK_PREFIX, '')}Launch`, variant.replace(PACK_PREFIX, ''), REUSED_INITIATE[variant.replace(PACK_PREFIX, '')] ?? '']) : null);
        // the landing of a power that has one (`Ability_NomadJetPackLand`): skin catalogues only; raised by the sim event `jetPackLanded`
        case 'power.land': return variant === undefined || doc.skin === undefined ? null : firstOf([`${variant.replace(PACK_PREFIX, '')}Land`]);
        // victory and defeat: the dialog of MultiplayerScripts.scb's `SPEECH_PLAY(Eva<Side>_Victory | Eva<Side>_Defeat)`
        case 'eva.victory': return (sideWord === null ? null : firstOf([`Eva${sideWord}_Victory`])) ?? evaLine('Victory');
        case 'eva.defeat': return (sideWord === null ? null : firstOf([`Eva${sideWord}_Defeat`])) ?? evaLine('Defeat');
        case 'eva.unitUnderAttack': return firstOf([misc.get('radarnotifyunitunderattacksound') ?? '']) ?? evaLine('UnitUnderAttack');
        default: return null;
      }
    },
  };
}

/** A skin's catalogue over the install's: each lookup asks the skin first and falls back to the base for what the skin has no event for. */
export function layeredCatalog(skin: SoundCatalog, base: SoundCatalog | null): SoundCatalog {
  if (base === null) return skin;
  return {
    find: (name, variant, by, structure) => skin.find(name, variant, by, structure) ?? base.find(name, variant, by, structure),
    event: (id) => skin.event?.(id) ?? base.event?.(id) ?? null,
    music: (state) => skin.music?.(state) ?? base.music?.(state) ?? null,
  };
}

/**
 * The viewer's side as the EVA events spell it: `zh.FactionAmericaAirForceGeneral` is `AmericaAirForceGeneral`, `u2050.FactionArgent` is `Argent`.
 * The pack prefix holds digits (`u2050.`): `PACK_PREFIX`, not `[a-z]+`, or the 2050 announcer never finds its side and every EVA line plays the stand-in tone.
 */
export const sideOfFaction = (faction: string | undefined): string | null => (faction === undefined ? null : faction.replace(PACK_PREFIX, '').replace(/^Faction/, '') || null);
