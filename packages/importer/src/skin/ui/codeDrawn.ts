// Owner: WP-C (World look, UI importer, music and audio links). Images and strings the original UI uses that no `.wnd` file or scheme names, because EA's code draws them or sets them as
// combo-box items. They join the image keep-set and the strings of `importUi.ts` (requested by WP-D).
import { ZERO_HOUR_INI_SYNTAX, decodeIniText, field, parseIni } from '@threat-command/formats';
import type { Vfs } from '@threat-command/formats';

const range = (prefix: string, from: number, to: number, suffix = ''): string[] => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}${suffix}`);

/** Power bar (W3DPowerDraw), general's experience bar (W3DCommandBarGenExpDraw), command button overlays, general's stars, chevrons, house-colour load bar, UnknownMap, map-preview markers, score backdrops, logos, portraits. */
export const CODE_DRAWN_IMAGES: readonly string[] = [
  'PowerPointG', 'PowerPointY', 'PowerPointR', 'PowerBarSlider',
  'GenExpBar1', 'GenExpBarTop1', 'GenExpBarBottom1',
  'Cameo_hilited', 'Cameo_push',
  'BarButtonGenStarON', 'BarButtonGenStarOFF',
  ...range('SSChevron', 1, 3, 'L'),
  'LoadingBar_Progress', ...range('LoadingBar_ProgressCenter', 0, 7),
  'UnknownMap',
  // the skirmish map preview's supply and tech markers (W3DDrawMapPreview, W3DControlBar.cpp:752-768); EA spells the second one "TecBuilding"
  'Cash', 'TecBuilding',
  'America_ScoreScreen', 'China_ScoreScreen', 'GLA_ScoreScreen', 'MutiPlayer_ScoreScreen',
  'SAFactionLogoLg_US', 'SNFactionLogoLg_China', 'SUFactionLogoLg_GLA',
  'PAAirGen', 'PALaserGen', 'PASuperwpnGen', 'PNTankGen', 'PNInfantryGen', 'PNNukeGen', 'PUThraxGen', 'PUStealth', 'PUDemolGen',
];

/** Strings code puts in combo boxes and message boxes: slot states, teams, player numbers, the general bio names, the quit menu's Exit and Restart questions (QuitMenu.cpp:516, :547-549). */
export const CODE_SET_LABELS: readonly string[] = [
  'GUI:Closed', 'GUI:EasyAI', 'GUI:MediumAI', 'GUI:HardAI', 'GUI:Random', 'GUI:NoTeam',
  ...range('Team:', 1, 4), ...range('NUMBER:', 1, 8), ...range('GUI:BioNameEntry_Pos', 0, 8),
  'GUI:QuitPopupTitle', 'GUI:QuitPopupMessage', 'GUI:RestartConfirmationTitle', 'GUI:RestartConfirmation',
];

/** `DisplayName` and `GeneralFeatures` of every PlayerTemplate of PlayerTemplate.ini. */
export async function playerTemplateLabels(vfs: Vfs): Promise<string[]> {
  const f = vfs.get('data/ini/playertemplate.ini');
  if (f === undefined) return [];
  const doc = parseIni(decodeIniText(await vfs.read('data/ini/playertemplate.ini')), f.path, ZERO_HOUR_INI_SYNTAX);
  const out = new Set<string>();
  for (const b of doc.blocks) {
    if (b.type.toLowerCase() !== 'playertemplate') continue;
    for (const k of ['DisplayName', 'GeneralFeatures']) {
      const v = field(b, k)?.values[0];
      if (v !== undefined && v !== '') out.add(v);
    }
  }
  return [...out];
}

/**
 * `GUI:<template name>` of every SpecialPower of SpecialPower.ini: the label the superweapon countdown list draws for a public-timer power (`InGameUI::drawSuperweaponTimers`
 * formats `GUI:%s` with the power template's own name, InGameUI.cpp:3647). A label the CSF lacks is dropped by `resolveLabels`.
 */
export async function specialPowerLabels(vfs: Vfs): Promise<string[]> {
  const f = vfs.get('data/ini/specialpower.ini');
  if (f === undefined) return [];
  const doc = parseIni(decodeIniText(await vfs.read('data/ini/specialpower.ini')), f.path, ZERO_HOUR_INI_SYNTAX);
  const out: string[] = [];
  for (const b of doc.blocks) if (b.type.toLowerCase() === 'specialpower' && b.args[0] !== undefined) out.push(`GUI:${b.args[0]}`);
  return out;
}
