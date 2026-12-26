// Command set mapper (plan section 6.3, "commandSet" row). EA's table accepts the keys "1" to "18"; each names a
// command button. `slot` is that key's number as written (1-based).
import type { CommandSetEntryV0 } from '@threat-command/packs';
import type { EntryCursor, Mapped, MapContext } from '../contracts';
import { restDomain } from './domains';
import type { Where } from './reader';
import { ref } from './refs';

const SLOT_COUNT = 18;

export function mapCommandSet(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'commandSet', name: cur.entry.name, file: cur.entry.source.file };
  const slots: CommandSetEntryV0['slots'] = [];
  for (let slot = 1; slot <= SLOT_COUNT; slot++) {
    const f = cur.take(String(slot));
    if (!f) continue;
    const command = ref('command', f.values[0], ctx, w, 'slots.command');
    if (command !== null) slots.push({ slot, command });
  }
  const entry: CommandSetEntryV0 = { id: `zh.${cur.entry.name}`, slots, unmapped: [] };
  const rest = cur.rest(restDomain('commandSet'));
  entry.unmapped = rest.rules;
  return { entry, skin: rest.skin };
}
