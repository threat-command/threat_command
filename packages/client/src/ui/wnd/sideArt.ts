// Owner: WP-D (The original UI and shell). The per-side shell art the screens show: the score backdrop (PlayerTemplate `ScoreScreenImage`, ScoreScreen.cpp:2132), the load screen's
// general portrait (MultiPlayerLoadScreen::init, LoadScreen.cpp:1340-1363: a general's `BioPortraitLarge`, the three base factions' large logos) and the name keys
// (`DisplayName`, ChallengeMode.ini `BioNameString`) [verified against the stock INI].
// Interim client table: the importer does not carry PlayerTemplate's shell keys yet (they are faction leftovers); the image names are in the skin's keep-set (WP-C `codeDrawn.ts`).
import { schemeSideOf } from './scheme';

export interface SideArt {
  /** The score screen's backdrop image. */
  score: string;
  /** The load screen's portrait image. */
  portrait: string;
  /** Strings keys of the side's display name and, for a general, the general's name. */
  displayName: string;
  generalName: string | null;
  /** PlayerTemplate `SideIconImage`: the score screen's mark by each player's row (ScoreScreen.cpp:2414). */
  sideIcon: string;
  family: 'usa' | 'china' | 'gla' | 'observer';
}

const GENERALS: Readonly<Record<string, { portrait: string; bio: number }>> = {
  AmericaAirForceGeneral: { portrait: 'PAAirGen', bio: 0 }, GLAToxinGeneral: { portrait: 'PUThraxGen', bio: 1 }, ChinaNukeGeneral: { portrait: 'PNNukeGen', bio: 2 },
  AmericaSuperWeaponGeneral: { portrait: 'PASuperwpnGen', bio: 3 }, ChinaTankGeneral: { portrait: 'PNTankGen', bio: 4 }, AmericaLaserGeneral: { portrait: 'PALaserGen', bio: 5 },
  GLAStealthGeneral: { portrait: 'PUStealth', bio: 6 }, ChinaInfantryGeneral: { portrait: 'PNInfantryGen', bio: 7 }, GLADemolitionGeneral: { portrait: 'PUDemolGen', bio: 8 },
};

/** The art of a ruleset faction id (`zh.FactionChinaTankGeneral`). */
export function sideArtOf(faction: string | null | undefined): SideArt {
  const side = schemeSideOf(faction);
  const family = side.startsWith('America') ? 'usa' : side.startsWith('China') ? 'china' : side.startsWith('GLA') ? 'gla' : 'observer';
  const score = family === 'usa' ? 'America_ScoreScreen' : family === 'china' ? 'China_ScoreScreen' : family === 'gla' ? 'GLA_ScoreScreen' : 'MutiPlayer_ScoreScreen';
  const general = GENERALS[side];
  const portrait = general?.portrait ?? (family === 'usa' ? 'SAFactionLogoLg_US' : family === 'china' ? 'SNFactionLogoLg_China' : family === 'gla' ? 'SUFactionLogoLg_GLA' : 'MutiPlayer_ScoreScreen');
  const sideIcon = family === 'usa' ? 'GameinfoAMRCA' : family === 'china' ? 'GameinfoCHINA' : family === 'gla' ? 'GameinfoGLA' : 'GameinfoOBSRVR';
  return { score, portrait, displayName: `INI:Faction${side}`, generalName: general === undefined ? null : `GUI:BioNameEntry_Pos${general.bio}`, sideIcon, family };
}
