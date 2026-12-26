// Owner: WP-B. Reads a visual-states document of either version: `gen.visual-states/1` as it is, `gen.visual-states/0` upgraded with the no-effect defaults (`upgradeVisualStatesV0`), so an
// old pack still loads and everything downstream (the skin, the object layer, the viewer) sees v1.
import { formatIssues, upgradeVisualStatesV0, validateVisualStates, validateVisualStatesV1 } from '@threat-command/packs';
import type { VisualStatesV1 } from '@threat-command/packs';

export function parseVisualStates(parsed: unknown, what: string): VisualStatesV1 {
  const schema = (parsed as { schema?: unknown } | null)?.schema;
  if (schema === 'gen.visual-states/1') {
    const r = validateVisualStatesV1(parsed);
    if (!r.ok || r.value === undefined) throw new Error(`invalid visual states for ${what}:\n${formatIssues(r.errors)}`);
    return r.value;
  }
  const r0 = validateVisualStates(parsed);
  if (!r0.ok || r0.value === undefined) throw new Error(`invalid visual states for ${what}:\n${formatIssues(r0.errors)}`);
  return upgradeVisualStatesV0(r0.value);
}
