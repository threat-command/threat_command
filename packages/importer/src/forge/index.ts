// `@threat-command/importer/forge`: the Generals Forge bridge (Milestone 7, plan 10; docs/formats/forge-bridge.md). The only code that maps Forge's
// Zero Hour attribute names and contexts to engine overlay paths. The public API below is FROZEN by phase 0 (types in `types.ts`); the
// bodies are WP-C's (`map.ts`, `references.ts`, `export.ts`). Browser- and Node-safe; Forge consumes this file as the vendored bundle
// `dist/forge-bridge/gen-forge-bridge.mjs` (`scripts/build-forge-bridge.mjs`).

export type { ForgeChange, ForgeExportReport, ForgeExportResult, ForgeProfileInput, RefUse, ReferenceIndex } from './types';
export { referenceIndexFromArchive, referenceIndexFromRuleset } from './references';
export { forgeProfileToOverlay } from './export';
export { OVERLAY_SCHEMA, validateOverlay } from '@threat-command/packs';

/** The bridge API version: bumped when a type or a function signature of this file changes. */
export const BRIDGE_VERSION = '1.0.0';
/** The ruleset schema integer the mapping was written for (`gen.rules/3`); it becomes `targets.schema` (`^3`) of every exported overlay. */
export const BRIDGE_RULES_SCHEMA_MAJOR = 3;
