// K2 over the shipped 2050 rules: every button of every command set gets a hotkey that no other button of its set has and that the keymap does not answer, with and without
// the WASD camera. A letter from the button's name is underlined in the name; otherwise the key is a badge. A button is keyless only when its set has more buttons than keys.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import { buildGrid } from '@threat-command/client/ui/controlBarModel';
import type { ButtonInfo, BarCell } from '@threat-command/client/ui/controlBarModel';
import { assignCardKeys } from '@threat-command/client/ui/cardKeys';
import { cellForKey, hotkeyOf } from '@threat-command/client/ui/hotkeys';
import { boundKeysOf, defaultKeymap } from '@threat-command/client/input/keymap';
import type { UiStringsV0 } from '@threat-command/packs';
import { bookDocs } from '../../src/ui/theme2050/book';
import { ICONS } from '../../src/ui/theme2050/icons';

const repo = fileURLToPath(new URL('../../../..', import.meta.url));
const rules = (kind: string): { entries: Record<string, unknown>[] } => JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules', `${kind}.json`), 'utf8')) as { entries: Record<string, unknown>[] };
const strings = JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/ui/strings/en.json'), 'utf8')) as UiStringsV0;
const commands = rules('commands').entries as { id: string; action: string; object: string | null; upgrade: string | null }[];
const objects = rules('objects').entries as { id: string; label?: string | null; buildable?: string }[];
const upgrades = rules('upgrades').entries as { id: string; label?: string | null }[];
const sets = rules('commandSets').entries as { id: string; slots: { slot: number; command: string }[] }[];
const book = new CameoBook(bookDocs({ commands, objects, upgrades }, strings, ICONS));
const byId = new Map(commands.map((c) => [c.id, c]));
/** Every key a button can take: the letters and the digits (the digits 1-9 are the control groups', so the keymap reserves them). */
const ALL_KEYS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** The bar's cells of one command set, every button active (the hotkey does not depend on that). */
function cellsOf(set: { slots: { slot: number; command: string }[] }): (BarCell | null)[] {
  const buttons = set.slots.map(({ slot, command }) => {
    const c = byId.get(command);
    if (c === undefined) throw new Error(`command set names an unknown command ${command}`);
    return { slot, command, action: c.action, object: c.object ?? null, upgrade: c.upgrade ?? null, state: 'active', cost: 100, timeSec: 5 } as unknown as ButtonInfo;
  });
  return buildGrid(buttons, book, 8);
}

describe('K2: the 2050 command-card hotkeys over the shipped rules', () => {
  for (const wasd of [true, false]) {
    it(`WASD ${wasd ? 'on' : 'off'}: every button has a unique key that no key of the keymap answers; a button is keyless only when its set has more buttons than free keys`, () => {
      const reserved = boundKeysOf(defaultKeymap('2050', wasd));
      const free = [...ALL_KEYS].filter((k) => !reserved.has(k)).length;
      expect(sets.length).toBeGreaterThan(10);
      let checked = 0;
      for (const set of sets) {
        const cells = assignCardKeys(cellsOf(set), reserved);
        const buttons = cells.filter((c) => c !== null).length;
        // every key of the set's free list is a candidate for every button, so the set is keyed up to its free-key count, no further
        const expectedKeyless = Math.max(0, buttons - free);
        const seen = new Map<string, string>();
        let setKeyless = 0;
        for (const c of cells) {
          if (c === null) continue;
          checked++;
          const key = hotkeyOf(c);
          if (key === null) { setKeyless++; continue; }
          expect(reserved.has(key), `${set.id}: ${c.command} takes reserved ${key}`).toBe(false);
          expect(seen.has(key), `${set.id}: ${key} is on ${seen.get(key)} and ${c.command}`).toBe(false);
          seen.set(key, c.command);
          if (c.label.hotkeyIndex >= 0) expect(c.label.text.charAt(c.label.hotkeyIndex).toLowerCase(), c.label.text).toBe(key);
          else expect(c.label.text.toLowerCase().includes(key), `${c.label.text} is not underlined for ${key}`).toBe(false);
          // a press answers the enabled button only (`cellForKey`): a disabled one is found by its key once it is enabled
          expect(cellForKey(cells, key), `${set.id}: ${key}`).toBe(c.enabled ? c : null);
        }
        expect(setKeyless, `${set.id}: keyless buttons`).toBe(expectedKeyless);
      }
      expect(checked).toBeGreaterThan(100);
    });
  }

  it('the HQ\'s key for the builder: pressing it finds the Argent builder button of the command centre set', () => {
    const hq = sets.find((s) => s.id === 'u2050.Set_CommandHub') ?? sets.find((s) => s.slots.some((x) => /TrainAssembler|TrainMason|TrainRigger/.test(x.command)));
    expect(hq).toBeDefined();
    const cells = assignCardKeys(cellsOf(hq!), boundKeysOf(defaultKeymap('2050', true)));
    const builder = cells.find((c) => c !== null && /Train(Assembler|Mason|Rigger)/.test(c.command));
    expect(builder).toBeDefined();
    expect(cellForKey(cells, hotkeyOf(builder!) ?? '')).toBe(builder);
  });
});
