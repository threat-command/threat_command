// The countdown list names a power by `GUI:<SpecialPower template name>` (InGameUI::drawSuperweaponTimers), so the skin strings must carry those labels.
import type { Vfs } from '@threat-command/formats';
import { describe, expect, it } from 'vitest';
import { specialPowerLabels } from '../../src/skin/ui/codeDrawn';

const ini = `SpecialPower SuperweaponNapalmStrike
  Enum = SPECIAL_NAPALM_STRIKE
  PublicTimer = Yes
End

SpecialPower Nuke_SuperweaponNeutronMissile
  PublicTimer = Yes
End
`;
const vfs = (text: string | null): Vfs => ({
  get: (p: string) => (text !== null && p === 'data/ini/specialpower.ini' ? { path: 'Data\\INI\\SpecialPower.ini' } : undefined),
  read: async () => new TextEncoder().encode(text ?? ''),
} as unknown as Vfs);

describe('specialPowerLabels', () => {
  it('one GUI label per SpecialPower block, named by the template', async () => {
    expect(await specialPowerLabels(vfs(ini))).toEqual(['GUI:SuperweaponNapalmStrike', 'GUI:Nuke_SuperweaponNeutronMissile']);
  });

  it('an install without SpecialPower.ini has none', async () => {
    expect(await specialPowerLabels(vfs(null))).toEqual([]);
  });
});
