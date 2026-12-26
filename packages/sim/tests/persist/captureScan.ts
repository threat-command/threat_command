// Save/load stage 2: the capture check's scanner (decision SL-D9). A checkpoint saves what is reachable from the world by reflection
// (src/persist/codec.ts); a value a closure keeps in a captured variable is not reachable, so it would be lost on a load without a sound.
// This scanner reads every sim source file and reports each binding that
//
//   - is captured by a function that outlives the call that made it (an object literal's method, a returned or stored function,
//     a class member, a callback handed to anything but a synchronous array method), and
//   - can change: a `let` or `var` that is assigned, or a `const` holding an object, array, Map, Set or instance that is mutated
//     through the binding (`x.k = v`, `x.k++`, `x.set(...)`, `x.push(...)` ...) or holding an instance (`new X()`, which changes
//     through its own methods), or a `const` whose value depends on when the
//     closure was made (it reads a tick or draws from an rng), or
//   - is module-level and changed from inside a function (a module `let`, a module Map / Set / WeakMap that is written).
//
// A captured record that is also stored in an object literal property or assigned to a field (`return { state: st }`,
// `this.state = st`) is published: reachable through its holder, so not reported. Everything else must be moved into reachable
// state or listed in captures.allow.json with a reason.
//
// It is a static check and does not see aliasing (`const a = st.inner; a.k = 1` counts as a mutation of nothing); the checkpoint
// conformance run (scenario `--checkpoint`) is what proves the state is complete, hash for hash.

import { parseSync } from 'rolldown/utils';

export interface Capture {
  file: string;
  name: string;
  line: number;
  /** `let` (assigned), `const` (a mutated container), `object` (an object with methods: an instance, a factory's result, a parameter), `variant` (a creation-time value), `module` (module state changed by a function). */
  kind: 'let' | 'const' | 'object' | 'variant' | 'module';
}

type Node = { type: string; start: number; end: number; [k: string]: unknown };

export interface Binding {
  name: string;
  kind: 'let' | 'const' | 'var' | 'param' | 'function' | 'class' | 'import';
  init: Node | null;
  scope: Scope;
  line: number;
  written: boolean;
  mutated: boolean;
  /** A method of the bound value is called (`x.update()`): an object with behaviour, which may keep state of its own. */
  methodCalled: boolean;
  /** A parameter's type annotation, or null. */
  paramType: string | null;
  /** Handed to a function call as an argument (which may change it). */
  passed: boolean;
  published: boolean;
  /** Functions that reference the binding from inside a nested function. */
  capturers: Set<Node>;
  /** A function declared under this name (for escape analysis of local helpers). */
  fnNode: Node | null;
  /** The declaration (statement and declarator) and every reference, for the codemod (tests/persist/toRecord.ts). */
  decl: { stmt: Node; declarator: Node } | null;
  refs: { start: number; end: number; shorthand: boolean }[];
}

interface Scope { vars: Map<string, Binding>; fn: Node | null; parent: Scope | null; module: boolean }

const FN = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const MUTATORS = new Set(['set', 'add', 'delete', 'clear', 'push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin']);
/** Callbacks of these methods run before the call returns (array and iteration helpers). */
const SYNC_CALLBACK_METHODS = new Set(['forEach', 'map', 'filter', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'reduce', 'reduceRight', 'flatMap', 'sort', 'toSorted', 'from',
  // the sim's own synchronous visitors: the partition's queries, the grid walkers
  'inRange', 'closest', 'computePointOnPath', 'eachFootprintCell', 'eachCell']);
/** Functions (called by name) that call their callback before they return. */
const SYNC_CALLBACK_FUNCTIONS = new Set(['iterateCellsAlongLine', 'eachFootprintCell', 'forEachCellInFootprint']);
/** Parameters that are the world, an object of it, a context, an env or a hash writer: reachable or transient, never closure state. */
const SAFE_PARAM = /^(world|w|world_|obj|o|self|me|target|other|unit|ctx|cx|c|context|env|e|h|hash|config|cfg|spec|template|t|content|map|terrain|grid|data|parts|options|opts|rng|stream|view|seen|events|issue|emit|wake|now|log)$/;
const SAFE_PARAM_TYPE = /^(World|ReadonlyWorldView|SimObject|ObjectView|Ctx|CreateContext|UpdateContext|ControllerCtx|AiBehaviourEnv|AiEnv|HashWriter|DigestHashWriter|SimContent|MapSource|Terrain|Rng|GameData|TemplateDef)\b/;
const CONTAINER_NEW = /^(Map|Set|WeakMap|WeakSet|Array|Float64Array|Float32Array|Int32Array|Uint32Array|Uint8Array|Int8Array|Uint16Array|Int16Array|Uint8ClampedArray)$/;

function unwrap(n: Node | null | undefined): Node | null {
  let cur = n ?? null;
  while (cur !== null && (cur.type === 'TSAsExpression' || cur.type === 'TSSatisfiesExpression' || cur.type === 'TSNonNullExpression' || cur.type === 'ParenthesizedExpression')) cur = cur.expression as Node;
  return cur;
}

/** A `const` initializer whose value can be mutated. */
function mutableInit(init: Node | null): boolean {
  const n = unwrap(init);
  if (n === null) return false;
  if (n.type === 'ArrayExpression' || n.type === 'ObjectExpression') return true;
  if (n.type === 'NewExpression') return true;
  if (n.type === 'CallExpression') return true;
  return false;
}

/** A `const` initializer whose value depends on when it ran: it reads a `tick` or draws from an rng (outside any function it defines). */
function variantInit(init: Node | null, src: string): boolean {
  const n = unwrap(init);
  if (n === null) return false;
  let hit = false;
  const visit = (x: unknown): void => {
    if (hit || x === null || typeof x !== 'object') return;
    if (Array.isArray(x)) { for (const y of x) visit(y); return; }
    const node = x as Node;
    if (FN.has(node.type) || node.type === 'MethodDefinition') return;
    if (node.type === 'Property' && (node.kind === 'get' || node.kind === 'set' || node.method === true)) return;
    if (node.type === 'MemberExpression' && node.computed !== true) {
      const prop = (node.property as Node).name;
      if (prop === 'tick') { hit = true; return; }
      if ((prop === 'int' || prop === 'real' || prop === 'next32') && /rng$/.test(src.slice((node.object as Node).start, (node.object as Node).end))) { hit = true; return; }
    }
    for (const k of Object.keys(node)) if (k !== 'type' && k !== 'start' && k !== 'end') visit(node[k]);
  };
  visit(n);
  return hit;
}

/**
 * A reviewed capture: `// persist: <kind> - <why>` on the declaration's line or the line above. The kinds: `transient` (lives within one call or tick, never across a
 * tick boundary), `cache` (derived; emptied or recomputed, cannot change results), `derived` (rebuilt by the load from saved state), `setup` (made while the world is
 * set up and never changed while it runs), `immutable` (never changed after it is made), `shell` (filled by a factory or `onCreate`, so the load's rebuilt object
 * fills it again), `explicit` (saved by hand: the checkpoint names it).
 */
export const PERSIST_KINDS = ['transient', 'cache', 'derived', 'setup', 'immutable', 'shell', 'explicit'] as const;
const ANNOTATION = new RegExp(`//\\s*persist:\\s*(${PERSIST_KINDS.join('|')})\\b\\s*(-|—)\\s*\\S`);

/** A whole file reviewed: `// persist-file: <kind> - <why>` (the scenario runner, the client's snapshot codec, the checkpoint codec itself: code that is not world state). */
const FILE_ANNOTATION = new RegExp(`^//\\s*persist-file:\\s*(${PERSIST_KINDS.join('|')})\\b\\s*(-|—)\\s*\\S`, 'm');

/** The ranges of the functions written inside a node (a value they read is read when they run, not when the node is evaluated). */
function collectFunctions(n: Node): [number, number][] {
  const out: [number, number][] = [];
  const visit = (x: unknown): void => {
    if (x === null || typeof x !== 'object') return;
    if (Array.isArray(x)) { for (const y of x) visit(y); return; }
    const node = x as Node;
    if (FN.has(node.type)) { out.push([node.start, node.end]); return; }
    for (const k of Object.keys(node)) if (k !== 'type' && k !== 'start' && k !== 'end') visit(node[k]);
  };
  visit(n);
  return out;
}

export function scanSource(file: string, src: string): Capture[] {
  if (FILE_ANNOTATION.test(src)) return [];
  const lines = src.split('\n');
  return analyzeSource(file, src).captures.filter((c) => !reviewedAt(lines, c.line));
}

/** An annotation on the declaration's line, or above it with only other declarations or comments between (one annotation covers a block of declarations). */
function reviewedAt(lines: readonly string[], line: number): boolean {
  if (ANNOTATION.test(lines[line - 1] ?? '')) return true;
  for (let i = line - 2; i >= 0 && i >= line - 12; i--) {
    const l = lines[i] ?? '';
    if (ANNOTATION.test(l)) return true;
    if (!/^\s*(\/\/|\/\*\*|\*|(export\s+)?(const|let|var)\s)/.test(l)) return false;
  }
  return false;
}

/** Annotations that no longer sit on a reported capture (stale reviews), as `file:line`. */
export function staleAnnotations(file: string, src: string): number[] {
  const lines = src.split('\n');
  const flagged = new Set(analyzeSource(file, src).captures.map((c) => c.line));
  const out: number[] = [];
  lines.forEach((l, i) => {
    if (!ANNOTATION.test(l)) return;
    // an annotation covers its own line and the block of declarations below it
    let covers = false;
    for (const f of flagged) if (f >= i + 1 && f <= i + 13 && reviewedAt(lines, f)) covers = true;
    if (!covers) out.push(i + 1);
  });
  return out;
}

export interface Analysis { captures: Capture[]; bindings: Binding[] }

export function analyzeSource(file: string, src: string): Analysis {
  const { program, errors } = parseSync(file, src);
  if (errors.length > 0) throw new Error(`${file}: ${errors[0]?.message ?? 'parse error'}`);
  const lineStarts: number[] = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) lineStarts.push(i + 1);
  const lineOf = (pos: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((lineStarts[mid] as number) <= pos) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };

  const all: Binding[] = [];
  let scope: Scope = { vars: new Map(), fn: null, parent: null, module: true };
  const fnStack: Node[] = [];
  /** Per function node: is it retained beyond its creating call. */
  const escapes = new Set<Node>();
  /** Per function node: the function it is nested in (null at module level). */
  const fnParent = new Map<Node, Node | null>();
  /** Per function node: the named local functions it calls (to propagate escape). */
  const calls = new Map<Node, Set<Binding>>();
  const declare = (name: string, kind: Binding['kind'], init: Node | null, at: number, fnNode: Node | null = null): Binding => {
    const b: Binding = { name, kind, init, scope, line: lineOf(at), written: false, mutated: false, methodCalled: false, paramType: null, passed: false, published: false, capturers: new Set(), fnNode, decl: null, refs: [] };
    scope.vars.set(name, b);
    all.push(b);
    return b;
  };
  const resolve = (name: string): Binding | undefined => {
    for (let s: Scope | null = scope; s !== null; s = s.parent) {
      const b = s.vars.get(name);
      if (b !== undefined) return b;
    }
    return undefined;
  };
  const currentFn = (): Node | null => fnStack[fnStack.length - 1] ?? null;
  const ref = (name: string, at?: Node, shorthand = false): Binding | undefined => {
    const b = resolve(name);
    if (b === undefined) return undefined;
    if (at !== undefined) b.refs.push({ start: at.start, end: at.end, shorthand });
    const fn = currentFn();
    if (fn !== null && b.scope.fn !== fn) {
      // referenced from a function nested inside the declaring one (or any function, for a module binding)
      let inside = false;
      for (let i = fnStack.length - 1; i >= 0; i--) {
        if (fnStack[i] === b.scope.fn) break;
        inside = true;
      }
      if (inside || b.scope.module) b.capturers.add(fn);
    }
    return b;
  };

  const declarePattern = (p: Node | null, kind: Binding['kind'], init: Node | null): void => {
    if (p === null) return;
    switch (p.type) {
      case 'Identifier': declare(p.name as string, kind, init, p.start); break;
      case 'ObjectPattern': for (const q of p.properties as Node[]) declarePattern(q.type === 'RestElement' ? (q.argument as Node) : (q.value as Node), kind, null); break;
      case 'ArrayPattern': for (const q of p.elements as (Node | null)[]) declarePattern(q?.type === 'RestElement' ? (q.argument as Node) : q, kind, null); break;
      case 'AssignmentPattern': declarePattern(p.left as Node, kind, null); break;
      case 'RestElement': declarePattern(p.argument as Node, kind, null); break;
      case 'TSParameterProperty': declarePattern(p.parameter as Node, kind, null); break;
    }
  };

  const pushScope = (fn: Node | null): void => { scope = { vars: new Map(), fn: fn ?? scope.fn, parent: scope, module: false }; };
  const popScope = (): void => { scope = scope.parent as Scope; };

  const hoist = (body: Node[]): void => {
    for (const st0 of body) {
      const st = st0.type === 'ExportNamedDeclaration' || st0.type === 'ExportDefaultDeclaration' ? ((st0.declaration as Node | null) ?? st0) : st0;
      if (st.type === 'FunctionDeclaration' && st.id !== null) declare((st.id as Node).name as string, 'function', null, st.start, st);
      else if (st.type === 'ClassDeclaration' && st.id !== null) declare((st.id as Node).name as string, 'class', null, st.start);
      else if (st.type === 'VariableDeclaration') {
        for (const d of st.declarations as Node[]) {
          const init = unwrap(d.init as Node | null);
          if ((d.id as Node).type === 'Identifier') {
            const b = declare(((d.id as Node).name as string), st.kind as Binding['kind'], d.init as Node | null, (d.id as Node).start, init !== null && FN.has(init.type) ? init : null);
            b.decl = { stmt: st, declarator: d };
          } else declarePattern(d.id as Node, st.kind as Binding['kind'], null);
        }
      }
    }
  };

  /** Marks a function expression found in a value position as escaping. */
  const valueFn = (n: Node | null): void => {
    const u = unwrap(n);
    if (u !== null && FN.has(u.type)) escapes.add(u);
  };

  const assignTarget = (t: Node | null): void => {
    if (t === null) return;
    if (t.type === 'Identifier') {
      const b = ref(t.name as string, t);
      if (b !== undefined) b.written = true;
    } else if (t.type === 'MemberExpression') {
      const root = memberRoot(t);
      if (root !== null) {
        const b = resolve(root);
        if (b !== undefined) b.mutated = true;
      }
      walk(t);
    } else if (t.type === 'ObjectPattern') {
      for (const q of t.properties as Node[]) assignTarget(q.type === 'RestElement' ? (q.argument as Node) : (q.value as Node));
    } else if (t.type === 'ArrayPattern') {
      for (const q of t.elements as (Node | null)[]) assignTarget(q);
    } else if (t.type === 'AssignmentPattern') {
      walk(t.right as Node);
      assignTarget(t.left as Node);
    } else walk(t);
  };

  const memberRoot = (m: Node): string | null => {
    let cur: Node = m;
    while (cur.type === 'MemberExpression' || cur.type === 'TSNonNullExpression' || cur.type === 'ChainExpression') cur = (cur.type === 'MemberExpression' ? cur.object : cur.expression) as Node;
    return cur.type === 'Identifier' ? (cur.name as string) : null;
  };

  const walkFunction = (fn: Node): void => {
    fnParent.set(fn, currentFn());
    fnStack.push(fn);
    pushScope(fn);
    if (fn.type === 'FunctionExpression' && fn.id !== null && fn.id !== undefined) declare((fn.id as Node).name as string, 'function', null, fn.start, fn);
    for (const p of (fn.params as Node[]) ?? []) {
      const target = p.type === 'TSParameterProperty' ? (p.parameter as Node) : p;
      declarePattern(target, 'param', null);
      const id = target.type === 'AssignmentPattern' ? (target.left as Node) : target;
      if (id.type === 'Identifier') {
        const b = scope.vars.get(id.name as string);
        const ann = id.typeAnnotation as Node | null | undefined;
        if (b !== undefined && ann != null) b.paramType = src.slice(ann.start, ann.end).replace(/^:\s*/, '');
      }
    }
    for (const p of (fn.params as Node[]) ?? []) walkPatternDefaults(p);
    const body = fn.body as Node | null;
    if (body !== null && body !== undefined) {
      if (body.type === 'BlockStatement' || body.type === 'FunctionBody') {
        const list = ((body.body ?? body.statements) as Node[]);
        hoist(list);
        for (const s of list) walk(s);
      } else {
        walk(body);
        valueFn(body);
      }
    }
    popScope();
    fnStack.pop();
  };

  const walkPatternDefaults = (p: Node | null): void => {
    if (p === null) return;
    if (p.type === 'AssignmentPattern') { walk(p.right as Node); walkPatternDefaults(p.left as Node); }
    else if (p.type === 'ObjectPattern') for (const q of p.properties as Node[]) { if (q.computed === true) walk(q.key as Node); walkPatternDefaults(q.type === 'RestElement' ? (q.argument as Node) : (q.value as Node)); }
    else if (p.type === 'ArrayPattern') for (const q of p.elements as (Node | null)[]) walkPatternDefaults(q);
    else if (p.type === 'TSParameterProperty') walkPatternDefaults(p.parameter as Node);
  };

  const publish = (n: Node | null): void => {
    const u = unwrap(n);
    if (u !== null && u.type === 'Identifier') {
      const b = resolve(u.name as string);
      if (b !== undefined) b.published = true;
    }
  };

  const walk = (n: Node | null | undefined): void => {
    if (n === null || n === undefined || typeof n !== 'object') return;
    switch (n.type) {
      case 'Identifier': ref(n.name as string, n); return;
      case 'FunctionDeclaration': walkFunction(n); return;
      case 'FunctionExpression': case 'ArrowFunctionExpression': walkFunction(n); return;
      case 'BlockStatement': case 'StaticBlock': {
        pushScope(null);
        hoist(n.body as Node[]);
        for (const s of n.body as Node[]) walk(s);
        popScope();
        return;
      }
      case 'ForStatement': case 'ForInStatement': case 'ForOfStatement': {
        pushScope(null);
        const init = (n.type === 'ForStatement' ? n.init : n.left) as Node | null | undefined;
        if (init != null && init.type === 'VariableDeclaration') {
          for (const d of init.declarations as Node[]) { declarePattern(d.id as Node, init.kind as Binding['kind'], d.init as Node | null); walk(d.init as Node | null); }
        } else if (init != null) {
          if (n.type === 'ForStatement') walk(init); else assignTarget(init);
        }
        walk(n.test as Node | null);
        walk(n.update as Node | null);
        walk(n.right as Node | null);
        walk(n.body as Node);
        popScope();
        return;
      }
      case 'CatchClause': pushScope(null); declarePattern(n.param as Node | null, 'param', null); walk(n.body as Node); popScope(); return;
      case 'VariableDeclaration': {
        // in a block: hoisted already; a declaration that was not (a `for` head) is handled there
        // a function bound to a local name escapes only through that name (`escapeName`): a helper called in place does not
        for (const d of n.declarations as Node[]) {
          walkPatternDefaults(d.id as Node);
          walk(d.init as Node | null);
          if ((d.id as Node).type !== 'Identifier') valueFn(d.init as Node | null);
        }
        return;
      }
      case 'AssignmentExpression': {
        assignTarget(n.left as Node);
        walk(n.right as Node);
        valueFn(n.right as Node);
        escapeName(n.right as Node);
        if ((n.left as Node).type === 'MemberExpression') publish(n.right as Node);
        return;
      }
      case 'UpdateExpression': assignTarget(n.argument as Node); return;
      case 'UnaryExpression':
        if (n.operator === 'delete' && (n.argument as Node).type === 'MemberExpression') { assignTarget(n.argument as Node); return; }
        walk(n.argument as Node);
        return;
      case 'MemberExpression': walk(n.object as Node); if (n.computed === true) walk(n.property as Node); return;
      case 'CallExpression': case 'NewExpression': {
        const callee = unwrap(n.callee as Node) as Node;
        // `x.set(...)`, `x.push(...)`: a mutation of x
        if (callee.type === 'MemberExpression' && callee.computed !== true && MUTATORS.has(((callee.property as Node).name as string) ?? '')) {
          const root = memberRoot(callee.object as Node);
          if (root !== null) { const b = resolve(root); if (b !== undefined) b.mutated = true; }
        }
        // `x.m(...)`: x is an object with methods (it may hold state behind them)
        if (callee.type === 'MemberExpression' && (unwrap(callee.object as Node) as Node).type === 'Identifier') {
          const b = resolve((unwrap(callee.object as Node) as Node).name as string);
          if (b !== undefined) b.methodCalled = true;
        }
        // a local function called by name: remember it for escape propagation
        if (callee.type === 'Identifier') {
          const b = resolve(callee.name as string);
          const fn = currentFn();
          if (b !== undefined && b.fnNode !== null && fn !== null) (calls.get(fn) ?? calls.set(fn, new Set()).get(fn) as Set<Binding>).add(b);
        }
        // `withState(holder, record)`: the record is published through its holder
        if (callee.type === 'Identifier' && callee.name === 'withState') for (const a of (n.arguments as Node[]) ?? []) publish(a);
        walk(n.callee as Node);
        const sync = (callee.type === 'MemberExpression' && callee.computed !== true && SYNC_CALLBACK_METHODS.has(((callee.property as Node).name as string) ?? ''))
          || (callee.type === 'Identifier' && SYNC_CALLBACK_FUNCTIONS.has(callee.name as string));
        const iife = FN.has(callee.type);
        for (const a of (n.arguments as Node[]) ?? []) {
          walk(a);
          if (!sync && !iife) { valueFn(a); escapeName(a); }
          // a container handed to a function may be changed by it (`insertSorted(order, id)`)
          const ua = unwrap(a);
          if (ua !== null && ua.type === 'Identifier') { const b = resolve(ua.name as string); if (b !== undefined && b.kind === 'const') b.passed = true; }
        }
        return;
      }
      case 'ReturnStatement': walk(n.argument as Node | null); valueFn(n.argument as Node | null); escapeName(n.argument as Node | null); return;
      case 'ArrayExpression': for (const e of n.elements as (Node | null)[]) { walk(e); valueFn(e); escapeName(e); } return;
      case 'ObjectExpression': {
        for (const p of n.properties as Node[]) {
          if (p.type === 'SpreadElement') { walk(p.argument as Node); continue; }
          if (p.computed === true) walk(p.key as Node);
          const v = p.value as Node;
          if (p.shorthand === true && v.type === 'Identifier') ref(v.name as string, v, true);
          else walk(v);
          // an object literal's methods, getters and function-valued properties outlive the call
          valueFn(v);
          escapeName(v);
          publish(v);
        }
        return;
      }
      case 'Property': if (n.computed === true) walk(n.key as Node); walk(n.value as Node); return;
      case 'PropertyDefinition': case 'AccessorProperty':
        if (n.computed === true) walk(n.key as Node);
        walk(n.value as Node | null);
        valueFn(n.value as Node | null);
        publish(n.value as Node | null);
        return;
      case 'MethodDefinition': case 'TSAbstractMethodDefinition':
        if (n.computed === true) walk(n.key as Node);
        if (n.value !== null) escapes.add(n.value as Node);
        walk(n.value as Node | null);
        return;
      case 'ClassDeclaration': case 'ClassExpression': walk(n.superClass as Node | null); walk(n.body as Node); return;
      case 'LabeledStatement': walk(n.body as Node); return;
      case 'BreakStatement': case 'ContinueStatement': case 'EmptyStatement': case 'DebuggerStatement': return;
      case 'ImportDeclaration': for (const s of n.specifiers as Node[]) declare((s.local as Node).name as string, 'import', null, s.start); return;
      case 'ExportNamedDeclaration': walk(n.declaration as Node | null); for (const s of (n.specifiers as Node[]) ?? []) walk(s.local as Node); return;
      case 'ExportDefaultDeclaration': walk(n.declaration as Node); valueFn(n.declaration as Node); return;
      case 'ExportAllDeclaration': return;
      case 'TSAsExpression': case 'TSSatisfiesExpression': case 'TSNonNullExpression': walk(n.expression as Node); return;
      case 'TSTypeAliasDeclaration': case 'TSInterfaceDeclaration': case 'TSDeclareFunction': case 'TSModuleDeclaration': case 'TSEnumDeclaration': case 'TSImportEqualsDeclaration': return;
      default: break;
    }
    for (const key of Object.keys(n)) {
      if (key === 'type' || key === 'start' || key === 'end' || key === 'typeAnnotation' || key === 'returnType' || key === 'typeParameters' || key === 'typeArguments' || key === 'decorators') continue;
      const v = n[key];
      if (Array.isArray(v)) for (const x of v) { if (x !== null && typeof x === 'object') walk(x as Node); }
      else if (v !== null && typeof v === 'object') walk(v as Node);
    }
  };

  /** A local function passed or returned by name escapes. */
  const escapeName = (n: Node | null): void => {
    const u = unwrap(n);
    if (u === null || u.type !== 'Identifier') return;
    const b = resolve(u.name as string);
    if (b?.fnNode != null) escapes.add(b.fnNode);
  };

  hoist(program.body as unknown as Node[]);
  for (const s of program.body as unknown as Node[]) walk(s);

  // escape propagation: a local function called from an escaping one escapes too
  let changed = true;
  while (changed) {
    changed = false;
    for (const fn of [...escapes]) {
      for (const b of calls.get(fn) ?? []) {
        if (b.fnNode !== null && !escapes.has(b.fnNode)) { escapes.add(b.fnNode); changed = true; }
      }
    }
  }
  // a nested function inside an escaping function is retained only if it escapes itself; a capture by any escaping function counts
  // creation-time values: a const that reads a tick or draws from an rng, or is computed from one (`const t0 = ctx.tick; const end = t0 + n`)
  const variant = new Set<Binding>();
  const reads = new Map<Binding, Set<Binding>>();
  // (a function is never one: it reads the value when it runs; a published record is saved whatever it holds)
  const fnRanges: [number, number][] = [];
  for (const b of all) if (b.fnNode !== null) fnRanges.push([b.fnNode.start, b.fnNode.end]);
  for (const b of all) {
    const init = unwrap(b.init);
    if (b.kind !== 'const' || init === null || FN.has(init.type) || b.published) continue;
    if (variantInit(b.init, src)) { variant.add(b); continue; }
    const used = new Set<Binding>();
    const inner = collectFunctions(init);
    for (const other of all) {
      if (other === b || other.published) continue;
      if (other.refs.some((r) => r.start >= init.start && r.end <= init.end && !inner.some(([a, z]) => r.start >= a && r.end <= z))) used.add(other);
    }
    reads.set(b, used);
  }
  void fnRanges;
  for (let changed = true; changed;) {
    changed = false;
    for (const [b, used] of reads) if (!variant.has(b) && [...used].some((u) => variant.has(u))) { variant.add(b); changed = true; }
  }
  const out: Capture[] = [];
  for (const b of all) {
    if (b.kind === 'import' || b.kind === 'function' || b.kind === 'class') continue;
    const capturedByEscaping = [...b.capturers].some((f) => retainedBetween(f, b.scope.fn));
    if (b.scope.module) {
      if (b.capturers.size === 0) continue;
      if (b.kind === 'let' || b.kind === 'var') { if (b.written) out.push({ file, name: b.name, line: b.line, kind: 'module' }); continue; }
      if (b.kind === 'const' && b.mutated && mutableInit(b.init)) out.push({ file, name: b.name, line: b.line, kind: 'module' });
      continue;
    }
    if (!capturedByEscaping) continue;
    if (b.kind === 'let' || b.kind === 'var') { if (b.written) out.push({ file, name: b.name, line: b.line, kind: 'let' }); continue; }
    if (b.kind === 'param') {
      if (b.written) { out.push({ file, name: b.name, line: b.line, kind: 'let' }); continue; }
      // a parameter holding an object with methods (a state machine handed to the factory that wraps it) is state the closures keep, unless the world, an
      // object of it, a context or a hash writer (all reachable or transient), or published
      if (b.methodCalled && !b.published && !SAFE_PARAM.test(b.name) && (b.paramType === null || !SAFE_PARAM_TYPE.test(b.paramType))) out.push({ file, name: b.name, line: b.line, kind: 'object' });
      continue;
    }
    if (b.kind === 'const') {
      if (b.published) continue;
      if (variant.has(b)) { out.push({ file, name: b.name, line: b.line, kind: 'variant' }); continue; }
      // an instance (`new X()`) changes through its own methods, which the scan cannot follow: captured, it must be published
      const made = unwrap(b.init);
      const holder = made !== null && made.type === 'CallExpression' && (made.callee as Node).type === 'Identifier' && ((made.callee as Node).name === 'withState' || (made.callee as Node).name === 'persistConstant');
      const madeByCall = !holder && made !== null && (made.type === 'CallExpression' || made.type === 'NewExpression') && b.methodCalled;
      const instance = made !== null && made.type === 'NewExpression' && (made.callee as Node).type === 'Identifier' && !/^(Map|Set|WeakMap|WeakSet|Array|Error|RangeError|TypeError)$/.test((made.callee as Node).name as string) && !/Array$/.test((made.callee as Node).name as string);
      const init0 = unwrap(b.init);
      const container = init0 !== null && (init0.type === 'ArrayExpression' || (init0.type === 'NewExpression' && (init0.callee as Node).type === 'Identifier' && CONTAINER_NEW.test((init0.callee as Node).name as string)));
      if ((b.mutated && mutableInit(b.init)) || (container && b.passed)) out.push({ file, name: b.name, line: b.line, kind: 'const' });
      else if (madeByCall || instance) out.push({ file, name: b.name, line: b.line, kind: 'object' });

    }
  }
  return { captures: out, bindings: all };

  /** True when `fn`, or a function it is nested in below `declaring`, outlives its call: then a binding of `declaring` it uses is kept across calls. */
  function retainedBetween(fn: Node, declaring: Node | null): boolean {
    for (let f: Node | null = fn; f !== null && f !== declaring; f = fnParent.get(f) ?? null) if (escapes.has(f)) return true;
    return false;
  }
}
