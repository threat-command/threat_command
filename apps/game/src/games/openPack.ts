// Dev server only (`?openmap=1`, docs/plans/base-shield.md "Running the open map"): the 2050 ruleset with the open map and Base Stealth, read from the dev server's `/__gen/open-pack/` route
// (apps/game/vite.config.ts, built by `npm run content -- open-pack`) instead of the bundled files. Imported only behind `import.meta.env.DEV`, so a production build holds none of it.
import type { PackSource } from '@threat-command/packs';

/** A `UrlMapPackSource` (passed in, so this file stays free of the placeholder module) over the same file names as the bundled pack, each read from the open-pack route. */
export function openPackSource(make: new (files: Record<string, () => Promise<string>>) => PackSource, keys: readonly string[]): PackSource {
  const files: Record<string, () => Promise<string>> = {};
  for (const k of keys) if (k.endsWith('.json')) files[k] = async () => `/__gen/open-pack/${k}`;
  return new make(files);
}
