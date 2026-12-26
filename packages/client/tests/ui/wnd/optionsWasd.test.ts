// The WASD camera checkbox added to the original Options menu, so that Alternate Mouse Setup keeps its own.
import { describe, expect, it } from 'vitest';
import type { UiLayoutV0, UiWindowV0 } from '@threat-command/packs';
import { OPTIONS, rolesOf } from '../../../src/ui/wnd/roles';
import { OPTIONS_WASD, withWasdControl } from '../../../src/ui/wnd/optionsWasd';

const P = 'OptionsMenu.wnd:';
const check = (name: string, role: string | null, rect: [number, number, number, number]): UiWindowV0 => ({
  name: P + name, parent: 32, role, gadget: 'checkbox', mouseTrack: true, status: ['enabled', 'image', 'border'], rect, label: `GUI:${name}`, tooltip: `TOOLTIP:${name}`, tooltipDelayMs: null, font: null,
  textColors: null, draw: { enabled: [], disabled: [], hilite: [] }, data: null, headerTemplate: null,
});
const layout = (id = 'optionsmenu'): UiLayoutV0 => ({
  schema: 'gen.ui-layout/0', id, creationRes: [800, 600],
  windows: [
    check('CheckAlternateMouse', OPTIONS.alternateMouse, [160, 302, 192, 24]),
    check('CheckDoubleClickAttackMove', OPTIONS.doubleClickGuard, [387, 302, 246, 24]),
    check('Retaliation', OPTIONS.retaliation, [160, 326, 192, 24]),
  ],
});

describe('withWasdControl', () => {
  it('adds one checkbox of its own under Double Click Guard, in the row of Retaliation, and leaves Alternate Mouse Setup alone', () => {
    const out = withWasdControl(layout());
    const box = out.windows.find((w) => w.role === OPTIONS_WASD.checkbox) as UiWindowV0;
    expect(box).toMatchObject({ name: `${P}CheckWasdCamera`, gadget: 'checkbox', parent: 32, rect: [387, 326, 246, 24], label: null });
    expect(out.windows).toHaveLength(layout().windows.length + 1);
    expect(out.windows.find((w) => w.name === `${P}CheckAlternateMouse`)).toEqual(layout().windows[0]);
    expect(out.windows.find((w) => w.role === OPTIONS.alternateMouse)?.label).toBe('GUI:CheckAlternateMouse');
    expect(rolesOf(out).has(OPTIONS_WASD.checkbox)).toBe(true);
  });

  it('the new box does not overlap another checkbox of the block', () => {
    const out = withWasdControl(layout());
    const boxes = out.windows.map((w) => w.rect);
    const overlap = (a: readonly number[], b: readonly number[]): boolean => a[0]! < b[0]! + b[2]! && b[0]! < a[0]! + a[2]! && a[1]! < b[1]! + b[3]! && b[1]! < a[1]! + a[3]!;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i]!, boxes[j]!)).toBe(false);
  });

  it('is idempotent, and leaves any other layout (or an options layout without Retaliation) as given', () => {
    const once = withWasdControl(layout());
    expect(withWasdControl(once)).toBe(once);
    const other = layout('skirmishgameoptionsmenu');
    expect(withWasdControl(other)).toBe(other);
    const bare: UiLayoutV0 = { ...layout(), windows: [] };
    expect(withWasdControl(bare)).toBe(bare);
  });
});
