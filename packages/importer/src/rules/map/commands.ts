// Command button mapper (plan section 6.3, "command" row). `action` is the button's Command (NONE when absent);
// labels, art, cursors and sounds are presentation and go to the skin.
import type { CommandEntryV0, WeaponSlotNameV0 } from '@threat-command/packs';
import type { EntryCursor, Mapped, MapContext } from '../contracts';
import { restDomain } from './domains';
import { COMMAND_OPTIONS, GUI_COMMANDS, WEAPON_SLOTS } from './names';
import { Reader, engineName, flagNames } from './reader';
import type { Where } from './reader';
import { ref } from './refs';
import { scienceVector } from './sciences';
import { isNone } from './tokens';

export function mapCommand(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'command', name: cur.entry.name, file: cur.entry.source.file };
  const r = new Reader(cur, ctx, w);
  const slotToken = r.word('WeaponSlot');
  const entry: CommandEntryV0 = {
    id: `zh.${cur.entry.name}`,
    action: r.name('Command', GUI_COMMANDS, 'none'),
    object: ref('object', r.word('Object'), ctx, w, 'object'),
    upgrade: ref('upgrade', r.word('Upgrade'), ctx, w, 'upgrade'),
    specialPower: ref('specialPower', r.word('SpecialPower'), ctx, w, 'specialPower'),
    sciences: scienceVector(cur.take('Science')?.values ?? [], ctx, w, 'sciences'),
    weaponSlot: slotToken === undefined || isNone(slotToken)
      ? null
      : (engineName(WEAPON_SLOTS, slotToken, ctx, w, 'WeaponSlot') as WeaponSlotNameV0),
    options: flagNames(COMMAND_OPTIONS, cur.takeAll('Options'), [], ctx, w, 'Options'),
    unmapped: [],
  };
  const rest = cur.rest(restDomain('command'));
  entry.unmapped = rest.rules;
  return { entry, skin: rest.skin };
}
