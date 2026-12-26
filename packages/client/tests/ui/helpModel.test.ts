import { describe, expect, it } from 'vitest';
import { HelpBook, fillTokens, keyLabelsFrom, parseBlocks, resolveRulesToken, splitFrontMatter } from '../../src/ui/helpModel';
import type { HelpContext, RulesLookup } from '../../src/ui/helpModel';

// A fixture rules file: the shapes the real shipped rules use (an entry with cost, a components list keyed by `key`, an array of ranks).
const entries: Record<string, Record<string, Record<string, unknown>>> = {
  objects: {
    'u2050.Warden': { id: 'u2050.Warden', cost: { money: 250 }, experience: { required: [0, 26, 65, 130] }, label: 'Warden' },
    'u2050.Core': { id: 'u2050.Core', components: [{ key: 'pw.Hack.0', config: { secondsPerHacker: 1, maxSeconds: 15 } }] },
  },
  gameData: {
    'u2050.GameData': { id: 'u2050.GameData', ranks: [{ level: 1, skillPointsNeeded: 0 }, { level: 2, skillPointsNeeded: 200 }], healthBonusPercent: { veteran: 115 }, defaultStartingCash: 10000, hackTime: 1500 },
  },
};
const rules: RulesLookup = (kind, id) => entries[kind]?.[id];
const keys = keyLabelsFrom({ attackMove: 'Shift+A', menu: 'Escape or F10' });
const ctx: HelpContext = { rules, keys };

describe('splitFrontMatter', () => {
  it('reads key: value lines and leaves the body', () => {
    const { meta, body } = splitFrontMatter('---\ntitle: Basics\norder: 1\n---\n# Basics\n\nText.');
    expect(meta).toEqual({ title: 'Basics', order: '1' });
    expect(body).toBe('# Basics\n\nText.');
  });

  it('gives no meta to a source without front matter', () => {
    expect(splitFrontMatter('# Plain').meta).toEqual({});
  });
});

describe('resolveRulesToken', () => {
  it('reads a number by its path, with thousands grouping', () => {
    expect(resolveRulesToken('gameData/u2050.GameData/defaultStartingCash', rules)).toEqual({ ok: true, text: '10,000' });
  });

  it('formats money, percent and milliseconds as seconds', () => {
    expect(resolveRulesToken('objects/u2050.Warden/cost/money|money', rules)).toEqual({ ok: true, text: '$250' });
    expect(resolveRulesToken('gameData/u2050.GameData/healthBonusPercent/veteran|percent', rules)).toEqual({ ok: true, text: '115%' });
    expect(resolveRulesToken('gameData/u2050.GameData/hackTime|seconds', rules)).toEqual({ ok: true, text: '1.5 s' });
  });

  it('formats a signed change and a multiplier as the change it makes', () => {
    const r = (kind: string, id: string): unknown => (kind === 'upgrades' && id === 'u2050.U' ? { playerEffects: { cost: [{ percent: -20 }, { percent: 15 }], factors: { 'mesh.reach': 1.25, 'air.rearm': 1.3333333333333333, 'drone.replace': 0.5 } } } : undefined);
    expect(resolveRulesToken('upgrades/u2050.U/playerEffects/cost/0/percent|change', r)).toEqual({ ok: true, text: '-20%' });
    expect(resolveRulesToken('upgrades/u2050.U/playerEffects/cost/1/percent|change', r)).toEqual({ ok: true, text: '+15%' });
    expect(resolveRulesToken('upgrades/u2050.U/playerEffects/factors/mesh.reach|factor', r)).toEqual({ ok: true, text: '+25%' });
    expect(resolveRulesToken('upgrades/u2050.U/playerEffects/factors/air.rearm|factor', r)).toEqual({ ok: true, text: '+33%' });
    expect(resolveRulesToken('upgrades/u2050.U/playerEffects/factors/drone.replace|factor', r)).toEqual({ ok: true, text: '-50%' });
  });

  it('walks an array by index and by its key', () => {
    expect(resolveRulesToken('gameData/u2050.GameData/ranks/1/skillPointsNeeded', rules)).toEqual({ ok: true, text: '200' });
    expect(resolveRulesToken('objects/u2050.Warden/experience/required/2', rules)).toEqual({ ok: true, text: '65' });
    expect(resolveRulesToken('objects/u2050.Core/components/pw.Hack.0/config/maxSeconds', rules)).toEqual({ ok: true, text: '15' });
  });

  it('refuses a path that is not in the rules, an unknown entry, and a format on text', () => {
    expect(resolveRulesToken('objects/u2050.Warden/cost/nothing', rules).ok).toBe(false);
    expect(resolveRulesToken('objects/u2050.Nope/cost/money', rules).ok).toBe(false);
    expect(resolveRulesToken('objects/u2050.Warden/label|money', rules).ok).toBe(false);
    expect(resolveRulesToken('objects/u2050.Warden/cost/money|bogus', rules).ok).toBe(false);
    expect(resolveRulesToken('objects/u2050.Warden', rules).ok).toBe(false);
  });
});

describe('fillTokens', () => {
  it('fills rules and key tokens', () => {
    const problems: string[] = [];
    expect(fillTokens('Cost {{rules:objects/u2050.Warden/cost/money|money}}; press {{key:attackMove}}.', ctx, 'basics', problems)).toBe('Cost $250; press Shift+A.');
    expect(problems).toEqual([]);
  });

  it('reports an unresolved rules token and leaves it as written', () => {
    const problems: string[] = [];
    const out = fillTokens('Cost {{rules:objects/u2050.Gone/cost/money}}.', ctx, 'economy', problems);
    expect(out).toBe('Cost {{rules:objects/u2050.Gone/cost/money}}.');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('economy');
    expect(problems[0]).toContain('does not resolve');
  });

  it('reports a {{...}} that is not rules: or key:, and leaves it as written', () => {
    const problems: string[] = [];
    const out = fillTokens('Each adds {{objects/u2050.Core/secondsPerHacker}} s.', ctx, 'hacking', problems);
    expect(out).toBe('Each adds {{objects/u2050.Core/secondsPerHacker}} s.');
    expect(problems).toEqual(['hacking: {{objects/u2050.Core/secondsPerHacker}} is not a token (write {{rules:<path>}} or {{key:<action>}})']);
  });

  it('reports a key action the keymap does not have', () => {
    const problems: string[] = [];
    fillTokens('Press {{key:hyperJump}}.', ctx, 'controls', problems);
    expect(problems).toEqual(['controls: no key for the action "hyperJump" in {{key:hyperJump}}']);
  });
});

describe('parseBlocks', () => {
  it('reads headings, paragraphs and lists, with links and bold runs', () => {
    const problems: string[] = [];
    const blocks = parseBlocks('## Head\n\nFirst line\ncontinues here.\n\n- one [Link](help:x)\n- **two** {{key:menu}}', ctx, 't', problems);
    expect(blocks[0]).toEqual({ kind: 'heading', level: 2, runs: [{ kind: 'text', text: 'Head' }] });
    expect(blocks[1]).toEqual({ kind: 'para', runs: [{ kind: 'text', text: 'First line continues here.' }] });
    expect(blocks[2]).toEqual({
      kind: 'list',
      items: [
        [{ kind: 'text', text: 'one ' }, { kind: 'link', topic: 'x', text: 'Link' }],
        [{ kind: 'strong', text: 'two' }, { kind: 'text', text: ' ' }, { kind: 'key', action: 'menu', text: 'Escape or F10' }],
      ],
    });
    expect(problems).toEqual([]);
  });

  it('makes a key token in running text its own run, and leaves an unknown one as written text (and a problem)', () => {
    const problems: string[] = [];
    const [para] = parseBlocks('Press {{key:attackMove}}, then click. Cost {{rules:objects/u2050.Warden/cost/money|money}}. {{key:hyperJump}}', ctx, 't', problems);
    expect(para).toEqual({ kind: 'para', runs: [
      { kind: 'text', text: 'Press ' }, { kind: 'key', action: 'attackMove', text: 'Shift+A' }, { kind: 'text', text: ', then click. Cost $250. {{key:hyperJump}}' },
    ] });
    expect(problems).toEqual(['t: no key for the action "hyperJump" in {{key:hyperJump}}']);
  });

  it('reads a paragraph wrapped whole in single asterisks as an aside, and nothing else', () => {
    const problems: string[] = [];
    const blocks = parseBlocks('*In other words: a side\nproject, with **bold** kept.*\n\n**Bold** only.\n\n*one* and *two*', ctx, 't', problems);
    expect(blocks[0]).toEqual({ kind: 'para', aside: true, runs: [{ kind: 'text', text: 'In other words: a side project, with ' }, { kind: 'strong', text: 'bold' }, { kind: 'text', text: ' kept.' }] });
    expect(blocks[1]).toEqual({ kind: 'para', runs: [{ kind: 'strong', text: 'Bold' }, { kind: 'text', text: ' only.' }] });
    expect(blocks[2]).toEqual({ kind: 'para', runs: [{ kind: 'text', text: '*one* and *two*' }] });
    expect(problems).toEqual([]);
  });

  it('takes an entry\'s picture off its ### heading: the words keep the name alone', () => {
    const problems: string[] = [];
    const [h] = parseBlocks('### Warden {{art:u2050.Warden}}', ctx, 't', problems);
    expect(h).toEqual({ kind: 'heading', level: 3, runs: [{ kind: 'text', text: 'Warden' }], art: 'u2050.Warden' });
    expect(problems).toEqual([]);
  });

  it('reports a picture of an object the rules lack, a second picture, and one outside a ### heading', () => {
    const problems: string[] = [];
    const blocks = parseBlocks('### Phantom {{art:u2050.Phantom}}\n\n### Warden {{art:u2050.Warden}} {{art:u2050.Core}}\n\n## Units {{art:u2050.Warden}}\n\nSee {{art:u2050.Warden}}.', ctx, 't', problems);
    expect(blocks[0]).toEqual({ kind: 'heading', level: 3, runs: [{ kind: 'text', text: 'Phantom' }] });
    expect(blocks[1]).toEqual({ kind: 'heading', level: 3, runs: [{ kind: 'text', text: 'Warden' }], art: 'u2050.Warden' });
    expect(problems).toEqual([
      't: {{art:u2050.Phantom}} names no object in the rules',
      't: {{art:u2050.Core}} is a second picture for one entry',
      't: {{art:u2050.Warden}} is a picture, which only a ### heading can carry',
      't: {{art:u2050.Warden}} is a picture, which only a ### heading can carry',
    ]);
  });
});

describe('HelpBook', () => {
  const sources = [
    { id: 'basics', text: '---\ntitle: Basics\norder: 2\n---\n# Basics\n\nPress {{key:menu}}. See [Power](help:power).' },
    { id: 'power', text: '---\norder: 1\n---\n# Power\n\nA warden costs {{rules:objects/u2050.Warden/cost/money|money}}.' },
    { id: 'tips', text: '---\nkind: tips\n---\n# Tips\n\n- Press {{key:menu}}. [Basics](help:basics)\n- Read [Power](help:power).' },
  ];

  it('orders topics, takes the title from the front matter or the first heading, and reads the tips', () => {
    const book = new HelpBook(sources, ctx);
    expect(book.topics().map((t) => t.id)).toEqual(['power', 'basics']);
    expect(book.topic('power')?.title).toBe('Power');
    expect(book.topic('tips')).toBeUndefined();
    expect(book.tips().map((t) => t.text)).toEqual(['Press Escape or F10. Basics', 'Read Power.']);
    expect(book.problems).toEqual([]);
  });

  it('lists a link to a topic that is not there, as a problem', () => {
    const book = new HelpBook([{ id: 'a', text: '# A\n\nSee [Ghost](help:ghost).' }], ctx);
    expect(book.problems).toEqual(['a: links to "ghost", which is not a topic']);
  });

  it('lists a tip that links to a missing topic, and a token that does not resolve', () => {
    const book = new HelpBook([
      { id: 'tips', text: '---\nkind: tips\n---\n- Go to [Nowhere](help:nowhere).' },
      { id: 'b', text: '# B\n\n{{rules:objects/u2050.Gone/cost/money}}' },
    ], ctx);
    expect(book.problems.some((p) => p.includes('links to "nowhere"'))).toBe(true);
    expect(book.problems.some((p) => p.startsWith('b: '))).toBe(true);
  });
});
