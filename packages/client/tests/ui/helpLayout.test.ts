// How the Field Manual lays a help book out (H2): the topic list, a page's sections and entries, and the facts lines and named lists it draws as data.
import { describe, expect, it } from 'vitest';
import { HelpBook, keyLabelsFrom, parseBlocks } from '../../src/ui/helpModel';
import type { HelpContext, HelpTopic } from '../../src/ui/helpModel';
import { factsOf, isNamedList, manualIndex, pageSections, readingOrder, slugOf } from '../../src/ui/helpLayout';

const ctx: HelpContext = { rules: () => undefined, keys: keyLabelsFrom({ 'game.pause': 'Space' }) };
const blocks = (md: string) => parseBlocks(md, ctx, 't', []);
const topic = (id: string, order: number, group: string | null = null): string => `---\ntitle: ${id}\norder: ${order}${group === null ? '' : `\ngroup: ${group}`}\n---\n# ${id}\n\nText.`;

describe('manualIndex and readingOrder', () => {
  const book = new HelpBook([
    { id: 'basics', text: topic('Basics', 1) },
    { id: 'factions', text: topic('Factions', 3) },
    { id: 'factions/kiln', text: topic('Kiln', 2, 'factions') },
    { id: 'factions/argent', text: topic('Argent', 1, 'factions') },
    { id: 'power', text: topic('Power', 2) },
    { id: 'lost/page', text: topic('Lost', 9, 'nowhere') },
  ], ctx);

  it('lists the top-level topics in order, each with the topics of its group under it', () => {
    const index = manualIndex(book.topics());
    expect(index.map((e) => e.topic.id)).toEqual(['basics', 'power', 'factions', 'lost/page']);
    expect(index.find((e) => e.topic.id === 'factions')?.children.map((t) => t.id)).toEqual(['factions/argent', 'factions/kiln']);
    expect(index.find((e) => e.topic.id === 'basics')?.children).toEqual([]);
  });

  it('walks a group\'s pages right after the group\'s own page', () => {
    expect(readingOrder(book.topics()).map((t: HelpTopic) => t.id)).toEqual(['basics', 'power', 'factions', 'factions/argent', 'factions/kiln', 'lost/page']);
  });
});

describe('factsOf', () => {
  it('reads a facts line as label and value pairs, the labels without a trailing colon', () => {
    const [line] = blocks('**Cost** $250 · **Kind** Infantry · **Built at** Drill Yard');
    expect(factsOf(line!)?.map((f) => [f.label, f.value.map((r) => r.text).join('')])).toEqual([['Cost', '$250'], ['Kind', 'Infantry'], ['Built at', 'Drill Yard']]);
    const [vs] = blocks('**Strong against:** Infantry, especially in numbers · **Weak against:** Area damage');
    expect(factsOf(vs!)?.map((f) => f.label)).toEqual(['Strong against', 'Weak against']);
  });

  it('leaves prose alone, even prose with bold in it or a dot between words', () => {
    expect(factsOf(blocks('Press **Space** to pause.')[0]!)).toBeNull();
    expect(factsOf(blocks('**Cost** $250 · and then some words')[0]!)).toBeNull();
    expect(factsOf(blocks('**Heading only**')[0]!)).toBeNull();
    expect(factsOf(blocks('- **Cost** $250')[0]!)).toBeNull();
  });
});

describe('isNamedList', () => {
  it('is true only when every item leads with a bold name', () => {
    expect(isNamedList(blocks('- **Plasma Injectors** (Fusion Plant): more power\n- **Overclock**: faster')[0]!)).toBe(true);
    expect(isNamedList(blocks('- **Plasma Injectors**: more power\n- Trained two at a time')[0]!)).toBe(false);
    expect(isNamedList(blocks('Just a line.')[0]!)).toBe(false);
  });
});

describe('pageSections', () => {
  const page = blocks([
    'An industrial bloc that wins by mass.',
    '## Units',
    '### Levy',
    '**Cost** $100 · **Kind** Infantry',
    'Cheap conscript trained in pairs.',
    '- Trained two at a time',
    '### Breaker',
    'Fires shaped-charge rockets.',
    '## Units',
    'A second section with the same name.',
  ].join('\n\n'));

  it('makes a section of the text before the first heading, then one per ## heading, with an entry per ### heading', () => {
    const s = pageSections(page);
    expect(s.map((x) => x.id)).toEqual([null, 'units', 'units-2']);
    expect(s[0]?.title).toBeNull();
    expect(s[0]?.intro.length).toBe(1);
    expect(s[1]?.entries.map((e) => e.id)).toEqual(['levy', 'breaker']);
    expect(s[2]?.intro.length).toBe(1);
    expect(s[2]?.entries).toEqual([]);
  });

  it('keeps an entry\'s facts line apart from its body, and only when it is the entry\'s first block', () => {
    const [levy, breaker] = pageSections(page)[1]!.entries;
    expect(levy?.facts?.map((f) => f.label)).toEqual(['Cost', 'Kind']);
    expect(levy?.body.map((b) => b.kind)).toEqual(['para', 'list']);
    expect(breaker?.facts).toBeNull();
    expect(breaker?.body.length).toBe(1);
  });

  it('gives an entry the picture its heading names, and null when it names none', () => {
    const withArt = parseBlocks('## Units\n\n### Warden {{art:u2050.Warden}}\n\nText.', { ...ctx, rules: (kind, id) => (kind === 'objects' && id === 'u2050.Warden' ? {} : undefined) }, 't', []);
    const [warden] = pageSections(withArt)[0]!.entries;
    expect([warden?.id, warden?.art]).toEqual(['warden', 'u2050.Warden']);
    expect(pageSections(page)[1]!.entries.map((e) => e.art)).toEqual([null, null]);
  });

  it('gives a page with no headings one untitled section', () => {
    expect(pageSections(blocks('One.\n\nTwo.')).map((s) => [s.id, s.intro.length])).toEqual([[null, 2]]);
    expect(pageSections([])).toEqual([]);
  });
});

describe('slugOf', () => {
  it('makes an anchor of a heading', () => {
    expect([slugOf('Units'), slugOf('Power & Hacking'), slugOf('Rank 2: Veteran'), slugOf('!!')]).toEqual(['units', 'power-hacking', 'rank-2-veteran', 'section']);
  });
});
