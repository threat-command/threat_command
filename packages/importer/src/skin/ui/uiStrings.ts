// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// The strings the layouts name (`TEXT = GUI:Skirmish`, tooltips) for `zh-skin/strings/en.json`, beyond the cameo labels. Keys are lower case; a label the CSF table has no entry for
// is a literal the `.wnd` wrote as it is (`Static Text`, `NUMBER:0`), and is left out.
import type { CsfTable } from '@threat-command/formats';
import type { UiStringsV0 } from '@threat-command/packs';
import type { SkinBuildContext } from '../docs';
import { layoutNeeds } from './wnd';

/** The CSF entries for a list of labels: `strings` for the ones found, `missing` for the rest. */
export function resolveLabels(labels: readonly string[], text: CsfTable | null): { strings: UiStringsV0['strings']; missing: string[] } {
  const strings: UiStringsV0['strings'] = [];
  const missing: string[] = [];
  for (const label of labels) {
    const value = text?.get(label);
    if (value === undefined) missing.push(label);
    else strings.push({ key: label.toLowerCase(), value });
  }
  return { strings, missing };
}

/** Extra string keys (lowercase) the layouts use, resolved against the install's CSF table. */
export async function layoutStrings(ctx: SkinBuildContext): Promise<UiStringsV0['strings']> {
  const { labels } = await layoutNeeds(ctx.data.vfs, ctx.data.language);
  return resolveLabels(labels, ctx.text).strings;
}
