#!/usr/bin/env node
// Re-derives, from EA's GPL source in .ref, the set of registered module types, each one's interface mask,
// isAiModuleData, source .cpp and line count, and diffs them against MODULE_MAP (plan section 6.1).
// It shares no code with the table: the table is data, this is the oracle.
//
//   node scripts/check-module-map.mjs                      diff; exit 1 on drift, 0 when clean
//   node scripts/check-module-map.mjs --write-suggestions  print the derived columns as JSON (stdout) for editing the table
//
// .ref is gitignored; when it is absent this prints a message and exits 0 so CI never needs EA source.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const writeSuggestions = process.argv.includes('--write-suggestions');

/** Looks in this checkout, then (for worktrees, where .ref is not copied) in the main checkout. */
function findRef() {
  const candidates = [join(repo, '.ref/CnC_Generals_Zero_Hour/GeneralsMD')];
  const common = join(repo, '.git');
  try {
    const pointer = readFileSync(common, 'utf8').match(/^gitdir: (.+)$/m);
    if (pointer) {
      // <main>/.git/worktrees/<name> -> <main>
      const main = resolve(pointer[1], '..', '..', '..');
      candidates.push(join(main, '.ref/CnC_Generals_Zero_Hour/GeneralsMD'));
    }
  } catch {
    /* .git is a directory in a plain checkout */
  }
  if (process.env.GEN_EA_REF) candidates.unshift(process.env.GEN_EA_REF);
  return candidates.find((c) => existsSync(c)) ?? null;
}

const ref = findRef();
if (!ref) {
  console.log('check-module-map: skipped (.ref/CnC_Generals_Zero_Hour is absent; see AGENTS.md to re-clone)');
  process.exit(0);
}
const codeRoot = join(ref, 'Code');

// ── helpers ──────────────────────────────────────────────────────────────────────
function walk(dir, ext, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, ext, out);
    else if (name.endsWith(ext)) out.push(p);
  }
  return out;
}
const read = (p) => readFileSync(p, 'latin1');
/** One left-to-right pass, so a `/*` inside a `//` comment (or the reverse) cannot swallow code. Keeps newlines. */
function stripComments(t) {
  let out = '';
  for (let i = 0; i < t.length; ) {
    const c = t[i];
    const n = t[i + 1];
    if (c === '/' && n === '/') {
      while (i < t.length && t[i] !== '\n') i++;
    } else if (c === '/' && n === '*') {
      const end = t.indexOf('*/', i + 2);
      const stop = end < 0 ? t.length : end + 2;
      out += t.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === '"') {
      let j = i + 1;
      while (j < t.length && t[j] !== '"' && t[j] !== '\n') j += t[j] === '\\' ? 2 : 1;
      out += t.slice(i, j + 1);
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}
const lineCount = (p) => {
  const t = read(p);
  if (t.length === 0) return 0;
  return t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
};

// ── 1. registered types: every addModule(X) line in the two factories, preprocessor conditions ignored ──
// (ALLOW_SURRENDER / ALLOW_DEMORALIZE are undefined in the shipped build; the plan counts all 223 distinct names.)
const factoryFiles = [
  join(codeRoot, 'GameEngine/Source/Common/Thing/ModuleFactory.cpp'),
  join(codeRoot, 'GameEngineDevice/Source/W3DDevice/Common/Thing/W3DModuleFactory.cpp'),
];
const registered = [];
const conditional = new Map();
for (const f of factoryFiles) {
  const stack = [];
  for (const raw of stripComments(read(f)).split('\n')) {
    const s = raw.trim();
    const pp = s.match(/^#\s*(ifdef|ifndef|if|else|elif|endif)\b\s*(.*)$/);
    if (pp) {
      if (pp[1] === 'endif') stack.pop();
      else if (pp[1] === 'else' || pp[1] === 'elif') stack[stack.length - 1] = `!${stack[stack.length - 1]}`;
      else stack.push(pp[2].trim());
      continue;
    }
    const m = s.match(/^addModule\(\s*(\w+)\s*\)\s*;/);
    if (m) {
      if (!registered.includes(m[1])) registered.push(m[1]);
      if (stack.length) conditional.set(m[1], stack.join(' && '));
    }
  }
}

// ── 2. class hierarchy from every header ─────────────────────────────────────────
const headers = [...walk(join(codeRoot, 'GameEngine/Include'), '.h'), ...walk(join(codeRoot, 'GameEngineDevice/Include'), '.h')];
/** name -> { bases: string[], body: string } (first definition wins; names are unique in practice) */
const classes = new Map();
for (const h of headers) {
  const text = stripComments(read(h));
  const re = /\bclass\s+(?:CPP_11\([^)]*\)\s+)?(\w+)\s*(?::\s*([^{;]+))?\{/g;
  let m;
  while ((m = re.exec(text))) {
    const name = m[1];
    // brace-match the body
    let depth = 1;
    let i = re.lastIndex;
    while (i < text.length && depth > 0) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
      i++;
    }
    const body = text.slice(re.lastIndex, i - 1);
    const bases = (m[2] ?? '')
      .split(',')
      .map((b) => b.replace(/\b(public|protected|private|virtual)\b/g, '').replace(/<.*>/, '').trim())
      .filter(Boolean);
    if (!classes.has(name)) classes.set(name, { bases, body });
  }
}

const INTERFACE_ORDER = [
  ['MODULEINTERFACE_UPDATE', 'update'], ['MODULEINTERFACE_DIE', 'die'], ['MODULEINTERFACE_DAMAGE', 'damage'],
  ['MODULEINTERFACE_CREATE', 'create'], ['MODULEINTERFACE_COLLIDE', 'collide'], ['MODULEINTERFACE_BODY', 'body'],
  ['MODULEINTERFACE_CONTAIN', 'contain'], ['MODULEINTERFACE_UPGRADE', 'upgrade'], ['MODULEINTERFACE_SPECIAL_POWER', 'specialPower'],
  ['MODULEINTERFACE_DESTROY', 'destroy'], ['MODULEINTERFACE_DRAW', 'draw'], ['MODULEINTERFACE_CLIENT_UPDATE', 'clientUpdate'],
];
const issues = []; // derivation problems, reported and counted as drift

/** C++ name lookup of `getInterfaceMask`: the class itself, else its bases (union when several bases supply one). */
function maskOf(cls, seen = new Set()) {
  const c = classes.get(cls);
  if (!c) {
    issues.push(`class ${cls} not found in headers`);
    return new Set();
  }
  if (seen.has(cls)) return new Set();
  seen = new Set(seen).add(cls);
  const own = c.body.match(/static\s+Int\s+getInterfaceMask\s*\([^)]*\)\s*\{([^}]*)\}/);
  if (own) {
    const out = new Set();
    for (const t of own[1].matchAll(/MODULEINTERFACE_\w+/g)) out.add(t[0]);
    for (const t of own[1].matchAll(/(\w+)::getInterfaceMask\s*\(\s*\)/g)) for (const x of maskOf(t[1], seen)) out.add(x);
    return out;
  }
  const found = c.bases.filter((b) => classes.has(b)).map((b) => ({ b, mask: maskOf(b, seen), has: hasMask(b, seen) })).filter((x) => x.has);
  if (found.length > 1) issues.push(`${cls}: getInterfaceMask is ambiguous across bases ${found.map((x) => x.b).join(', ')}`);
  const out = new Set();
  for (const f of found) for (const x of f.mask) out.add(x);
  return out;
}
function hasMask(cls, seen = new Set()) {
  const c = classes.get(cls);
  if (!c || seen.has(cls)) return false;
  if (/static\s+Int\s+getInterfaceMask/.test(c.body)) return true;
  return c.bases.some((b) => hasMask(b, new Set(seen).add(cls)));
}
function ancestors(cls, out = new Set()) {
  out.add(cls);
  for (const b of classes.get(cls)?.bases ?? []) if (!out.has(b)) ancestors(b, out);
  return out;
}

// ── 3. source .cpp per class: the file that defines its constructor ─────────────────
const cpps = [...walk(join(codeRoot, 'GameEngine/Source'), '.cpp'), ...walk(join(codeRoot, 'GameEngineDevice/Source'), '.cpp')];
const cppText = new Map(cpps.map((p) => [p, stripComments(read(p))]));
function sourceOf(cls) {
  const re = new RegExp(`\\b${cls}::${cls}\\s*\\(`);
  const hits = [...cppText].filter(([, t]) => re.test(t)).map(([p]) => p);
  if (hits.length === 1) return hits[0];
  if (hits.length === 0) {
    issues.push(`${cls}: no .cpp defines ${cls}::${cls}()`);
    return null;
  }
  const same = hits.filter((p) => p.endsWith(`/${cls}.cpp`));
  if (same.length === 1) return same[0];
  issues.push(`${cls}: constructor defined in several files: ${hits.map((p) => relative(codeRoot, p)).join(', ')}`);
  return hits[0];
}

const effortOf = (loc) => (loc <= 150 ? 'S' : loc <= 400 ? 'M' : loc <= 900 ? 'L' : 'XL');

/** @type {Map<string, {zh:string, slot:string, interfaces:string[], isAi:boolean, source:string|null, eaLoc:number|null, effort:string|null, conditional:string|null}>} */
const derived = new Map();
for (const zh of registered) {
  const mask = maskOf(zh);
  const interfaces = INTERFACE_ORDER.filter(([k]) => mask.has(k)).map(([, v]) => v);
  const slot = mask.has('MODULEINTERFACE_DRAW') ? 'draw' : mask.has('MODULEINTERFACE_CLIENT_UPDATE') ? 'clientUpdate' : mask.has('MODULEINTERFACE_BODY') ? 'body' : 'behavior';
  // isAiModuleData() is virtual on the module's *Data class; AIUpdateModuleData overrides it to true.
  const dataClass = `${zh}ModuleData`;
  let isAi;
  if (classes.has(dataClass)) isAi = ancestors(dataClass).has('AIUpdateModuleData');
  else {
    isAi = ancestors(zh).has('AIUpdateInterface');
    issues.push(`${zh}: no ${dataClass} class; isAi taken from the module class hierarchy`);
  }
  const src = sourceOf(zh);
  const loc = src ? lineCount(src) : null;
  derived.set(zh, {
    zh, slot, interfaces, isAi,
    source: src ? relative(codeRoot, src) : null,
    eaLoc: loc,
    effort: loc === null ? null : effortOf(loc),
    conditional: conditional.get(zh) ?? null,
  });
}

if (writeSuggestions) {
  process.stdout.write(JSON.stringify([...derived.values()], null, 2) + '\n');
  if (issues.length) process.stderr.write(`derivation notes (${issues.length}):\n  ${issues.join('\n  ')}\n`);
  process.exit(0);
}

// ── 4. diff against MODULE_MAP ──────────────────────────────────────────────────────
// Node 24 strips the types when importing .ts; moduleMap.ts has only erased type imports.
const mapUrl = pathUrl(join(repo, 'packages/importer/src/rules/moduleMap.ts'));
function pathUrl(p) {
  return new URL(`file://${p}`).href;
}
const { MODULE_MAP } = await import(mapUrl);

const drift = [];
const byZh = new Map(MODULE_MAP.map((r) => [r.zh, r]));
for (const zh of registered) if (!byZh.has(zh)) drift.push(`${zh}: registered in EA but has no MODULE_MAP row`);
for (const r of MODULE_MAP) if (!derived.has(r.zh)) drift.push(`${r.zh}: MODULE_MAP row for a type EA does not register`);
const seenZh = new Set();
for (const r of MODULE_MAP) {
  if (seenZh.has(r.zh)) drift.push(`${r.zh}: duplicate MODULE_MAP row`);
  seenZh.add(r.zh);
  const d = derived.get(r.zh);
  if (!d) continue;
  if (r.slot !== d.slot) drift.push(`${r.zh}: slot ${r.slot} in table, ${d.slot} in EA`);
  if ([...r.interfaces].sort().join(',') !== [...d.interfaces].sort().join(',')) drift.push(`${r.zh}: interfaces [${r.interfaces}] in table, [${d.interfaces}] in EA`);
  if (r.isAi !== d.isAi) drift.push(`${r.zh}: isAi ${r.isAi} in table, ${d.isAi} in EA`);
  if (r.source !== d.source) drift.push(`${r.zh}: source ${r.source} in table, ${d.source} in EA`);
  if (r.eaLoc !== d.eaLoc) drift.push(`${r.zh}: eaLoc ${r.eaLoc} in table, ${d.eaLoc} in EA`);
  if (d.effort && r.effort !== d.effort) drift.push(`${r.zh}: effort ${r.effort} in table, ${d.effort} for ${d.eaLoc} lines`);
}
for (const i of issues) if (!/isAi taken from the module class hierarchy/.test(i)) drift.push(`derivation: ${i}`);

if (drift.length) {
  console.error(`check-module-map: DRIFT (${drift.length})`);
  for (const d of drift) console.error(`  ${d}`);
  process.exit(1);
}
console.log(`check-module-map: ok (${registered.length} registered types, ${MODULE_MAP.length} rows; ${conditional.size} registered under a preprocessor condition)`);
