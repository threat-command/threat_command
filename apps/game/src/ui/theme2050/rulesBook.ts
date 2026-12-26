// The 2050 bar's cameo book for a built ruleset: its commands, with Fray's field orders (Tow, Set down, the kits), which are in no command set and take their cameos from the units
// that carry them (fieldOrders.ts), its objects and its upgrades, drawn with the icon index's pictures (book.ts `bookDocs`). The shell's game and a scenario watched in the page
// (`?game=2050&scenario=`, shell.ts `themedArtOf`) both wear it.
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import { fieldCommands } from '@threat-command/client/ui/fieldOrders';
import type { UiStringsV0 } from '@threat-command/packs';
import { bookDocs } from './book';
import type { RulesSlice } from './book';

/** The part of a built ruleset (`buildRules()`) the book reads. */
function rulesSliceOf(rules: Readonly<Record<string, { entries?: readonly unknown[] } | undefined>>): RulesSlice {
  const objects = (rules['objects']?.entries ?? []) as { id: string; label?: string | null; components?: { type: string; config?: unknown }[] }[];
  return {
    commands: [...(rules['commands']?.entries ?? []) as RulesSlice['commands'], ...fieldCommands(objects)],
    objects,
    upgrades: (rules['upgrades']?.entries ?? []) as RulesSlice['upgrades'],
  };
}

/** The book of a built ruleset, its strings (`ui/strings/en.json`) and the icon index (ruleset id to `<faction>/<slug>`). */
export function rulesBook(rules: Readonly<Record<string, { entries?: readonly unknown[] } | undefined>>, strings: UiStringsV0, icons: Readonly<Record<string, string>>): CameoBook {
  return new CameoBook(bookDocs(rulesSliceOf(rules), strings, icons));
}
