// `npm run inventory`: the importer's inventory over the Zero Hour install named by GEN_ZH_DATA (stock profile, written to docs/plans).
// A script, not an inline `"$GEN_ZH_DATA"` in package.json, because cmd.exe does not expand that and passed the literal text through.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The argv for the importer CLI, or throws when `GEN_ZH_DATA` is unset. Extra arguments (`npm run inventory -- --foo`) are appended. */
export function inventoryArgs(env, extra = []) {
  const data = env.GEN_ZH_DATA;
  if (data === undefined || data === '') throw new Error('GEN_ZH_DATA is not set (the Zero Hour install folder)');
  return ['--import', 'tsx', 'packages/importer/src/cli.ts', 'inventory', '--data', data, '--profile', 'stock', '--out', 'docs/plans', ...extra];
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const r = spawnSync(process.execPath, inventoryArgs(process.env, process.argv.slice(2)), { stdio: 'inherit' });
    process.exitCode = r.status ?? 1;
  } catch (e) {
    console.error(`inventory: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 2;
  }
}
