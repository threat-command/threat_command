// The Build Queue Size control added to the original skirmish setup layout: a combo cloned from Starting Money in the Game Speed row, the speed slider and its readout hidden.
import { describe, expect, it } from 'vitest';
import type { UiLayoutV0, UiWindowV0 } from '@threat-command/packs';
import { rolesOf } from '../../../src/ui/wnd/roles';
import { SETUP_QUEUE, withQueueControl } from '../../../src/ui/wnd/setupQueue';

const P = 'SkirmishGameOptionsMenu.wnd:';
const win = (name: string, gadget: UiWindowV0['gadget'], role: string | null, rect: [number, number, number, number], status = ['enabled']): UiWindowV0 => ({
  name: P + name, parent: 0, role, gadget, mouseTrack: false, status, rect, label: null, tooltip: null, tooltipDelayMs: null, font: null, textColors: null,
  draw: { enabled: [], disabled: [], hilite: [] }, data: gadget === 'combo' ? { kind: 'combo', editable: false, maxChars: 16, maxDisplay: 4, asciiOnly: false, lettersAndNumbers: false } : null, headerTemplate: null,
});
const layout = (id = 'skirmishgameoptionsmenu'): UiLayoutV0 => ({
  schema: 'gen.ui-layout/0', id, creationRes: [800, 600],
  windows: [
    { ...win('SkirmishGameOptionsMenuParent', 'user', 'setup', [0, 0, 800, 600]), parent: null },
    win('SliderGameSpeed', 'slider', 'setup.gameSpeed', [176, 344, 90, 27]),
    win('StaticTextGameSpeed', 'text', null, [283, 338, 32, 21]),
    win('StaticTextBattleHonors1', 'text', null, [42, 336, 135, 24]),
    win('ComboBoxStartingCash', 'combo', 'setup.startingCash', [453, 334, 104, 24]),
  ],
});

describe('withQueueControl', () => {
  it('adds one combo with its own role, left of the Starting Money label (x 360), in the Game Speed row, and keeps the cash combo', () => {
    const out = withQueueControl(layout());
    const combo = out.windows.find((w) => w.role === SETUP_QUEUE.combo) as UiWindowV0;
    expect(combo).toMatchObject({ name: `${P}ComboBoxQueueSize`, gadget: 'combo', parent: 0 });
    expect(combo.rect[0] + combo.rect[2]).toBeLessThanOrEqual(360);
    expect(combo.rect[1]).toBe(334);
    expect(out.windows.filter((w) => w.role === 'setup.startingCash')).toHaveLength(1);
    expect(out.windows).toHaveLength(layout().windows.length + 1);
    expect(rolesOf(out).has(SETUP_QUEUE.combo)).toBe(true);
  });

  it('hides the spare speed slider and its readout, and gives the "Game Speed" label a role so the screen can re-label it', () => {
    const out = withQueueControl(layout());
    const by = (n: string): UiWindowV0 => out.windows.find((w) => w.name === P + n) as UiWindowV0;
    expect(by('SliderGameSpeed').status).toContain('hidden');
    expect(by('StaticTextGameSpeed').status).toContain('hidden');
    expect(by('StaticTextBattleHonors1').role).toBe(SETUP_QUEUE.label);
    expect(by('ComboBoxStartingCash').status).not.toContain('hidden');
  });

  it('leaves every other layout alone, does not mutate its input and does not add the control twice', () => {
    const other = layout('mainmenu');
    expect(withQueueControl(other)).toBe(other);
    const before = JSON.stringify(layout());
    const once = withQueueControl(layout());
    expect(JSON.stringify(layout())).toBe(before);
    expect(withQueueControl(once)).toBe(once);
  });

  it('a layout without the Starting Money combo is returned as it is (an older pack)', () => {
    const l = layout();
    const bare = { ...l, windows: l.windows.filter((w) => !w.name.endsWith('ComboBoxStartingCash')) };
    expect(withQueueControl(bare)).toBe(bare);
  });
});
