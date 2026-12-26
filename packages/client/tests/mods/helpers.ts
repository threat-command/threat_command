// Shared fixtures of the mod tests: the sim's synthetic `fixture:skirmish` ruleset (ids `fx.*`, hand-written values, no game data) and the committed 2050 pack.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { OverlayPatchV1, OverlayV1, RulesDocs } from '@threat-command/packs';
import { rulesetFromFiles, rulesetInputToDocs } from '@threat-command/sim';
import { skirmishRuleset } from '../../../sim/tests/fixtures/skirmish';
import { loadU2050Files } from '../../../sim/tests/fixtures/u2050';
import { workspaceOf } from '../../src/mods';
import type { ModState } from '../../src/mods';
import { emptyModState } from '../../src/mods';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));

export const SKIRMISH_PACK = 'fixture:skirmish';
export const U2050_PACK = 'u2050-rules';

/** The skirmish fixture as `RulesDocs` (what `applyOverlays` and the grid read), schema gen.rules/6. */
export const skirmishDocs = (): RulesDocs => rulesetInputToDocs(skirmishRuleset());
export const skirmishWs = () => workspaceOf(skirmishDocs());

/** The committed 2050 pack, through the same adapters the mod page uses (`rulesetFromFiles` -> `rulesetInputToDocs`). */
export const u2050Docs = (): RulesDocs => rulesetInputToDocs(rulesetFromFiles(loadU2050Files() as never));
export const u2050Ws = () => workspaceOf(u2050Docs());
/** The 2050 skirmish roster (`content/rosters/u2050-skirmish.json`). */
export const u2050Roster = (): string[] => (JSON.parse(readFileSync(`${REPO}content/rosters/u2050-skirmish.json`, 'utf8')) as { objects: string[] }).objects;

export const blank = (pack = SKIRMISH_PACK, id = 'test-mod'): OverlayV1 => ({
  schema: 'gen.overlay/1', id, label: 'Test mod', targets: { pack, schema: pack === U2050_PACK ? '^6' : '^3' }, source: { tool: 'mod-app', ref: null, exportedAt: '2026-10-23T12:00:00Z' }, patches: [],
});
export const withPatches = (patches: OverlayPatchV1[], pack = SKIRMISH_PACK, id = 'test-mod'): OverlayV1 => ({ ...blank(pack, id), patches });

export const NOW = '2026-10-23T12:00:00Z';

/** A state with one active profile. */
export function stateWith(overlay: OverlayV1, game = 'skirmish'): ModState {
  return { ...emptyModState(game), profiles: [{ overlay, updatedAt: NOW }], active: overlay.id };
}

/** A deep copy of docs with one object's cost changed (a base other than the fixture's). */
export function withCost(docs: RulesDocs, id: string, money: number): RulesDocs {
  const copy = structuredClone(docs) as Record<string, { schema: string; entries: Record<string, any>[] }>;
  (copy.objects as { entries: Record<string, any>[] }).entries.find((e) => e.id === id)!.cost.money = money;
  return copy;
}
