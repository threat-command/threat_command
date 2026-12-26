import { fileURLToPath } from 'node:url';
import { loadArchetypes } from '../lib/archetypes';
import type { ArchetypeLibrary } from '../lib/archetypes';
import { loadModel } from '../lib/model';
import type { FactionModel } from '../lib/model';
import { buildAll } from '../content';
import type { Outputs } from '../content';
import { buildRules } from '../build-rules';
import type { BuiltRules } from '../build-rules';
import { buildPlans } from '../build-ai';

export const REPO = fileURLToPath(new URL('../../..', import.meta.url));

let cached: { lib: ArchetypeLibrary; models: FactionModel[]; built: BuiltRules; all: Outputs } | null = null;

/** The toolchain run once for the whole file (building takes about a second). */
export function toolchain(): NonNullable<typeof cached> {
  if (cached === null) {
    const lib = loadArchetypes();
    const models = loadModel(REPO);
    const plans = buildPlans(REPO, models, lib, ['argent', 'kiln', 'fray', 'null-directive']);
    cached = { lib, models, built: buildRules({ lib, models, plans }), all: buildAll() };
  }
  return cached;
}

export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export const entriesOf = (b: BuiltRules, kind: string): Record<string, unknown>[] => b.files[kind]!.entries;
export const objectOf = (b: BuiltRules, id: string): Record<string, any> => {
  const o = entriesOf(b, 'objects').find((e) => e['id'] === id);
  if (o === undefined) throw new Error(`no object ${id}`);
  return o as Record<string, any>;
};
