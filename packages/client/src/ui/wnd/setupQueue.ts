// "Build queue size" on the original skirmish setup (skirmishgameoptionsmenu.wnd). The stock layout has no such control, so this adds one without leaving EA's grid: the
// row under the player list holds Game Speed (a slider our game keeps disabled and full), Starting Money (a combo) and Limit Superweapons. The speed slider and its readout are
// spare, so their place goes to a combo cloned from Starting Money, under the label "Game Speed" re-labelled. Pure: a layout in, a layout out.
import type { UiLayoutV0, UiWindowV0 } from '@threat-command/packs';

/** The roles this module adds to the layout (not in the importer's role table: the stock file has no such window). */
export const SETUP_QUEUE = { combo: 'setup.queueSize', label: 'setup.queueLabel' } as const;

const NAME = 'SkirmishGameOptionsMenu.wnd:';
const CASH_COMBO = `${NAME}ComboBoxStartingCash`;
const SPEED_SLIDER = `${NAME}SliderGameSpeed`;
const SPEED_READOUT = `${NAME}StaticTextGameSpeed`;
const SPEED_LABEL = `${NAME}StaticTextBattleHonors1`;
/** x, y, width, height in creation-resolution pixels: where the slider was, wider for "Original (9)", ending before the "Starting Money" label (x 360). */
const COMBO_RECT: [number, number, number, number] = [176, 334, 170, 24];

/** The setup layout with the Build Queue Size combo and its label added; any other layout is returned as given. */
export function withQueueControl(layout: UiLayoutV0): UiLayoutV0 {
  if (layout.id !== 'skirmishgameoptionsmenu') return layout;
  const cash = layout.windows.find((w) => w.name === CASH_COMBO);
  if (cash === undefined || layout.windows.some((w) => w.role === SETUP_QUEUE.combo)) return layout;
  const windows: UiWindowV0[] = layout.windows.map((w) => {
    if (w.name === SPEED_SLIDER || w.name === SPEED_READOUT) return { ...w, status: [...w.status.filter((s) => s !== 'enabled'), 'hidden'] };
    if (w.name === SPEED_LABEL) return { ...w, role: SETUP_QUEUE.label };
    return w;
  });
  windows.push({ ...cash, name: `${NAME}ComboBoxQueueSize`, role: SETUP_QUEUE.combo, rect: COMBO_RECT });
  return { ...layout, windows };
}
