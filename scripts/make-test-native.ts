// Builds the engine-native test game's packs (docs/plans/two-paths.md TP3 gate): the sim's `fixture:skirmish` ruleset and map, re-namespaced from `fx.` to `tn.` and written as the
// files of a real game: `content/packs/tn-rules/rules/*.json` at gen.rules/6, `content/packs/tn-maps/{maps.json,sim-maps/*.json}`, and the scenario that plays it
// (`packages/sim/scenarios/native/tn-skirmish-ai.json`, hashes re-recorded with `npm run scenario -- ... --record`). Nothing here comes from Zero Hour: the source is the synthetic fixture.
//   npm run make:test-native
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rulesetInputToDocs } from '@threat-command/sim';
import { skirmishRuleset } from '../packages/sim/tests/fixtures/skirmishEngine';
import { completeRulesFile } from '../tools/content/lib/completeRules';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NS = 'tn';

/** Every string that starts `fx.` becomes `tn.`, and one that starts `fxb.` (the fixture's second namespace, which reuses some names) becomes `tn.B_`; nothing else changes. */
export function rename<T>(v: T): T {
  if (typeof v === 'string') return v.replace(/^fx\./, `${NS}.`).replace(/^fxb\./, `${NS}.B_`) as T;
  if (Array.isArray(v)) return v.map(rename) as T;
  if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rename(x)])) as T;
  return v;
}

const write = (rel: string, doc: unknown): void => {
  const path = join(ROOT, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(doc, null, 2) + '\n');
};

const docs = rulesetInputToDocs(rename(skirmishRuleset()));
const planned = new Set(((docs['skirmishAi']?.entries ?? []) as { id: string }[]).map((p) => p.id));
for (const [kind, doc] of Object.entries(docs)) {
  write(`content/packs/tn-rules/rules/${kind}.json`, completeRulesFile(kind, doc.entries as { id: string }[], planned));
}

// the sim map the scenario of the AI determinism test embeds, as a map of the maps pack
const scenario = JSON.parse(readFileSync(join(ROOT, 'packages/sim/scenarios/synthetic/determinism-m6.json'), 'utf8')) as { map: { simMap: { id: string; schema: string } } };
const simMap = rename(scenario.map.simMap);
write('content/packs/tn-maps/sim-maps/skirmish.json', { ...simMap, id: `${NS}.skirmish` });
write('content/packs/tn-maps/maps.json', {
  schema: 'gen.maps/0',
  maps: [{ id: `${NS}.skirmish`, label: 'Skirmish', path: 'sim-maps/skirmish.json', official: false, skirmish: true, players: 2, size: [1200, 1200] }],
});

// the scenario that plays the game: two skirmish AIs for ten minutes, the determinism scenario of the fixture re-namespaced. Its hashes are recorded by `--record` (see the header).
const source = JSON.parse(readFileSync(join(ROOT, 'packages/sim/scenarios/synthetic/determinism-m6.json'), 'utf8')) as Record<string, unknown>;
const { hashes: _fixtureHashes, ...rest } = rename(source) as Record<string, unknown>;
// regenerating keeps the recorded hashes; when the ruleset changes, record them again: npm run scenario -- packages/sim/scenarios/native --packs content/packs --record
const scenarioPath = join(ROOT, 'packages/sim/scenarios/native/tn-skirmish-ai.json');
const recorded = existsSync(scenarioPath) ? (JSON.parse(readFileSync(scenarioPath, 'utf8')) as { hashes?: unknown }).hashes : undefined;
write('packages/sim/scenarios/native/tn-skirmish-ai.json', {
  ...rest,
  id: 'native.tn-skirmish-ai',
  description: 'The engine-native test game (content/games/test-native.json, packs tn-rules and tn-maps): two skirmish AIs for ten minutes on a ruleset that is not Zero Hour and not 2050. The TP3 gate: the AI plays, and the same scenario run twice, or replayed from its command log, gives the same hashes.',
  ruleset: { pack: 'tn-rules', schema: '^6' },
  // beyond "the AI activated a team": the match is a real one (a run produced 84 units, 81 objects destroyed, 1,726 shots)
  expect: [
    ...((rest.expect as unknown[]) ?? []),
    { check: 'event', type: 'constructionCompleted', min: 5 }, { check: 'event', type: 'unitProduced', min: 20 }, { check: 'event', type: 'supplyDelivered', min: 10 },
    { check: 'event', type: 'weaponFired', min: 100 }, { check: 'event', type: 'objectDestroyed', min: 10 },
  ],
  ...(recorded === undefined ? {} : { hashes: recorded }),
});
console.log(`wrote ${Object.keys(docs).length} rules files, the map and the scenario`);
