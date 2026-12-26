// How the Field Manual lays a help book out (2050 review step 6, H2). Pure: the topic list (top-level topics, each with the topics of its group under it), a page's sections and
// entries (a `##` heading starts a section, a `###` heading an entry: a unit, a building), and the two shapes the generated pages repeat, which the manual draws as data rather
// than as prose: a facts line ("**Cost** $250 · **Kind** Infantry") and a list whose every item leads with a bold name ("**Plasma Injectors** (Fusion Plant): more power").
// Nothing here changes what a topic says; a block that fits no shape is drawn as written.
import type { HelpBlock, HelpRun, HelpTopic } from './helpModel';

export interface ManualEntry { readonly topic: HelpTopic; readonly children: readonly HelpTopic[] }

/** The manual's topic list: every topic without a group, in the book's order, each with the topics whose group is its id (the faction pages under Factions). */
export function manualIndex(topics: readonly HelpTopic[]): ManualEntry[] {
  const ids = new Set(topics.map((t) => t.id));
  // a group with no topic of its own name lists its topics at the top level
  const top = topics.filter((t) => t.group === null || !ids.has(t.group));
  return top.map((topic) => ({ topic, children: topics.filter((t) => t.group === topic.id) }));
}

/** The topics in reading order (each top-level topic, then its children): what Previous and Next walk. */
export function readingOrder(topics: readonly HelpTopic[]): HelpTopic[] {
  return manualIndex(topics).flatMap((e) => [e.topic, ...e.children]);
}

export interface Fact { readonly label: string; readonly value: readonly HelpRun[] }

const SEP = ' · ';

/** Splits runs at each ` · ` inside a text run. */
function splitAtDots(runs: readonly HelpRun[]): HelpRun[][] {
  const out: HelpRun[][] = [[]];
  for (const r of runs) {
    if (r.kind !== 'text' || !r.text.includes(SEP)) { (out[out.length - 1] as HelpRun[]).push(r); continue; }
    const parts = r.text.split(SEP);
    parts.forEach((p, i) => {
      if (i > 0) out.push([]);
      if (p !== '') (out[out.length - 1] as HelpRun[]).push({ kind: 'text', text: p });
    });
  }
  return out;
}

/** Runs with the white space at both ends taken off (an empty text run dropped). */
function trimRuns(runs: readonly HelpRun[]): HelpRun[] {
  const out = runs.map((r) => ({ ...r }));
  const first = out[0];
  if (first?.kind === 'text') out[0] = { kind: 'text', text: first.text.trimStart() };
  const last = out[out.length - 1];
  if (last?.kind === 'text') out[out.length - 1] = { kind: 'text', text: last.text.trimEnd() };
  return out.filter((r) => r.kind !== 'text' || r.text !== '');
}

/**
 * A facts line: a paragraph of `**Label** value` pairs parted by ` · `, every part led by a bold label (`**Strong against:** Infantry`). The labels lose a trailing colon.
 * Null for any other paragraph.
 */
export function factsOf(block: HelpBlock): Fact[] | null {
  if (block.kind !== 'para') return null;
  const parts = splitAtDots(block.runs).map(trimRuns);
  const facts: Fact[] = [];
  for (const p of parts) {
    const [head, ...rest] = p;
    if (head?.kind !== 'strong' || rest.length === 0) return null;
    facts.push({ label: head.text.replace(/:\s*$/, ''), value: trimRuns(rest) });
  }
  return facts.length > 0 ? facts : null;
}

/** A list whose every item leads with a bold name: drawn as rows, the name first. */
export function isNamedList(block: HelpBlock): boolean {
  return block.kind === 'list' && block.items.length > 0 && block.items.every((runs) => trimRuns(runs)[0]?.kind === 'strong');
}

/** `art`: the rules object whose picture the entry shows (its heading's `{{art:<id>}}`), or null. */
export interface PageEntry { readonly id: string; readonly title: readonly HelpRun[]; readonly art: string | null; readonly facts: readonly Fact[] | null; readonly body: readonly HelpBlock[] }
export interface PageSection { readonly id: string | null; readonly title: readonly HelpRun[] | null; readonly intro: readonly HelpBlock[]; readonly entries: readonly PageEntry[] }

const textOf = (runs: readonly HelpRun[]): string => runs.map((r) => r.text).join('');

/** An anchor name for a heading: lower case, words joined by `-`. */
export function slugOf(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'section';
}

/**
 * A page's sections: the blocks before the first `##` heading (a section with no title), then one section per `##` heading. In a section, each `###` heading starts an entry,
 * whose facts line (if the block right under the heading is one) is kept apart from the rest of its body. Anchors are unique on the page.
 */
export function pageSections(blocks: readonly HelpBlock[]): PageSection[] {
  const used = new Map<string, number>();
  const anchor = (runs: readonly HelpRun[]): string => {
    const base = slugOf(textOf(runs));
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };
  type Open = { id: string | null; title: readonly HelpRun[] | null; intro: HelpBlock[]; entries: { id: string; title: readonly HelpRun[]; art: string | null; body: HelpBlock[] }[] };
  const sections: Open[] = [{ id: null, title: null, intro: [], entries: [] }];
  for (const b of blocks) {
    const cur = sections[sections.length - 1] as Open;
    if (b.kind === 'heading' && b.level === 2) { sections.push({ id: anchor(b.runs), title: b.runs, intro: [], entries: [] }); continue; }
    if (b.kind === 'heading' && b.level === 3) { cur.entries.push({ id: anchor(b.runs), title: b.runs, art: b.art ?? null, body: [] }); continue; }
    const entry = cur.entries[cur.entries.length - 1];
    if (entry !== undefined) entry.body.push(b); else cur.intro.push(b);
  }
  return sections
    .filter((s) => s.title !== null || s.intro.length > 0 || s.entries.length > 0)
    .map((s) => ({
      id: s.id, title: s.title, intro: s.intro,
      entries: s.entries.map((e) => {
        const facts = e.body[0] === undefined ? null : factsOf(e.body[0]);
        return { id: e.id, title: e.title, art: e.art, facts, body: facts === null ? e.body : e.body.slice(1) };
      }),
    }));
}
