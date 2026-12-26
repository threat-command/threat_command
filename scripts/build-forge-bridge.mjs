#!/usr/bin/env node
// Builds the Generals Forge bridge bundle (Milestone 7, plan 10.1; docs/formats/forge-bridge.md).
//
//   node scripts/build-forge-bridge.mjs            writes dist/forge-bridge/
//   node scripts/build-forge-bridge.mjs --check    builds twice into a temp dir and verifies (writes nothing under dist/)
//   node scripts/build-forge-bridge.mjs --out <dir> writes there instead of dist/forge-bridge
//
// Output (Forge commits it under vendor/gen-forge-bridge/):
//   gen-forge-bridge.mjs     one self-contained ES module: `@threat-command/importer/forge` with `@threat-command/packs` bundled in (Vite library mode,
//                            the pinned Vite of this repo; no new dependency)
//   gen-forge-bridge.d.ts    entry of the declarations; the rest is under types/ with `@threat-command/*` rewritten to relative paths, pruned to
//                            the files the public API reaches (tsc emits one per source file of the program; a consumer needs ~25)
//   VERSION.json             { bridgeVersion, engineCommit, sha256 (of the .mjs), overlaySchema, rulesSchemaMajor }
//
// --check verifies: the bundle is reproducible (two builds, same sha256); it loads and exports the frozen API; the declarations are
// self-contained (a consumer outside the repo type-checks against them with no `@threat-command/*` resolution); the bundle WORKS (a smoke run:
// it exports a profile to an overlay and rejects bytes that are not an archive); VERSION.json agrees with the bundle; and, if the
// default output directory exists, that it is not stale.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'packages/importer/src/forge/index.ts');
const BUNDLE = 'gen-forge-bridge.mjs';
const API = ['BRIDGE_RULES_SCHEMA_MAJOR', 'BRIDGE_VERSION', 'OVERLAY_SCHEMA', 'forgeProfileToOverlay', 'referenceIndexFromArchive', 'referenceIndexFromRuleset', 'validateOverlay'];

const args = process.argv.slice(2);
const check = args.includes('--check');
const outFlag = args.indexOf('--out');
const defaultOut = join(root, 'dist/forge-bridge');
const outDir = outFlag >= 0 ? resolve(args[outFlag + 1] ?? '') : defaultOut;
if (outFlag >= 0 && args[outFlag + 1] === undefined) { console.error('usage: build-forge-bridge.mjs [--check] [--out <dir>]'); process.exit(2); }

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const fail = (message) => { console.error(`forge-bridge: FAIL ${message}`); process.exit(1); };

async function buildBundle(dir) {
  await build({
    root,
    configFile: false,
    logLevel: 'error',
    build: {
      lib: { entry, formats: ['es'], fileName: () => BUNDLE },
      outDir: dir,
      emptyOutDir: true,
      minify: false,
      sourcemap: false,
      target: 'es2023',
    },
  });
}

/** Declarations for the entry and everything it imports, with `@threat-command/packs` rewritten to the emitted copy so the tree stands alone. */
function buildDeclarations(dir) {
  const types = join(dir, 'types');
  const scratch = mkdtempSync(join(tmpdir(), 'forge-bridge-tsc-'));
  const tsconfig = join(scratch, 'tsconfig.json');
  writeFileSync(tsconfig, JSON.stringify({
    extends: join(root, 'tsconfig.base.json'),
    compilerOptions: {
      composite: false, incremental: false, declaration: true, emitDeclarationOnly: true, sourceMap: false, noEmit: false,
      rootDir: join(root, 'packages'), outDir: types, lib: ['ES2023'], types: [], rewriteRelativeImportExtensions: true, skipLibCheck: true,
      // map the workspace packages to their sources so tsc treats them as part of the program (through node_modules they count as external and are not emitted)
      paths: { '@threat-command/packs': [join(root, 'packages/packs/src/index.ts')], '@threat-command/packs/sim': [join(root, 'packages/packs/src/sim.ts')] },
    },
    files: [entry],
  }));
  try {
    execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', tsconfig], { cwd: root, stdio: 'pipe' });
  } catch (e) {
    fail(`declaration emit failed:\n${e.stdout?.toString() ?? ''}${e.stderr?.toString() ?? ''}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const targets = { '@threat-command/packs': join(types, 'packs/src/index.js'), '@threat-command/packs/sim': join(types, 'packs/src/sim.js') };
  for (const file of walk(types).filter((f) => f.endsWith('.d.ts'))) {
    let text = readFileSync(file, 'utf8');
    for (const [spec, target] of Object.entries(targets)) {
      let rel = relative(dirname(file), target).split(sep).join('/');
      if (!rel.startsWith('.')) rel = `./${rel}`;
      text = text.replaceAll(`'${spec}'`, `'${rel}'`).replaceAll(`"${spec}"`, `"${rel}"`);
    }
    writeFileSync(file, text);
  }
  pruneDeclarations(dir);
  const entryExport = "export * from './types/importer/src/forge/index.js';\n";
  writeFileSync(join(dir, 'gen-forge-bridge.d.ts'), entryExport);
  // a consumer that imports the bundle by its real name (`gen-forge-bridge.mjs`) finds its types here
  writeFileSync(join(dir, 'gen-forge-bridge.d.mts'), entryExport);
}

/**
 * tsc emits a declaration for every file of the program, and the bridge's implementation imports the engine's whole rules import
 * (`@threat-command/formats`, `@threat-command/importer/rules`). A consumer needs only what the public API's declarations reach, so everything the entry's
 * declarations do not import (transitively, by relative path) is deleted. A reachable declaration that was not emitted fails the build.
 */
function pruneDeclarations(dir) {
  const types = join(dir, 'types');
  const entryDts = join(types, 'importer/src/forge/index.d.ts');
  const reachable = new Set();
  const queue = [entryDts];
  const specifier = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\1/g;
  while (queue.length > 0) {
    const file = queue.pop();
    if (reachable.has(file)) continue;
    if (!existsSync(file)) fail(`a declaration the API reaches was not emitted: ${relative(dir, file)}`);
    reachable.add(file);
    for (const m of readFileSync(file, 'utf8').matchAll(specifier)) {
      // the specifier may or may not carry an extension (`./x`, `./x.js`, `./x.ts`) or name a directory
      const base = resolve(dirname(file), m[2]).replace(/\.(?:js|ts)$/, '');
      const found = [`${base}.d.ts`, join(base, 'index.d.ts')].find((candidate) => existsSync(candidate));
      if (found === undefined) fail(`a declaration the API reaches was not emitted: ${relative(dir, base)} (imported by ${relative(dir, file)})`);
      queue.push(found);
    }
  }
  for (const file of walk(types)) if (file.endsWith('.d.ts') && !reachable.has(file)) rmSync(file);
  const removeEmpty = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) removeEmpty(join(d, e.name));
    if (d !== types && readdirSync(d).length === 0) rmSync(d, { recursive: true });
  };
  removeEmpty(types);
}

function engineCommit() {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'unknown'; }
}

async function loadApi(dir) {
  const mod = await import(`${pathToFileURL(join(dir, BUNDLE)).href}?${Date.now()}`);
  const missing = API.filter((name) => !(name in mod));
  if (missing.length > 0) fail(`the bundle does not export ${missing.join(', ')}`);
  return mod;
}

async function produce(dir) {
  await buildBundle(dir);
  buildDeclarations(dir);
  const mod = await loadApi(dir);
  const version = {
    bridgeVersion: mod.BRIDGE_VERSION,
    engineCommit: engineCommit(),
    sha256: sha256(join(dir, BUNDLE)),
    overlaySchema: mod.OVERLAY_SCHEMA,
    rulesSchemaMajor: mod.BRIDGE_RULES_SCHEMA_MAJOR,
  };
  writeFileSync(join(dir, 'VERSION.json'), `${JSON.stringify(version, null, 2)}\n`);
  return version;
}

/**
 * The bundle must WORK, not just export names: it exports a profile with one object change to a one-patch overlay, builds an index
 * from an empty ruleset, and rejects bytes that are not an archive (the single-archive rules import is inside the bundle).
 */
async function smoke(dir) {
  const mod = await loadApi(dir);
  const index = mod.referenceIndexFromRuleset({});
  if (index.schema !== 'gen.ref-index/0') fail('the bundle builds no reference index');
  const profile = { id: 'smoke', name: 'Smoke Test', exportedAt: '2026-01-01T00:00:00Z', changes: [{ objectName: 'AmericaTankCrusader', attribute: 'buildCost', iniKey: 'BuildCost', context: 'object', value: '700', defaultValue: null }] };
  const { overlay, report } = mod.forgeProfileToOverlay(profile, index);
  const patch = overlay.patches[0];
  if (overlay.id !== 'smoke-test' || overlay.patches.length !== 1 || patch.entry !== 'zh.AmericaTankCrusader' || patch.path !== 'cost.money' || patch.value !== 700 || report.mapped !== 1) {
    fail(`the bundle exports a profile wrongly: ${JSON.stringify(overlay)}`);
  }
  let rejected = false;
  await mod.referenceIndexFromArchive(new Uint8Array([1, 2, 3, 4])).catch(() => { rejected = true; });
  if (!rejected) fail('the bundle accepted bytes that are not a .big archive');
}

/** A consumer outside the repo, with the declarations copied next to it, must type-check: nothing may need `@threat-command/*`. */
function checkDeclarations(dir) {
  const scratch = mkdtempSync(join(tmpdir(), 'forge-bridge-consumer-'));
  try {
    cpSync(dir, join(scratch, 'vendor'), { recursive: true });
    writeFileSync(join(scratch, 'consumer.ts'), [
      "import { forgeProfileToOverlay, referenceIndexFromRuleset, BRIDGE_VERSION, OVERLAY_SCHEMA } from './vendor/gen-forge-bridge.js';",
      "import type { ForgeProfileInput, ReferenceIndex, ForgeExportResult, RefUse } from './vendor/gen-forge-bridge.js';",
      'declare const profile: ForgeProfileInput;',
      'declare const index: ReferenceIndex;',
      'const result: ForgeExportResult = forgeProfileToOverlay(profile, index);',
      'const schema: typeof OVERLAY_SCHEMA = result.overlay.schema;',
      'const use: RefUse | undefined = index.weapons.x?.[0];',
      'export const keep: [typeof referenceIndexFromRuleset, string, string, RefUse | undefined] = [referenceIndexFromRuleset, BRIDGE_VERSION, schema, use];',
      '',
    ].join('\n'));
    writeFileSync(join(scratch, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { strict: true, module: 'ESNext', moduleResolution: 'Bundler', target: 'ES2023', lib: ['ES2023'], types: [], noEmit: true, skipLibCheck: false, allowImportingTsExtensions: true },
      files: ['consumer.ts'],
    }));
    // a consumer that imports the bundle by its real name, `gen-forge-bridge.mjs` (Forge does, with its own TypeScript 5: verified there)
    writeFileSync(join(scratch, 'consumerMjs.ts'), [
      "import { forgeProfileToOverlay, referenceIndexFromArchive } from './vendor/gen-forge-bridge.mjs';",
      "import type { ForgeProfileInput, ReferenceIndex } from './vendor/gen-forge-bridge.mjs';",
      'declare const profile: ForgeProfileInput;',
      'export const run = async (bytes: Uint8Array): Promise<string> => forgeProfileToOverlay(profile, await referenceIndexFromArchive(bytes) satisfies ReferenceIndex).overlay.id;',
      '',
    ].join('\n'));
    writeFileSync(join(scratch, 'tsconfig.mjs.json'), JSON.stringify({
      compilerOptions: { strict: true, module: 'ESNext', moduleResolution: 'Bundler', target: 'ES2022', lib: ['ES2022'], types: [], noEmit: true, skipLibCheck: false },
      files: ['consumerMjs.ts'],
    }));
    for (const config of ['tsconfig.json', 'tsconfig.mjs.json']) {
      try {
        execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(scratch, config)], { cwd: scratch, stdio: 'pipe' });
      } catch (e) {
        fail(`the declarations are not self-contained (${config}):\n${e.stdout?.toString() ?? ''}${e.stderr?.toString() ?? ''}`);
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (!check) {
  mkdirSync(dirname(outDir), { recursive: true });
  const version = await produce(outDir);
  console.log(`forge-bridge: wrote ${relative(root, outDir) || outDir} (${statSync(join(outDir, BUNDLE)).size} bytes, sha256 ${version.sha256.slice(0, 12)}, bridge ${version.bridgeVersion})`);
} else {
  const a = mkdtempSync(join(tmpdir(), 'forge-bridge-a-'));
  const b = mkdtempSync(join(tmpdir(), 'forge-bridge-b-'));
  try {
    const first = await produce(a);
    const second = await produce(b);
    if (first.sha256 !== second.sha256) fail(`not reproducible: ${first.sha256} then ${second.sha256}`);
    if (sha256(join(a, BUNDLE)) !== first.sha256) fail('VERSION.json sha256 does not match the bundle');
    const leaked = walk(join(a, 'types')).filter((f) => f.endsWith('.d.ts') && /from ['"]@threat-command\//.test(readFileSync(f, 'utf8')));
    if (leaked.length > 0) fail(`declarations still import @threat-command/*: ${leaked.map((f) => relative(a, f)).join(', ')}`);
    checkDeclarations(a);
    await smoke(a);
    if (existsSync(join(defaultOut, BUNDLE)) && outFlag < 0) {
      const onDisk = sha256(join(defaultOut, BUNDLE));
      if (!existsSync(join(defaultOut, 'VERSION.json'))) fail(`dist/forge-bridge has a bundle but no VERSION.json; run \`node scripts/build-forge-bridge.mjs\``);
      const recorded = JSON.parse(readFileSync(join(defaultOut, 'VERSION.json'), 'utf8')).sha256;
      if (onDisk !== recorded) fail(`dist/forge-bridge/VERSION.json (${recorded}) does not match its bundle (${onDisk})`);
      if (onDisk !== first.sha256) fail(`dist/forge-bridge is stale: on disk ${onDisk}, a fresh build gives ${first.sha256}; run \`node scripts/build-forge-bridge.mjs\``);
    }
    console.log(`forge-bridge: check ok (${statSync(join(a, BUNDLE)).size} bytes, sha256 ${first.sha256.slice(0, 12)}, reproducible, API ${API.length} names, declarations self-contained, smoke ok)`);
  } finally {
    rmSync(a, { recursive: true, force: true });
    rmSync(b, { recursive: true, force: true });
  }
}
