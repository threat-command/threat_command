// The generated faction pages of the in-game help: they follow their design file and the rules, every cost is a rules token that names a real object, and a name the
// rules lack is a problem rather than a blank. The facts the rules hold (where a thing is built, what it requires, what upgrades it, what a mode unlocks) are read
// from the rules, so a rules change reaches the page with no edit to the design file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FACTIONS, parseFactionDoc } from '../lib/factionDocs';
import { factionPage, helpFactionFiles, objectId } from '../lib/helpFactions';
import type { RulesFiles } from '../lib/rulesFacts';
import { RulesFacts } from '../lib/rulesFacts';
import { REPO } from './helpers';

const rawDesign = (slug: string): Record<string, unknown> => JSON.parse(readFileSync(join(REPO, 'docs/skins/2050', `${slug}.json`), 'utf8')) as Record<string, unknown>;
const KINDS = ['objects', 'commands', 'commandSets', 'upgrades', 'specialPowers', 'sciences', 'factions', 'armors', 'weapons'];
/** The rules the repo ships, read from their files (what the build checks its tokens and facts against). */
const committed = (): Record<string, { entries: Record<string, any>[] }> => // eslint-disable-line @typescript-eslint/no-explicit-any
  Object.fromEntries(KINDS.map((k) => [k, JSON.parse(readFileSync(join(REPO, `content/packs/u2050-rules/rules/${k}.json`), 'utf8')) as { entries: Record<string, any>[] }])); // eslint-disable-line @typescript-eslint/no-explicit-any
const committedReport = JSON.parse(readFileSync(join(REPO, 'content/packs/u2050-rules/draft-report.json'), 'utf8')) as { notEncoded: { abilities: { id: string; ability: string; reason: string }[] } };
const facts = (files: RulesFiles = committed()): RulesFacts => new RulesFacts(files);
const argentPage = (files?: RulesFiles, raw: Record<string, unknown> = rawDesign('argent')): string => factionPage(parseFactionDoc('argent', raw), facts(files), []);
/** Moves a button off the Foundry's own set and every set a general swaps in for it (`Set_Foundry_<General>`) onto the Flight Deck's: a button left on any of them is still a button. */
const moveFromFoundry = (files: ReturnType<typeof committed>, command: string): void => {
  const slotsOf = (id: string): { slot: number; command: string }[] => files['commandSets']!.entries.find((e) => e['id'] === id)!['slots'];
  let moved = 0;
  for (const e of files['commandSets']!.entries) {
    if (e['id'] !== 'u2050.Set_Foundry' && !String(e['id']).startsWith('u2050.Set_Foundry_')) continue;
    const at = (e['slots'] as { command: string }[]).findIndex((x) => x.command === command);
    if (at !== -1) { slotsOf('u2050.Set_FlightDeck').push(...(e['slots'] as { slot: number; command: string }[]).splice(at, 1)); moved += 1; }
  }
  expect(moved).toBeGreaterThan(0);
};
const entryOf = (files: ReturnType<typeof committed>, id: string): Record<string, any> => files['objects']!.entries.find((e) => e['id'] === id)!; // eslint-disable-line @typescript-eslint/no-explicit-any
/** The lines of one entry of a generated page: from its `### Name` heading to the next. */
const section = (page: string, heading: string): string => { const m = new RegExp(`^### ${heading}( \\{\\{art:[^}]+\\}\\})?\\n`, 'm').exec(page); if (m === null) return ''; return page.slice(m.index, page.indexOf('\n### ', m.index + 1)); };

describe('faction help pages', () => {
  it('builds a page for every faction and an index, with no problem against the committed rules', () => {
    const out = helpFactionFiles(REPO, { files: committed(), notEncodedAbilities: committedReport.notEncoded.abilities });
    expect(out.problems).toEqual([]);
    for (const slug of FACTIONS) expect(out.files.has(`content/help/u2050/factions/${slug}.md`)).toBe(true);
    expect(out.files.has('content/help/u2050/factions.md')).toBe(true);
  });

  it('writes a Warden cost as a rules token, not a number', () => {
    const page = argentPage();
    expect(page).toContain('{{rules:objects/u2050.Warden/cost/money|money}}');
    expect(page).not.toMatch(/\*\*Cost\*\* \d/);
  });

  it('prints a scrap-priced unit (the Heap) in scrap, not money', () => {
    const fray = factionPage(parseFactionDoc('fray', rawDesign('fray')), facts(), []);
    const line = section(fray, 'Heap').split('\n').find((l) => l.startsWith('**Cost**'))!;
    expect(line).toContain('{{rules:objects/u2050.Heap/components/ab.HeapScrapPrice.0/config/scrap}} scrap');
    expect(line).not.toContain('|money');
  });

  it('follows the design file: a changed ability changes the page, with no help edit', () => {
    const raw = rawDesign('argent');
    const before = argentPage(undefined, raw);
    const units = raw['units'] as { slug: string; abilities: string[] }[];
    const warden = units.find((u) => u.slug === 'warden');
    expect(warden).toBeDefined();
    warden!.abilities = [...warden!.abilities, 'Test ability added by the design'];
    const after = argentPage(undefined, raw);
    expect(after).not.toBe(before);
    expect(after).toContain('- Test ability added by the design');
    expect(before).not.toContain('Test ability added by the design');
  });

  it('follows the design file: a building renamed to another shipped building points its cost at that object', () => {
    const raw = rawDesign('argent');
    const structures = raw['structures'] as { name: string }[];
    structures[0]!.name = 'Fusion Plant';
    const problems: string[] = [];
    const page = factionPage(parseFactionDoc('argent', raw), facts(), problems);
    expect(page).toContain('{{rules:objects/u2050.FusionPlant/cost/money|money}}');
    expect(problems).toEqual([]);
  });

  it('reports a unit the rules do not have, and writes no token for it', () => {
    const raw = rawDesign('argent');
    const units = raw['units'] as { name: string }[];
    units[0]!.name = 'Phantom Walker';
    const problems: string[] = [];
    const page = factionPage(parseFactionDoc('argent', raw), facts(), problems);
    expect(problems).toEqual(['help factions/argent unit "Phantom Walker": no object "u2050.PhantomWalker" in the rules for "Phantom Walker"']);
    expect(page).not.toContain('u2050.PhantomWalker');
  });

  it('names each unit\'s and building\'s picture in its heading, by its rules object', () => {
    const page = argentPage();
    expect(page).toContain('### Warden {{art:u2050.Warden}}\n');
    expect(page).toContain('### Command Hub {{art:u2050.CommandHub}}\n');
    const headings = page.split('\n').filter((l) => l.startsWith('### '));
    expect(headings.length).toBe(36); // (the generals and promotions are `##` sections: no entry of their own)
    expect(headings.filter((l) => !/ \{\{art:u2050\.[A-Za-z]+\}\}$/.test(l))).toEqual([]);
  });

  it('names rules objects the way the shipped packs do', () => {
    expect(objectId('Command Hub')).toBe('u2050.CommandHub');
    expect(objectId('Supply Yard')).toBe('u2050.SupplyYard');
  });

  it('lists how the Null Directive plays from its design file, with no modes (it has generals, N8)', () => {
    const page = factionPage(parseFactionDoc('null-directive', rawDesign('null-directive')), facts(), []);
    expect(page).not.toContain('## Modes');
    expect(page).toContain('Lattice Protocol (Grid general): ');
    expect(page).toContain('## How it plays');
  });
});

describe('the facts of the rules reach the page with no edit to the design file', () => {
  it('prints where each unit is built, what it requires and its kind, from the rules', () => {
    const page = argentPage();
    expect(section(page, 'Wraith')).toContain('**Kind** Infantry · **Built at** Muster Point · **Requires** Ops Center');
    expect(section(page, 'Foundry')).toContain('**Built by** Mason · **Requires** Muster Point · **Counts for victory**');
    expect(section(page, 'Forward Relay')).toContain('**Requires** Netrunner'); // a general's unit: the Netrunner upgrade, not a lobby mode
  });

  it('a changed prerequisite shows on the page: the Wraith needs the Foundry instead of the Ops Center', () => {
    const files = committed();
    entryOf(files, 'u2050.Wraith')['prerequisites'] = [{ anyOfObjects: ['u2050.Foundry'] }];
    expect(section(argentPage(files), 'Wraith')).toContain('**Requires** Foundry\n');
    expect(section(argentPage(), 'Wraith')).not.toContain('**Requires** Foundry\n');
  });

  it('a button moved to another building shows on the page: the Sabre built at the Flight Deck', () => {
    const files = committed();
    const slots = (id: string): { slot: number; command: string }[] => files['commandSets']!.entries.find((e) => e['id'] === id)!['slots'];
    const foundry = slots('u2050.Set_Foundry');
    const at = foundry.findIndex((s) => s.command === 'u2050.Cmd_TrainSabre');
    expect(at).toBeGreaterThanOrEqual(0);
    slots('u2050.Set_FlightDeck').push(...foundry.splice(at, 1));
    expect(section(argentPage(files), 'Sabre')).toContain('**Built at** Flight Deck');
    expect(section(argentPage(), 'Sabre')).toContain('**Built at** Foundry');
  });

  it('an upgrade moved to another building shows in the upgrade list, with its cost as a token', () => {
    expect(argentPage()).toContain('- **Tungsten Rounds** (Foundry, {{rules:upgrades/u2050.Upgrade_TungstenRounds/cost/money|money}}):');
    const files = committed();
    moveFromFoundry(files, 'u2050.Cmd_UpgradeTungstenRounds');
    expect(argentPage(files)).toContain('- **Tungsten Rounds** (Flight Deck, {{rules:upgrades/u2050.Upgrade_TungstenRounds/cost/money|money}}):');
  });

  it('what upgrades a unit and what a building researches come from the rules', () => {
    const page = argentPage();
    expect(section(page, 'Dart')).toContain('**Upgraded by:** Tungsten Rounds ({{rules:upgrades/u2050.Upgrade_TungstenRounds/cost/money|money}})');
    expect(section(page, 'Ops Center')).toContain('**Researches:** Seer Lenses (');
    const fray = factionPage(parseFactionDoc('fray', rawDesign('fray')), facts(), []);
    expect(section(fray, 'Hail')).toContain('**Scrap kits:** Flak Pod ({{rules:objects/u2050.Hail/components/scrapKits/config/kits/0/scrap}} scrap), Weld Rig (');
    expect(section(fray, 'Hail')).toContain('fitted at Chop Shop, War Rig or Tinker');
  });

  it('a power says what it needs: its promotion rank and points, or the upgrade that unlocks it', () => {
    const page = argentPage();
    // Blind comes from a promotion card, a different rank on each ladder (generals.json): the page says which, read from the rules' card sciences
    expect(page).toContain('- **Blind** (promotion card: rank 2 for Skyward and Standard, rank 3 for Netrunner, rank 4 for Hardlight; from Command Hub):');
    expect(page).not.toContain('Science_Blind/purchaseCost');
    expect(page).toContain('- **Mesh Hack** (needs Mesh Uplink ({{rules:upgrades/u2050.Upgrade_MeshUplink/cost/money|money}}); from Command Hub):');
  });

  it('each faction page says what each mode gives: one line per mode, "Name: sentence", from the design words and the rules facts', () => {
    const out = helpFactionFiles(REPO, { files: committed(), notEncodedAbilities: committedReport.notEncoded.abilities });
    expect(out.problems).toEqual([]);
    const modeLines = (slug: string): string[] => out.files.get(`content/help/u2050/factions/${slug}.md`)!.split('\n').filter((l) => /^- \*\*(Defensive|Aggressive):\*\*/.test(l));
    // Argent has generals in place of modes: no mode lines, and a Generals section instead
    expect(modeLines('argent')).toEqual([]);
    expect(out.files.get('content/help/u2050/factions/argent.md')).toContain('\n## Generals\n');
    expect(out.files.get('content/help/u2050/factions/argent.md')).not.toContain('\n## Modes\n');
    // Kiln too: its three generals (Ironclad, Host, Firestorm) took the place of its two modes
    expect(modeLines('kiln')).toEqual([]);
    expect(out.files.get('content/help/u2050/factions/kiln.md')).toContain('\n## Generals\n');
    expect(out.files.get('content/help/u2050/factions/kiln.md')).not.toContain('\n## Modes\n');
    expect(modeLines('fray')).toEqual([]);
    expect(out.files.get('content/help/u2050/factions/fray.md')).toContain('\n## Generals\n');
    expect(out.files.get('content/help/u2050/factions/fray.md')).not.toContain('\n## Modes\n');
    expect(modeLines('null-directive')).toEqual([]); // N8: the Null Directive has generals, no modes (the Lattice and the Herald are the Grid general's)
    expect(out.files.get('content/help/u2050/factions/null-directive.md')).not.toContain('\n## Modes\n');
    for (const slug of FACTIONS) for (const l of modeLines(slug)) {
      expect(l, l).not.toMatch(/Changes |Unlocks /);
      expect(l.slice('- **Defensive:** '.length).split(': ').length, l).toBeGreaterThan(1); // the reader splits once on the first ": ", so the name has none
    }
  });

  it('a rules change of the gated unit moves the mode line: a second Null Directive unit behind Aggressive mode adds where it is built to the line the design file words', () => {
    // every faction took generals in place of modes; the page builder still builds a mode line from the rules, which this exercises on the Null Directive's page
    const files = committed();
    const line = (f: ReturnType<typeof committed>): string => factionPage(parseFactionDoc('null-directive', rawDesign('null-directive')), facts(f), []).split('\n').find((l) => l.startsWith('- **Aggressive:**'))!;
    const builtAt = (l: string): number => l.split('Built at').length - 1;
    // N8: no unit of the shipped rules is behind a mode any more: the test puts the Stalker behind Aggressive mode first, then the Ripper
    entryOf(files, 'u2050.Stalker')['prerequisites'] = [{ upgrade: 'u2050.Upgrade_ModeAggressive' }];
    const before = line(files);
    entryOf(files, 'u2050.Ripper')['prerequisites'] = [{ upgrade: 'u2050.Upgrade_ModeAggressive' }];
    const after = line(files);
    expect(before).toContain('Stalker: ');
    expect(builtAt(after)).toBe(builtAt(before) + 1);
    expect(after).not.toMatch(/Changes |Unlocks /);
  });

  it('a unit the rules gate by a mode and the design file has no words for is a build problem, not a silent "Changes X"', () => {
    const files = committed();
    entryOf(files, 'u2050.Sabre')['prerequisites'] = [{ upgrade: 'u2050.Upgrade_ModeAggressive' }];
    const raw = rawDesign('argent');
    const sabre = (raw['units'] as { slug: string; concept?: string }[]).find((u) => u.slug === 'sabre')!;
    delete sabre.concept;
    const problems: string[] = [];
    factionPage(parseFactionDoc('argent', raw), facts(files), problems);
    expect(problems.join('\n')).toContain('the rules say it unlocks Sabre and the design file has no concept for it');
    const changed = committed();
    entryOf(changed, 'u2050.Sabre')['components'].push({ key: 'x.0', type: 'upgrade.weaponBonus', config: { triggeredBy: ['u2050.Upgrade_ModeDefensive'] } });
    const problems2: string[] = [];
    factionPage(parseFactionDoc('argent', rawDesign('argent')), facts(changed), problems2);
    expect(problems2.join('\n')).toContain('the rules say it changes Sabre and none of its design ability lines is tagged "(Defensive mode)"');
  });
});
