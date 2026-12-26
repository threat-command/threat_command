import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
// @ts-expect-error plain .mjs module, no types
import { TEST_INCLUDE, loadSets } from "./scripts/lib/testSets.mjs";

// TC_TEST_SET (set by `npm test` and `npm run test:gate`, see scripts/test-full.mjs) narrows the run to the fast files or the gate files named by
// tests/slow-tests.txt. Unset, which is what `npx vitest run [path]` gets, every test file runs.
const set = process.env.TC_TEST_SET;
if (set !== undefined && set !== "" && set !== "all" && set !== "fast" && set !== "gate") throw new Error(`TC_TEST_SET must be fast, gate or all, not "${set}"`);
const include: string[] = set === "fast" || set === "gate" ? loadSets(fileURLToPath(new URL(".", import.meta.url)))[set] : TEST_INCLUDE;

export default defineConfig({
  // the game's load-cache version comes from a Vite plugin at run time; tests get a fixed stand-in
  resolve: { alias: { "virtual:gen-importer-build": fileURLToPath(new URL("./apps/game/tests/importerBuildStub.ts", import.meta.url)), "virtual:gen-sim-version": fileURLToPath(new URL("./apps/game/tests/simVersionStub.ts", import.meta.url)) } },
  test: {
    // The real engine (pathfinder, physics, combat) runs the 200-unit stress scenario in about 7 s.
    testTimeout: 60_000,
    include,
  },
});
