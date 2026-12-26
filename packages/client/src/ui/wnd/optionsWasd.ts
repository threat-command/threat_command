// "WASD camera" on the original Options menu (optionsmenu.wnd). The stock layout has no spare checkbox, so the first version of the option borrowed the one EA keeps for Alternate Mouse
// Setup; that box is the Alternate Mouse option again, and this adds a checkbox of its own: a copy of the Retaliation box, in the empty place under Double Click Guard (the Scroll Options
// block is two columns of two: Alternate Mouse / Double Click Guard, and Retaliation / this). Pure: a layout in, a layout out.
import type { UiLayoutV0, UiWindowV0 } from '@threat-command/packs';

/** The role this module adds to the layout (not in the importer's role table: the stock file has no such window). */
export const OPTIONS_WASD = { checkbox: 'options.wasdCamera' } as const;

const RETALIATION = 'OptionsMenu.wnd:Retaliation';
const NAME = 'OptionsMenu.wnd:CheckWasdCamera';
/** x, y, width, height in creation-resolution pixels: the column of Double Click Guard (x 387, 246 wide), the row of Retaliation (y 326). */
const RECT: [number, number, number, number] = [387, 326, 246, 24];

/** The Options layout with the WASD camera checkbox added; any other layout (or one that already has it) is returned as given. */
export function withWasdControl(layout: UiLayoutV0): UiLayoutV0 {
  if (layout.id !== 'optionsmenu') return layout;
  const retaliation = layout.windows.find((w) => w.name === RETALIATION);
  if (retaliation === undefined || layout.windows.some((w) => w.role === OPTIONS_WASD.checkbox)) return layout;
  const box: UiWindowV0 = { ...retaliation, name: NAME, role: OPTIONS_WASD.checkbox, rect: RECT, label: null, tooltip: null };
  return { ...layout, windows: [...layout.windows, box] };
}
