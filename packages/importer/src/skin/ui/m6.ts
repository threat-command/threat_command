// Skin UI additions of Milestone 6 (plan 7.3 item 6): the veterancy chevron images and the skirmish setup choices.
//
//   - `SCVeter1`, `SCVeter2`, `SCVeter3` are the images `Drawable::drawVeterancy` draws over a promoted unit (Drawable.cpp:279-281); they are mapped images like the
//     cameos, so the UI step adds their names to the images it keeps (`images.json`) and the client looks them up by name;
//   - `zh-skin/ui/multiplayer.json`: the player colours (`MultiplayerColor`), the starting money choices and the `MultiplayerSettings` flags of Multiplayer.ini.
import { decodeIniText, parseIni } from '@threat-command/formats';
import type { IniBlock, Vfs } from '@threat-command/formats';
import { field } from '@threat-command/formats';
import { formatIssues, validateUiMultiplayer } from '@threat-command/packs';
import type { UiMultiplayerV0 } from '@threat-command/packs';

/** Mapped image names the client draws that no cameo names. */
export const M6_IMAGE_NAMES: readonly string[] = ['SCVeter1', 'SCVeter2', 'SCVeter3'];

export const UI_MULTIPLAYER_PATH = 'ui/multiplayer.json';

const yes = (s: string | undefined, def: boolean): boolean => (s === undefined ? def : /^(yes|true|1)$/i.test(s));
const int = (s: string | undefined, def: number): number => {
  const v = Number.parseInt(s ?? '', 10);
  return Number.isFinite(v) ? v : def;
};

/** `R:221 G:226 B:13` to channels; a missing channel is 0. */
function rgbOf(values: readonly string[] | undefined): [number, number, number] {
  const ch: Record<string, number> = {};
  for (const v of values ?? []) {
    const m = /^([RGB]):(\d+)$/i.exec(v);
    if (m) ch[m[1]!.toUpperCase()] = Math.min(255, Number(m[2]));
  }
  return [ch.R ?? 0, ch.G ?? 0, ch.B ?? 0];
}

/** Multiplayer.ini to `multiplayer.json`; null when the install has no such file. */
export async function buildMultiplayer(vfs: Vfs): Promise<{ doc: UiMultiplayerV0; tooltips: string[] } | null> {
  const f = vfs.get('data/ini/multiplayer.ini');
  if (f === undefined) return null;
  const doc = parseIni(decodeIniText(await vfs.read('data/ini/multiplayer.ini')), f.path);
  const named = (type: string): IniBlock[] => doc.blocks.filter((b) => b.type.toLowerCase() === type.toLowerCase());
  const colors = named('MultiplayerColor').map((b) => {
    const rgb = rgbOf(field(b, 'RGBColor')?.values);
    return { id: b.args[0] ?? '', rgb, nightRgb: field(b, 'RGBNightColor') ? rgbOf(field(b, 'RGBNightColor')?.values) : rgb, tooltip: field(b, 'TooltipName')?.values[0] ?? '' };
  });
  const startingMoney = named('MultiplayerStartingMoneyChoice').map((b) => ({ value: int(field(b, 'Value')?.values[0], 0), default: yes(field(b, 'Default')?.values[0], false) }));
  const s = named('MultiplayerSettings')[0];
  const settings = {
    startCountdownSeconds: int(s && field(s, 'StartCountdownTimer')?.values[0], 5),
    maxBeaconsPerPlayer: int(s && field(s, 'MaxBeaconsPerPlayer')?.values[0], 3),
    useShroud: yes(s && field(s, 'UseShroud')?.values[0], false),
    showRandomPlayerTemplate: yes(s && field(s, 'ShowRandomPlayerTemplate')?.values[0], true),
    showRandomStartPos: yes(s && field(s, 'ShowRandomStartPos')?.values[0], true),
    showRandomColor: yes(s && field(s, 'ShowRandomColor')?.values[0], true),
  };
  const out: UiMultiplayerV0 = { schema: 'gen.ui-multiplayer/0', colors, startingMoney, settings };
  const check = validateUiMultiplayer(out);
  if (!check.ok) throw new Error(`zh-skin/${UI_MULTIPLAYER_PATH} is invalid:\n${formatIssues(check.errors)}`);
  return { doc: out, tooltips: colors.map((c) => c.tooltip).filter((t) => t !== '') };
}
