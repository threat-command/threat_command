// The game's help text, as a pure model (no DOM, no file reads). A topic is Markdown with three things the reader needs filled in:
//   {{rules:<kind>/<entry id>/<field>/...}}  a number or a word from the shipped rules; add |money, |percent or |seconds to format a number (|change: a percent with its sign, +15% or -20%; |factor: a multiplier as that change, 1.25 is +25%)
//   {{key:<action>}}                         the key that does an action, from the keymap in force (helpKeys.ts)
//   [text](help:<topic id>)                  a link to another topic
//   ### Name {{art:<object id>}}             an entry's picture: the rules object whose render the page shows beside it (a `###` heading only; the token is taken off the
//                                            heading's words, so a reader that does not draw pictures shows the name alone)
// The app gives the sources, the rules and the key labels in. A token that does not resolve, or a link to a topic that is not there, is a problem:
// the help book lists it, and the content test fails on it, so a rules change that removes a number breaks the build instead of the help.
// Numbers in topics are always tokens (a literal number in the prose goes stale when the rules move).

export type HelpFormat = 'money' | 'percent' | 'seconds' | 'change' | 'factor';

/** The entry of a shipped rules file with this id (`objects` + `u2050.Warden`), or undefined. */
export type RulesLookup = (kind: string, id: string) => unknown;

/** The key that does an action, as text for the reader ("Shift+A"), or undefined for an unknown action. The keymap answers this (`helpKeys.ts` `keymapLabels`). */
export interface KeyLabels { label(action: string): string | undefined }

export interface HelpContext { readonly rules: RulesLookup; readonly keys: KeyLabels }

/** One topic's source: its id (the path under the help folder, without `.md`, e.g. `factions/argent`) and its Markdown. */
export interface HelpSource { readonly id: string; readonly text: string }

export type HelpRun =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'strong'; readonly text: string }
  | { readonly kind: 'link'; readonly topic: string; readonly text: string }
  /** A `{{key:<action>}}` token in running text, filled: the Field Manual draws it as key caps (`helpKeys.ts` `keyParts`). */
  | { readonly kind: 'key'; readonly action: string; readonly text: string };

export type HelpBlock =
  /** `art`: the rules object (`u2050.Warden`) whose picture the entry shows, from a `{{art:<id>}}` in a `###` heading. */
  | { readonly kind: 'heading'; readonly level: 2 | 3; readonly runs: readonly HelpRun[]; readonly art?: string }
  /** `aside`: the whole paragraph was wrapped in single asterisks (`*In other words: ...*`), a plain-words note after the text it follows. */
  | { readonly kind: 'para'; readonly runs: readonly HelpRun[]; readonly aside?: true }
  | { readonly kind: 'list'; readonly items: readonly (readonly HelpRun[])[] };

export interface HelpTopic {
  readonly id: string;
  readonly title: string;
  /** Where the topic sits in the Field Manual's list (ascending). */
  readonly order: number;
  /** The group a topic belongs to (`factions` for the faction pages), or null. */
  readonly group: string | null;
  readonly blocks: readonly HelpBlock[];
}

export interface HelpTip { readonly runs: readonly HelpRun[]; readonly text: string }

/**
 * One entry of a `kind: cards` file: a first-time tip card (kicker, title, text and the topic its link opens) or a plain description (a mode's, which has a title and a text only).
 * The first-time tips (packages/client/src/ui/tipsModel.ts) and the setup's mode picker read them, so every word players are shown is in one file.
 */
export interface HelpCardText {
  readonly id: string;
  readonly kicker: string;
  readonly title: string;
  /** The topic the card links to, or null. */
  readonly topic: string | null;
  readonly runs: readonly HelpRun[];
  readonly text: string;
}

interface Parsed { readonly meta: Readonly<Record<string, string>>; readonly body: string }

const FRONT = /^---\n([\s\S]*?)\n---\n?/;
// Every {{...}} in a topic. Only `rules:` and `key:` are tokens; any other {{...}} is a problem, never printed as it is.
const ANY_TOKEN = /\{\{([^{}]*)\}\}/g;
const KEY_TOKEN = /\{\{key:([^{}]*)\}\}/g;
const LINK = /\[([^\]]+)\]\(help:([^)\s]+)\)/g;
const STRONG = /\*\*([^*]+)\*\*/g;
const ART_TOKEN = /\s*\{\{art:([^{}]*)\}\}/g;

/** Splits the `---` front matter (key: value lines) off a source. */
export function splitFrontMatter(text: string): Parsed {
  const m = FRONT.exec(text);
  if (m === null) return { meta: {}, body: text };
  const meta: Record<string, string> = {};
  for (const line of (m[1] ?? '').split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: text.slice(m[0].length) };
}

const NUMBER = new Intl.NumberFormat('en-US');
const DECIMAL = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

/** Walks a rules path: an entry's fields by name, an array by index or by its `key` or `id`. */
function valueAt(entry: unknown, fields: readonly string[]): unknown {
  let v: unknown = entry;
  for (const f of fields) {
    if (Array.isArray(v)) {
      const i = /^\d+$/.test(f) ? Number(f) : v.findIndex((x) => (x as { key?: unknown; id?: unknown } | null)?.key === f || (x as { id?: unknown } | null)?.id === f);
      v = v[i];
    } else if (typeof v === 'object' && v !== null) v = (v as Record<string, unknown>)[f];
    else return undefined;
  }
  return v;
}

/** The text of a `rules` token (`objects/u2050.Warden/cost/money|money`), or a reason it does not resolve. */
export function resolveRulesToken(spec: string, rules: RulesLookup): { ok: true; text: string } | { ok: false; reason: string } {
  const [path = '', format] = spec.split('|').map((s) => s.trim());
  const parts = path.split('/');
  const [kind = '', id = '', ...fields] = parts;
  if (kind === '' || id === '' || fields.length === 0) return { ok: false, reason: 'a rules path is kind/entry/field' };
  if (format !== undefined && format !== 'money' && format !== 'percent' && format !== 'seconds' && format !== 'change' && format !== 'factor') return { ok: false, reason: `unknown format "${format}"` };
  const entry = rules(kind, id);
  if (entry === undefined) return { ok: false, reason: `no ${kind} entry "${id}"` };
  const v = valueAt(entry, fields);
  if (typeof v === 'string') return format === undefined ? { ok: true, text: v } : { ok: false, reason: `"${path}" is text, not a number` };
  if (typeof v !== 'number' || !Number.isFinite(v)) return { ok: false, reason: `"${path}" is not a number or word in the rules` };
  if (format === 'money') return { ok: true, text: `$${NUMBER.format(v)}` };
  if (format === 'percent') return { ok: true, text: `${NUMBER.format(v)}%` };
  if (format === 'seconds') return { ok: true, text: `${DECIMAL.format(v / 1000)} s` };
  if (format === 'change' || format === 'factor') {
    const pct = Math.round(format === 'factor' ? (v - 1) * 100 : v);
    return { ok: true, text: `${pct > 0 ? '+' : ''}${NUMBER.format(pct)}%` };
  }
  return { ok: true, text: NUMBER.format(v) };
}

/** Fills the tokens of one piece of text; each token that does not resolve is reported and left as written. */
export function fillTokens(text: string, ctx: HelpContext, where: string, problems: string[]): string {
  return text.replace(ANY_TOKEN, (whole, body: string) => {
    const m = /^(rules|key):(.*)$/.exec(body);
    if (m === null && body.startsWith('art:')) {
      problems.push(`${where}: ${whole} is a picture, which only a ### heading can carry`);
      return whole;
    }
    if (m === null) {
      problems.push(`${where}: ${whole} is not a token (write {{rules:<path>}} or {{key:<action>}})`);
      return whole;
    }
    const kind = m[1] ?? '';
    const spec = m[2] ?? '';
    if (kind === 'key') {
      const label = ctx.keys.label(spec.trim());
      if (label !== undefined) return label;
      problems.push(`${where}: no key for the action "${spec.trim()}" in ${whole}`);
      return whole;
    }
    const r = resolveRulesToken(spec.trim(), ctx.rules);
    if (r.ok) return r.text;
    problems.push(`${where}: ${whole} does not resolve (${r.reason})`);
    return whole;
  });
}

/** The runs of a piece of plain text: each key token a `key` run, the rest text with its tokens filled. */
function textRuns(s: string, ctx: HelpContext, where: string, problems: string[]): HelpRun[] {
  const out: HelpRun[] = [];
  const text = (t: string): void => {
    if (t === '') return;
    const prev = out[out.length - 1];
    if (prev?.kind === 'text') out[out.length - 1] = { kind: 'text', text: prev.text + t }; else out.push({ kind: 'text', text: t });
  };
  let at = 0;
  for (const m of s.matchAll(KEY_TOKEN)) {
    text(fillTokens(s.slice(at, m.index), ctx, where, problems));
    const action = (m[1] ?? '').trim();
    const label = ctx.keys.label(action);
    if (label !== undefined) out.push({ kind: 'key', action, text: label });
    else text(fillTokens(m[0], ctx, where, problems)); // reported, and left as written
    at = m.index + m[0].length;
  }
  text(fillTokens(s.slice(at), ctx, where, problems));
  return out;
}

/** Inline runs of one line: links and bold, with the tokens in every piece of text filled (a key token in plain text is its own run). */
export function inlineRuns(line: string, ctx: HelpContext, where: string, problems: string[]): HelpRun[] {
  const runs: HelpRun[] = [];
  const pieces: { start: number; end: number; run: HelpRun }[] = [];
  for (const m of line.matchAll(LINK)) pieces.push({ start: m.index, end: m.index + m[0].length, run: { kind: 'link', topic: m[2] ?? '', text: fillTokens(m[1] ?? '', ctx, where, problems) } });
  for (const m of line.matchAll(STRONG)) {
    if (pieces.some((p) => m.index < p.end && m.index + m[0].length > p.start)) continue;
    pieces.push({ start: m.index, end: m.index + m[0].length, run: { kind: 'strong', text: fillTokens(m[1] ?? '', ctx, where, problems) } });
  }
  pieces.sort((a, b) => a.start - b.start);
  let at = 0;
  const text = (s: string): void => { runs.push(...textRuns(s, ctx, where, problems)); };
  for (const p of pieces) { text(line.slice(at, p.start)); runs.push(p.run); at = p.end; }
  text(line.slice(at));
  return runs;
}

/** A paragraph wrapped whole in single asterisks (not bold's two): an aside. */
const ASIDE = /^\*(?!\*)([\s\S]*\S)\*$/;

/** A heading. A `###` heading may name its entry's picture (`{{art:<object id>}}`, a rules object): it is taken off the words and kept as `art`. */
function headingBlock(level: 2 | 3, line: string, ctx: HelpContext, where: string, problems: string[]): HelpBlock {
  let art: string | undefined;
  const words = level === 3 ? line.replace(ART_TOKEN, (whole, id: string) => {
    const object = id.trim();
    if (art !== undefined) problems.push(`${where}: ${whole.trim()} is a second picture for one entry`);
    else if (ctx.rules('objects', object) === undefined) problems.push(`${where}: ${whole.trim()} names no object in the rules`);
    else art = object;
    return '';
  }) : line;
  const runs = inlineRuns(words, ctx, where, problems);
  return art === undefined ? { kind: 'heading', level, runs } : { kind: 'heading', level, runs, art };
}

/** The blocks of a Markdown body: `##` and `###` headings, paragraphs (a whole paragraph in `*...*` is an aside), and `-` lists. A `#` title line is not a block (the front matter carries the title). */
export function parseBlocks(body: string, ctx: HelpContext, where: string, problems: string[]): HelpBlock[] {
  const blocks: HelpBlock[] = [];
  let para: string[] = [];
  let list: string[][] | null = null;
  const flush = (): void => {
    if (para.length > 0) {
      const text = para.join(' ');
      const inner = ASIDE.exec(text)?.[1];
      // one pair around the whole paragraph: `*one* and *two*` is not an aside (bold inside one is fine)
      const aside = inner !== undefined && !inner.endsWith('*') && !inner.replace(/\*\*[^*]+\*\*/g, '').includes('*');
      blocks.push(aside ? { kind: 'para', runs: inlineRuns(inner, ctx, where, problems), aside: true } : { kind: 'para', runs: inlineRuns(text, ctx, where, problems) });
    }
    para = [];
    if (list !== null) blocks.push({ kind: 'list', items: list.map((item) => inlineRuns(item.join(' '), ctx, where, problems)) });
    list = null;
  };
  for (const raw of body.split('\n')) {
    const line = raw.trimEnd();
    const heading = /^(#{2,3}) (.+)$/.exec(line);
    const item = /^- (.*)$/.exec(line);
    if (line.trim() === '' || line.startsWith('# ')) { flush(); continue; }
    if (heading !== null) { flush(); blocks.push(headingBlock(heading[1]?.length === 3 ? 3 : 2, heading[2] ?? '', ctx, where, problems)); continue; }
    if (item !== null) { if (list === null) { flush(); list = []; } list.push([item[1] ?? '']); continue; }
    if (list !== null && /^\s+\S/.test(raw)) { (list[list.length - 1] as string[]).push(line.trim()); continue; }
    if (list !== null) flush();
    para.push(line.trim());
  }
  flush();
  return blocks;
}

/** The title of a source: the front matter's `title`, else its first `#` line, else its id. */
function titleOf(src: HelpSource, meta: Readonly<Record<string, string>>, body: string): string {
  if (meta['title'] !== undefined) return meta['title'];
  const h1 = /^# (.+)$/m.exec(body);
  return h1?.[1]?.trim() ?? src.id;
}

/**
 * The help as a book: every topic resolved, the tips read, and every problem listed (an unresolved token, a link to a topic that is not there,
 * a key the keymap does not have). A book with no problems is what the content test requires.
 */
export class HelpBook {
  readonly problems: string[] = [];
  readonly #topics = new Map<string, HelpTopic>();
  readonly #tips: HelpTip[] = [];
  readonly #cards = new Map<string, HelpCardText>();

  constructor(sources: readonly HelpSource[], ctx: HelpContext) {
    const tipSources: HelpSource[] = [];
    for (const src of sources) {
      const { meta, body } = splitFrontMatter(src.text);
      if (meta['kind'] === 'tips') { tipSources.push(src); continue; }
      if (meta['kind'] === 'cards') { this.#readCards(src.id, body, ctx); continue; }
      const order = Number(meta['order'] ?? '0');
      this.#topics.set(src.id, {
        id: src.id,
        title: titleOf(src, meta, body),
        order: Number.isFinite(order) ? order : 0,
        group: meta['group'] ?? null,
        blocks: parseBlocks(body, ctx, src.id, this.problems),
      });
    }
    for (const src of tipSources) {
      const { body } = splitFrontMatter(src.text);
      for (const block of parseBlocks(body, ctx, src.id, this.problems)) {
        if (block.kind !== 'list') continue;
        for (const runs of block.items) this.#tips.push({ runs, text: runs.map((r) => r.text).join('') });
      }
    }
    for (const topic of this.#topics.values()) this.#checkLinks(topic.id, topic.blocks);
    for (const tip of this.#tips) this.#checkLinks('tips', [{ kind: 'list', items: [tip.runs] }]);
    for (const c of this.#cards.values()) {
      this.#checkLinks(`cards: ${c.id}`, [{ kind: 'para', runs: c.runs }]);
      if (c.topic !== null && !this.#topics.has(c.topic)) this.problems.push(`cards: ${c.id}: topic "${c.topic}" is not a topic`);
    }
  }

  /** A `kind: cards` file: each `## <id>` starts a card; `kicker:`, `title:` and `topic:` lines, then its text (lines joined; `{{...}}` tokens and `help:` links as in a topic). */
  #readCards(where: string, body: string, ctx: HelpContext): void {
    let cur: { id: string; fields: Record<string, string>; text: string[] } | null = null;
    const done = (): void => {
      if (cur === null) return;
      const { id, fields, text } = cur;
      const joined = text.join(' ').trim();
      if (this.#cards.has(id)) this.problems.push(`${where}: card "${id}" is listed twice`);
      if ((fields['title'] ?? '') === '') this.problems.push(`${where}: card "${id}" has no title`);
      if (joined === '') this.problems.push(`${where}: card "${id}" has no text`);
      const runs = inlineRuns(joined, ctx, `${where}: ${id}`, this.problems);
      this.#cards.set(id, { id, kicker: fields['kicker'] ?? '', title: fields['title'] ?? '', topic: fields['topic'] ?? null, runs, text: runs.map((r) => r.text).join('') });
      cur = null;
    };
    for (const raw of body.split('\n')) {
      const line = raw.trim();
      const head = /^## (\S+)$/.exec(line);
      if (head !== null) { done(); cur = { id: head[1] ?? '', fields: {}, text: [] }; continue; }
      if (cur === null || line === '' || line.startsWith('# ')) continue;
      const field = /^(kicker|title|topic): (.*)$/.exec(line);
      if (field !== null && cur.text.length === 0) cur.fields[field[1] ?? ''] = (field[2] ?? '').trim();
      else cur.text.push(line);
    }
    done();
  }

  #checkLinks(where: string, blocks: readonly HelpBlock[]): void {
    for (const b of blocks) {
      const lists = b.kind === 'list' ? b.items : [b.runs];
      for (const runs of lists) for (const r of runs) if (r.kind === 'link' && !this.#topics.has(r.topic)) this.problems.push(`${where}: links to "${r.topic}", which is not a topic`);
    }
  }

  topic(id: string): HelpTopic | undefined { return this.#topics.get(id); }

  /** The topics in the Field Manual's order (then by title). */
  topics(): HelpTopic[] {
    return [...this.#topics.values()].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  }

  /** The load-screen tips, in the order the file lists them. */
  tips(): readonly HelpTip[] { return this.#tips; }

  /** A card of a `kind: cards` file by its id. */
  card(id: string): HelpCardText | undefined { return this.#cards.get(id); }
}

/** The key labels from a table of action names to text. */
export function keyLabelsFrom(table: Readonly<Record<string, string>>): KeyLabels {
  return { label: (action) => table[action] };
}
