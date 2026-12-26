// The eight player colours as the 2050 game draws them (2050 review step 6, K7): the standard set, or the colour-vision-safe one picked in Options → Colours. Index for index
// with `PLAYER_COLORS`, so a slot's colour (its index, as the setup, the sim and the saves keep it) is the same colour in either; only how it looks changes.
import { hexRgb01, playerPalette } from '@threat-command/client/ui/colorVision';
import { loadColorOptions } from '../../settings';

export const shownColors = (): readonly { name: string; hex: string }[] => playerPalette(loadColorOptions('2050').palette);

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** WCAG relative luminance of '#rrggbb'. */
const luminance = (hex: string): number => { const [r, g, b] = hexRgb01(hex).map(linear) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** WCAG contrast ratio of two '#rrggbb' colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
/** The colour of a label on a player colour (the setup's start marks): black or white, whichever reads better; at least 4.5:1 on all sixteen player colours. */
export const inkOn = (hex: string): string => (contrast(hex, '#000000') >= contrast(hex, '#ffffff') ? '#000000' : '#ffffff');
