// The shipped help (content/help/u2050) against the shipped rules and today's key labels. A failure here names the topic and the token or link that is wrong.
import { describe, expect, it } from 'vitest';
import { helpBook } from '../../src/help/helpBook';
import { splitFrontMatter } from '@threat-command/client/ui/helpModel';
import { pageSections } from '@threat-command/client/ui/helpLayout';
import { entryPicture } from '../../src/ui/theme2050/screens/manual';
import { TIP_IDS } from '@threat-command/client/ui/tipsModel';
import { alternateMouseDefault } from '@threat-command/client/ui/optionsModel';
import { mouseModelOf, rightClickAction } from '@threat-command/client/input/mouse';
import { CASH, DEFAULT_CASH_2050 } from '../../src/ui/theme2050/setupModel';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const HELP = join(import.meta.dirname, '../../../../content/help/u2050');
const RULES = join(import.meta.dirname, '../../../../content/packs/u2050-rules/rules');
/** The pages a person wrote (the generated faction pages are checked by the content toolchain's tests and `content -- check`). */
const WRITTEN = ['basics', 'victory', 'controls', 'economy', 'power', 'hacking', 'modes', 'ranks', 'structures', 'about', 'tips', 'cards'];

describe('the shipped help', () => {
  it('resolves every token and every link against the shipped rules and key labels', async () => {
    const book = await helpBook();
    expect(book.problems).toEqual([]);
  });

  it('describes both mouse schemes as the game plays them', () => {
    const basics = readFileSync(join(HELP, 'basics.md'), 'utf8');
    expect(alternateMouseDefault('2050')).toBe(true);
    expect([rightClickAction(mouseModelOf(true)), rightClickAction(mouseModelOf(false))]).toEqual(['command', 'deselect']);
    expect(basics).toContain('With units selected, right click orders them');
    expect(basics).toContain('turn off Right click orders under Options. Then a left click on the ground moves the selection');
    expect(basics).toContain('and a right click clears the selection');
  });

  it('has the topics the review asked for', async () => {
    const book = await helpBook();
    for (const id of ['basics', 'economy', 'power', 'hacking', 'modes', 'ranks', 'controls', 'factions']) expect(book.topic(id), id).toBeDefined();
  });

  it('has the About and terms page (the first-run terms show it too): the full disclaimer, last in the list', async () => {
    const book = await helpBook();
    const about = book.topic('about');
    expect(about?.title).toBe('About and terms');
    expect(book.topics().filter((t) => t.group === null).at(-1)?.id).toBe('about');
    const blocks = about?.blocks ?? [];
    const words = (runs: readonly { text: string }[]): string => runs.map((r) => r.text).join('');
    expect(blocks.flatMap((b) => (b.kind === 'heading' ? [words(b.runs)] : []))).toEqual(['No warranty', 'No support', 'Your data and backups', 'Privacy', 'Hosted version', 'Limitation of liability']);
    const paras = blocks.flatMap((b) => (b.kind === 'para' ? [{ text: words(b.runs), aside: b.aside === true }] : []));
    expect(paras[0]?.text).toBe('Threat Command is an independent, fan-made real-time strategy game. It is not affiliated with or endorsed by Electronic Arts.');
    expect(paras.filter((p) => p.aside).map((p) => p.text)).toEqual([
      'In other words: it\'s a side project we\'re sharing because it might be useful to you too.',
      'We do read them, though. Good ideas have a way of showing up in the next version.',
      'There are export and backup buttons for the things you\'d miss. Save those files somewhere safe and you\'re covered.',
      'Your stuff is your stuff.',
      'We\'ll do our best to keep the lights on, but it\'s run on a hobby budget.',
      'Thanks for playing. We hope it makes your day a little more fun.',
    ]);
    expect(paras.some((p) => p.text === 'By using Threat Command, you accept these terms.')).toBe(true);
  });

  it('has one page per playable faction, linked from the factions topic', async () => {
    const book = await helpBook();
    for (const slug of ['argent', 'kiln', 'fray', 'null-directive']) expect(book.topic(`factions/${slug}`), slug).toBeDefined();
    const index = book.topic('factions');
    const links = (index?.blocks ?? []).flatMap((b) => (b.kind === 'list' ? b.items.flat() : [])).filter((r) => r.kind === 'link').map((r) => (r.kind === 'link' ? r.topic : ''));
    expect(links.sort()).toEqual(['factions/argent', 'factions/fray', 'factions/kiln', 'factions/null-directive']);
  });

  it('fills the Mite cost from the rules on the Null Directive page', async () => {
    const book = await helpBook();
    const page = book.topic('factions/null-directive');
    const costs = (page?.blocks ?? []).flatMap((b) => (b.kind === 'para' ? b.runs : [])).map((r) => r.text);
    expect(costs.some((t) => t.includes('$150'))).toBe(true);
  });

  it('has ten tips, each a single line', async () => {
    const book = await helpBook();
    expect(book.tips().length).toBe(10);
    for (const tip of book.tips()) expect(tip.text.includes('\n')).toBe(false);
  });

  it('has a first-time tip card for every trigger, each linking to a Field Manual topic', async () => {
    const book = await helpBook();
    const topics: Record<string, string> = { start: 'basics', brownout: 'power', 'hack-incoming': 'hacking', 'hack-uplink': 'hacking', rank: 'ranks', 'power-ready': 'ranks', 'dock-dry': 'economy' };
    for (const id of TIP_IDS) {
      const card = book.card(id);
      expect(card, id).toBeDefined();
      expect(card?.topic, id).toBe(topics[id]);
      expect(card?.kicker.length, id).toBeGreaterThan(0);
      expect(card?.title.length, id).toBeGreaterThan(0);
      expect(card?.text.length, id).toBeGreaterThan(40);
      expect(card?.text, id).not.toMatch(/\{\{|\}\}/);
    }
  });

  it('describes each skirmish mode for the setup picker', async () => {
    const book = await helpBook();
    for (const key of ['defensive', 'aggressive', 'random']) expect(book.card(`mode.${key}`)?.text.length, key).toBeGreaterThan(20);
  });

  it('keeps the written topics free of literal numbers: a number is a rules token', () => {
    const offenders: string[] = [];
    for (const name of WRITTEN) {
      const { body } = splitFrontMatter(readFileSync(join(HELP, `${name}.md`), 'utf8'));
      const prose = body.replace(/\{\{(?:rules|key):[^{}]*\}\}/g, '').replace(/\]\(help:[^)]*\)/g, ']');
      if (/\d/.test(prose)) offenders.push(name);
    }
    expect(offenders).toEqual([]);
  });

  it('gives every buildable unit and building on the faction pages a picture the build carries', async () => {
    const book = await helpBook();
    const objects = (JSON.parse(readFileSync(join(RULES, 'objects.json'), 'utf8')) as { entries: { id: string; buildable: string }[] }).entries;
    const hq = new Set((JSON.parse(readFileSync(join(RULES, 'factions.json'), 'utf8')) as { entries: { startingBuilding: string }[] }).entries.map((f) => f.startingBuilding));
    const buildable = new Set(objects.filter((o) => o.buildable === 'yes' || hq.has(o.id)).map((o) => o.id));
    const counts: Record<string, string> = {};
    const unnamed: string[] = [];
    const without: string[] = [];
    for (const slug of ['argent', 'kiln', 'fray', 'null-directive']) {
      const sections = pageSections(book.topic(`factions/${slug}`)?.blocks ?? []).filter((s) => s.id === 'units' || s.id === 'buildings');
      expect(sections.map((s) => s.id), slug).toEqual(['units', 'buildings']);
      let shown = 0;
      let all = 0;
      for (const e of sections.flatMap((s) => s.entries)) {
        all++;
        if (e.art === null) { unnamed.push(`${slug}/${e.id}`); continue; }
        if ((await entryPicture(e.art)) !== null) shown++;
        else without.push(e.art);
      }
      counts[slug] = `${shown}/${all}`;
    }
    // every entry names its object and has a picture, the Ghost too (a decoy the Ghost Army power makes, not buildable)
    expect(unnamed).toEqual([]);
    expect(without).toEqual([]);
    expect(without.filter((id) => buildable.has(id))).toEqual([]);
    expect(counts).toEqual({ argent: '36/36', kiln: '31/31', fray: '33/33', 'null-directive': '22/22' });
  });

  it('says the start money the setup really offers and starts on: the Economy page names every option and the default, in words (a number there would be a rules token)', () => {
    const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    const below100 = (n: number): string => (n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 === 0 ? '' : `-${ONES[n % 10]}`}`);
    const words = (n: number): string => {
      const thousands = Math.floor(n / 1000);
      const hundreds = Math.floor((n % 1000) / 100);
      return [thousands > 0 ? `${below100(thousands)} thousand` : '', hundreds > 0 ? `${ONES[hundreds]} hundred` : ''].filter((w) => w !== '').join(' ');
    };
    expect(words(7500)).toBe('seven thousand five hundred');
    expect(words(75000)).toBe('seventy-five thousand');
    const { body } = splitFrontMatter(readFileSync(join(HELP, 'economy.md'), 'utf8'));
    const sentence = body.split('\n').find((l) => l.includes('The setup offers'));
    const options = CASH.map(words);
    expect(sentence).toContain(`The setup offers ${options.slice(0, -1).join(', ')} or ${options.at(-1)} dollars, and starts on ${words(DEFAULT_CASH_2050)}.`);
    expect(CASH).toContain(DEFAULT_CASH_2050);
  });

  it('keeps the Ranks page true: no unit earns heroic from experience (the bar is the "never" value), so the page does not give a number for it', () => {
    const objects = JSON.parse(readFileSync(join(import.meta.dirname, '../../../../content/packs/u2050-rules/rules/objects.json'), 'utf8')) as { entries: { id: string; experience?: { trainable: boolean; required: number[] } }[] };
    const trainable = objects.entries.filter((o) => o.experience?.trainable === true);
    expect(trainable.length).toBeGreaterThan(20);
    for (const o of trainable) expect(o.experience!.required[3], o.id).toBeGreaterThanOrEqual(1_000_000_000);
  });

  it('has a file for every topic the loader reads', () => {
    const files = readdirSync(HELP, { recursive: true }).filter((f) => String(f).endsWith('.md')).length;
    // the written pages, the faction index, the four faction pages, first-game.md and challenges.md (cards, not in WRITTEN)
    expect(files).toBe(WRITTEN.length + 1 + 4 + 2);
  });
});
