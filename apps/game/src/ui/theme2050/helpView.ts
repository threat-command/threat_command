// The help's DOM pieces (2050 review step 6, H2): a help text's runs and blocks, a topic's page, and a help card. The Field Manual (screens/manual.ts) draws its pages with them,
// and the first-time tips (H3) draw their cards with them, so a tip and the manual page it links to read as one thing. Styles: shell.css "help" (`.sh-prose`, `.sh-hpage`,
// `.sh-hcard`), every value a theme property. The layout decisions (sections, entries, facts lines, named lists) are packages/client/src/ui/helpLayout.ts; this file only draws.
import type { HelpBlock, HelpRun, HelpTopic } from '@threat-command/client/ui/helpModel';
import { factsOf, isNamedList, pageSections } from '@threat-command/client/ui/helpLayout';
import type { Fact, PageEntry, PageSection } from '@threat-command/client/ui/helpLayout';
import { keyParts } from '@threat-command/client/ui/helpKeys';
import { h } from './dom';
import type { Child } from './dom';

export interface HelpViewOptions {
  /** A `help:` link was followed (open that topic). */
  onLink(topic: string): void;
  /** The URL of an entry's picture (its rules object, `u2050.Warden`), or null when the build has none. Absent: entries are drawn without pictures. */
  picture?(art: string): Promise<string | null>;
}

/** A key label as key caps and the words between them ("Ctrl+1 to Ctrl+9" is two caps and "to"). */
export function keysEl(label: string): HTMLElement {
  return h('span', { class: 'sh-keys' }, ...keyParts(label).map((p) => (p.key ? h('kbd', { text: p.text }) : p.text)));
}

/** The nodes of a line of help text: words, bold, links to other topics (buttons that open them) and keys. */
export function runsEl(runs: readonly HelpRun[], o: HelpViewOptions): Child[] {
  return runs.map((r) => {
    switch (r.kind) {
      case 'text': return r.text;
      case 'strong': return h('strong', { text: r.text });
      case 'key': return keysEl(r.text);
      case 'link': return h('button', { type: 'button', class: 'sh-hlink', 'data-topic': r.topic, title: `Open "${r.text}" in the Field Manual`, onclick: () => o.onLink(r.topic) }, r.text);
    }
  });
}

/** A facts line as a list of label and value pairs. `cls` picks its layout (`sh-facts--stack` beside an entry's name, `sh-facts--row` in running text). */
export function factsEl(facts: readonly Fact[], o: HelpViewOptions, cls = 'sh-facts--row'): HTMLElement {
  return h('dl', { class: `sh-facts ${cls}` }, ...facts.map((f) => h('div', { class: 'sh-facts__item' }, h('dt', { text: f.label }), h('dd', {}, ...runsEl(f.value, o)))));
}

/** One block: a heading (a level below the page's own), a paragraph (or a facts line), or a list (rows when every item leads with a bold name). */
export function blockEl(b: HelpBlock, o: HelpViewOptions): HTMLElement {
  if (b.kind === 'heading') return h(b.level === 2 ? 'h3' : 'h4', { class: `sh-prose__h${b.level}` }, ...runsEl(b.runs, o));
  if (b.kind === 'para') {
    const facts = factsOf(b);
    if (b.aside === true) return h('p', { class: 'sh-prose__aside' }, ...runsEl(b.runs, o));
    // a paragraph that is one bold phrase names the block under it (a general, a rank of cards): set like a small heading
    if (facts === null && b.runs.length === 1 && b.runs[0]?.kind === 'strong') return h('p', { class: 'sh-prose__label' }, ...runsEl(b.runs, o));
    return facts === null ? h('p', {}, ...runsEl(b.runs, o)) : factsEl(facts, o);
  }
  if (isNamedList(b)) return h('ul', { class: 'sh-rows' }, ...b.items.map((runs) => h('li', {}, ...runsEl(runs, o))));
  return h('ul', {}, ...b.items.map((runs) => h('li', {}, ...runsEl(runs, o))));
}

/** Blocks as running text, in the help's type. */
export function proseEl(blocks: readonly HelpBlock[], o: HelpViewOptions, cls = ''): HTMLElement {
  return h('div', { class: `sh-prose ${cls}`.trim() }, ...blocks.map((b) => blockEl(b, o)));
}

/**
 * An entry's picture: a square plate that holds its place while the picture loads. A picture the build does not have, or one that fails to load, takes the plate away, so the
 * entry reads as it would with no picture at all. Decorative: the entry's name is beside it.
 */
function pictureEl(art: string, o: HelpViewOptions): HTMLElement | null {
  if (o.picture === undefined) return null;
  let plate: HTMLElement | null = null;
  const drop = (): void => { plate?.parentElement?.parentElement?.classList.toggle('sh-hentry--pic', false); plate?.remove(); };
  const img = h('img', { class: 'sh-hentry__img', alt: '', loading: 'lazy', decoding: 'async', draggable: 'false', onerror: drop });
  plate = h('div', { class: 'sh-hentry__pic', 'data-art': art }, img);
  void o.picture(art).then((url) => { if (url === null) drop(); else img.src = url; }, drop);
  return plate;
}

/** An entry of a page (a unit, a building): its name, picture and facts at the left, what it does at the right; on a narrow screen the picture beside the name. */
function entryEl(e: PageEntry, o: HelpViewOptions): HTMLElement {
  const pic = e.art === null ? null : pictureEl(e.art, o);
  return h('section', { class: `sh-hentry${pic === null ? '' : ' sh-hentry--pic'}`, id: `help-${e.id}`, 'aria-labelledby': `help-${e.id}-t` },
    h('div', { class: 'sh-hentry__side' },
      h('h4', { class: 'sh-hentry__name', id: `help-${e.id}-t` }, ...runsEl(e.title, o)),
      pic,
      e.facts === null ? null : factsEl(e.facts, o, 'sh-facts--stack')),
    proseEl(e.body, o, 'sh-hentry__body'));
}

function sectionEl(s: PageSection, o: HelpViewOptions): HTMLElement {
  return h('section', { class: `sh-hsection${s.entries.length > 0 ? ' sh-hsection--entries' : ''}`, ...(s.id === null ? {} : { id: `help-${s.id}`, 'aria-labelledby': `help-${s.id}-t` }) },
    s.title === null ? null : h('h3', { class: 'sh-hsection__title', id: `help-${s.id}-t` }, ...runsEl(s.title, o)),
    s.intro.length === 0 ? null : proseEl(s.intro, o),
    s.entries.length === 0 ? null : h('div', { class: 'sh-hentries' }, ...s.entries.map((e) => entryEl(e, o))));
}

export interface PageParts {
  readonly el: HTMLElement;
  /** The page's titled sections (for the "On this page" row): their anchor ids and titles. */
  readonly sections: readonly { id: string; title: string }[];
}

/** A topic's sections without its title (the first-run terms dialog gives the title itself). */
export function sectionsEl(topic: HelpTopic, o: HelpViewOptions): HTMLElement[] {
  return pageSections(topic.blocks).map((s) => sectionEl(s, o));
}

/** A topic's page: its title (and an optional kicker and lead), then its sections. */
export function pageEl(topic: HelpTopic, o: HelpViewOptions & { kicker?: Child; lead?: Child }): PageParts {
  const sections = pageSections(topic.blocks);
  const titled = sections.flatMap((s) => (s.id === null || s.title === null ? [] : [{ id: s.id, title: s.title.map((r) => r.text).join('') }]));
  const el = h('div', { class: 'sh-hpage', 'data-help-topic': topic.id },
    h('header', { class: 'sh-hpage__head' },
      o.kicker === undefined ? null : h('div', { class: 'sh-kicker sh-hpage__kicker' }, o.kicker),
      h('h2', { class: 'sh-hpage__title', tabindex: '-1' }, o.lead ?? null, h('span', { text: topic.title }))),
    ...sections.map((s) => sectionEl(s, o)));
  return { el, sections: titled };
}

/**
 * A help card (for H3's first-time tips): a plate with the signal edge, a kicker, a title, the tip's runs and its actions (a link to its manual topic, Got it). Positioning is
 * the caller's; `.sh-hcard` sets the look only.
 */
export function helpCard(c: { kicker: string; title: string; runs: readonly HelpRun[]; actions?: readonly Child[]; id?: string } & HelpViewOptions): HTMLElement {
  return h('aside', { class: 'sh-hcard', role: 'note', ...(c.id === undefined ? {} : { id: c.id }) },
    h('div', { class: 'sh-kicker sh-hcard__kicker', text: c.kicker }),
    h('h2', { class: 'sh-hcard__title', text: c.title }),
    h('p', { class: 'sh-prose sh-hcard__text' }, ...runsEl(c.runs, c)),
    c.actions === undefined || c.actions.length === 0 ? null : h('div', { class: 'sh-hcard__actions' }, ...c.actions));
}
