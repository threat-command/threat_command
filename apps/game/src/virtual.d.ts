// The importer-build hash the load cache keys on (packages/client/src/dev/importerBuildPlugin.ts).
/** The build id the issue reporter stamps on a report: the commit of the checkout the bundle was built from (apps/game/vite.config.ts `define`). Undefined under Vitest. */
declare const __GEN_BUILD__: { id: string; gitSha: string | null; dirty: boolean | null; builtAt: string } | undefined;

declare module 'virtual:gen-importer-build' {
  const hash: string;
  export default hash;
}

// The sim build a save's full-state checkpoint belongs to (packages/client/src/dev/simVersionPlugin.ts, save/load stage 2).
declare module 'virtual:gen-sim-version' {
  const hash: string;
  export default hash;
}
