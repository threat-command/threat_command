// The Generals and Promotions sections of the Argent Field Manual page, and the notes on the entries a general adds or gives up: all generated from tools/content/generals.json and the
// built rules (lib/helpGenerals.ts). A general, a ladder rank or a card missing from the page fails here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveRulesToken } from '../../../packages/client/src/ui/helpModel';
import { loadFactionDoc } from '../lib/factionDocs';
import { CARD_RANKS, loadGenerals } from '../lib/generals';
import { factionPage, helpFactionFiles } from '../lib/helpFactions';
import type { RulesFiles } from '../lib/rulesFacts';
import { RulesFacts } from '../lib/rulesFacts';
import { REPO } from './helpers';

const KINDS = ['objects', 'commands', 'commandSets', 'upgrades', 'specialPowers', 'sciences', 'factions', 'armors', 'weapons'];
const committed = (): Record<string, { entries: Record<string, any>[] }> => // eslint-disable-line @typescript-eslint/no-explicit-any
  Object.fromEntries(KINDS.map((k) => [k, JSON.parse(readFileSync(join(REPO, `content/packs/u2050-rules/rules/${k}.json`), 'utf8')) as { entries: Record<string, any>[] }])); // eslint-disable-line @typescript-eslint/no-explicit-any
const report = JSON.parse(readFileSync(join(REPO, 'content/packs/u2050-rules/draft-report.json'), 'utf8')) as { notEncoded: { abilities: { id: string; ability: string; reason: string }[] } };
const file = loadGenerals(REPO);
const doc = loadFactionDoc(REPO, 'argent');

const build = (files = committed(), generals = file, problems: string[] = []): string => factionPage(doc, new RulesFacts(files as RulesFiles), problems, {}, generals);
const pageOf = (faction: string): string => helpFactionFiles(REPO, { files: committed(), notEncodedAbilities: report.notEncoded.abilities }).files.get(`content/help/u2050/factions/${faction}.md`)!;
const page = (): string => pageOf('argent');
/** What the card is called on the page: its own label, else its key. */
const shown = (name: string): string => file.cards![name]!.label ?? name;
const section = (text: string, title: string): string => { const at = text.indexOf(`\n## ${title}\n`); const end = text.indexOf('\n## ', at + 1); return text.slice(at, end === -1 ? undefined : end); };
const entry = (text: string, name: string): string => { const at = text.indexOf(`\n### ${name} `); return text.slice(at, text.indexOf('\n### ', at + 1)); };

describe('the Argent page: Generals and Promotions from generals.json', () => {
  it('has a block for Standard and for every general, with its tagline and what it gives up', () => {
    const generals = section(page(), 'Generals');
    expect(generals).toContain('**Standard**');
    const argentGenerals = file.generals.filter((g) => g.faction === 'argent'); // F11: the file holds Fray's three too, on Fray's page
    expect(argentGenerals.map((g) => g.key)).toEqual(['skyward', 'hardlight', 'netrunner']);
    for (const g of argentGenerals) {
      expect(generals, g.key).toContain(`**${g.label}**\n\n${g.tagline}\n`);
      for (const slug of g.removes) expect(generals, `${g.key} gives up ${slug}`).toMatch(new RegExp(`\\*\\*Gives up\\*\\* [^\\n]*${doc.units.find((u) => u.slug === slug)!.name}`));
    }
    expect(generals).toContain('**Starts with** Talon and Stratos · **Gives up** Vigil, Longbow and Kite');
    expect(generals).toContain('**Starts with** Forward Relay · **Promotion cards add** Rookery (rank 2 card) · **Gives up** Vigil and Needle');
  });

  it('lists every ladder, every rank 2 to 5 and every card with its one-line text, and says one is kept per rank', () => {
    const promotions = section(page(), 'Promotions');
    expect(promotions).toContain('keep **one**');
    expect(file.ladders!.filter((l) => l.faction === 'argent').length).toBe(4);
    for (const ladder of file.ladders!.filter((l) => l.faction === 'argent')) {
      const label = ladder.general === null ? 'Standard' : file.generals.find((g) => g.key === ladder.general)!.label;
      const upTo = promotions.split(/\n(?=\*\*[A-Za-z]+ promotions\*\*\n)/).find((b) => b.startsWith(`**${label} promotions**`)) ?? '';
      expect(upTo, label).not.toBe('');
      for (const rank of CARD_RANKS) {
        expect(upTo, `${label} rank ${rank}`).toContain(`**Rank ${rank}: keep one of three**`);
        for (const name of ladder.ranks[rank]!) {
          const card = file.cards![name]!;
          const text = card.kind === 'power' && ladder.general !== null ? card.textByGeneral?.[ladder.general] ?? card.text : card.text;
          expect(upTo, `${label} rank ${rank} ${name}`).toContain(`- **${shown(name)}**: ${text}\n`);
        }
      }
    }
  });

  it('the Fray page lists its three generals and all four ladders, every rank and every card (a clashing key prints as its label), and says one is kept per rank (F12)', () => {
    const frayDoc = loadFactionDoc(REPO, 'fray');
    const fray = helpFactionFiles(REPO, { files: committed(), notEncodedAbilities: report.notEncoded.abilities }).files.get('content/help/u2050/factions/fray.md')!;
    const generals = section(fray, 'Generals');
    expect(generals).toContain('**Standard**');
    expect(file.generals.filter((g) => g.faction === 'fray').map((g) => g.key)).toEqual(['wreckers', 'ghost-cell', 'sky-rats']);
    for (const g of file.generals.filter((g) => g.faction === 'fray')) {
      expect(generals, g.key).toContain(`**${g.label}**\n\n${g.tagline}\n`);
      for (const slug of g.removes) expect(generals, `${g.key} gives up ${slug}`).toMatch(new RegExp(`\\*\\*Gives up\\*\\* [^\\n]*${frayDoc.units.find((u) => u.slug === slug)!.name}`));
    }
    expect(generals).toContain('**Starts with** Gnat');
    expect(generals).toContain('**Promotion cards add** Heap (rank 2 card)');
    expect(generals).toContain('**Promotion cards add** Mirage (rank 2 card)');
    const promotions = section(fray, 'Promotions');
    expect(promotions).toContain('keep **one**');
    const ladders = file.ladders!.filter((l) => l.faction === 'fray');
    expect(ladders.length).toBe(4);
    for (const ladder of ladders) {
      const label = ladder.general === null ? 'Standard' : file.generals.find((g) => g.key === ladder.general)!.label;
      const block = promotions.split(/\n(?=\*\*[A-Za-z ]+ promotions\*\*\n)/).find((b) => b.startsWith(`**${label} promotions**`)) ?? '';
      expect(block, label).not.toBe('');
      for (const rank of CARD_RANKS) {
        expect(block, `${label} rank ${rank}`).toContain(`**Rank ${rank}: keep one of three**`);
        for (const name of ladder.ranks[rank]!) {
          const card = file.cards![name]!;
          const text = card.kind === 'power' && ladder.general !== null ? card.textByGeneral?.[ladder.general] ?? card.text : card.text;
          expect(block, `${label} rank ${rank} ${name}`).toContain(`- **${card.label ?? name}**: ${text}\n`);
        }
      }
    }
    expect(promotions).toContain('- **Field Command**: '); // Fray Field Command and Ghost Cell Field Command both print as Field Command
    expect(promotions).not.toContain('**Fray Field Command**');
    expect(promotions).not.toContain('**Ghost Cell Seasoned Crews**');
  });

  it('marks each entry only a general fields, and each entry a general gives up', () => {
    const p = page();
    expect(entry(p, 'Talon')).toContain('\n*Skyward only: available from the start.*\n');
    expect(entry(p, 'Stratos')).toContain('\n*Skyward only: available from the start.*\n');
    expect(entry(p, 'Kite')).toContain('\n*Not fielded by Skyward.*\n');
    expect(entry(p, 'Canopy')).toContain('\n*Hardlight only: unlocked by a rank 2 promotion card.*\n');
    expect(entry(p, 'Forward Relay')).toContain('\n*Netrunner only: available from the start.*\n');
    expect(entry(p, 'Rookery')).toContain('\n*Netrunner only: unlocked by a rank 2 promotion card.*\n');
    expect(entry(p, 'Vigil')).toContain('\n*Not fielded by Skyward or Netrunner.*\n');
    expect(entry(p, 'Comet')).toContain('\n*Not fielded by Hardlight.*\n');
    expect(entry(p, 'Warden')).not.toMatch(/only:|Not fielded/);
  });

  it('prints a general\'s price, build-time and factor changes as rules tokens that read the rules', () => {
    const rules = committed();
    const lookup = (kind: string, id: string): unknown => rules[kind]?.entries.find((e) => e['id'] === id);
    const generals = section(page(), 'Generals');
    const tokens = [...generals.matchAll(/\{\{rules:([^}]+)\}\}/g)].map((m) => m[1]!);
    expect(tokens.length).toBe(8);
    const text = (spec: string): string => { const r = resolveRulesToken(spec, lookup); expect(r.ok, spec).toBe(true); return r.ok ? r.text : ''; };
    expect(text('upgrades/u2050.Upgrade_GeneralSkyward/playerEffects/cost/0/percent|change')).toBe('+10%');
    expect(text('upgrades/u2050.Upgrade_GeneralSkyward/playerEffects/factors/air.rearm|factor')).toBe('+33%');
    expect(text('upgrades/u2050.Upgrade_GeneralHardlight/playerEffects/cost/0/percent|change')).toBe('-20%');
    expect(text('upgrades/u2050.Upgrade_GeneralHardlight/playerEffects/buildTime/0/percent|change')).toBe('-20%');
    expect(text('upgrades/u2050.Upgrade_GeneralNetrunner/playerEffects/factors/mesh.reach|factor')).toBe('+25%');
    for (const t of tokens) text(t);
    expect(generals).toContain('Aircraft: health +15%'); // the one change the rules hold only as per-unit sums: as authored
  });

  it('a general or a card dropped from generals.json drops from the page, and a rules figure that disagrees with the file is a problem', () => {
    const fewer = { ...file, generals: file.generals.filter((g) => g.key !== 'hardlight'), ladders: file.ladders!.filter((l) => l.general !== 'hardlight') };
    const without = build(committed(), fewer);
    expect(without).not.toContain('**Hardlight**');
    expect(without).not.toContain('**Hardlight promotions**');
    expect(without).not.toContain('Not fielded by Hardlight');
    const rules = committed();
    rules['upgrades']!.entries.find((e) => e['id'] === 'u2050.Upgrade_GeneralNetrunner')!['playerEffects'].cost[0].percent = -10;
    const problems: string[] = [];
    build(rules, file, problems);
    expect(problems).toEqual(["help factions/argent general netrunner: the rules' cost change 0 of u2050.Upgrade_GeneralNetrunner is not the -25% generals.json says"]);
  });

  it('builds with no problem against the committed rules, and a faction the file gives no generals gets neither section', () => {
    const problems: string[] = [];
    build(committed(), file, problems);
    expect(problems).toEqual([]);
    const kiln = factionPage(loadFactionDoc(REPO, 'kiln'), new RulesFacts(committed() as RulesFiles), [], {}, file);
    expect(kiln).toContain('## Generals');
    const nd = factionPage(loadFactionDoc(REPO, 'null-directive'), new RulesFacts(committed() as RulesFiles), [], {}, file);
    expect(nd).toContain('## Generals'); // N8
    // a faction the file names no generals for gets neither section
    const bare = factionPage(loadFactionDoc(REPO, 'null-directive'), new RulesFacts(committed() as RulesFiles), [], {}, { ...file, generals: file.generals.filter((g) => g.faction !== 'null-directive'), ladders: (file.ladders ?? []).filter((l) => l.faction !== 'null-directive') });
    expect(bare).not.toContain('## Generals');
    expect(bare).not.toContain('## Promotions');
  });
});

describe('the Kiln page: Generals and Promotions from generals.json', () => {
  const kilnDoc = loadFactionDoc(REPO, 'kiln');
  const kilnGenerals = file.generals.filter((g) => g.faction === 'kiln');
  const kilnLadders = file.ladders!.filter((l) => l.faction === 'kiln');
  const kiln = (): string => pageOf('kiln');

  it('has a block for Standard and each of the three generals, with its tagline, starting units, card units and what it gives up', () => {
    const generals = section(kiln(), 'Generals');
    expect(generals).toContain('**Standard**');
    expect(kilnGenerals.map((g) => g.key)).toEqual(['ironclad', 'host', 'firestorm']);
    for (const g of kilnGenerals) {
      expect(generals, g.key).toContain(`**${g.label}**\n\n${g.tagline}\n`);
      for (const slug of g.removes) expect(generals, `${g.key} gives up ${slug}`).toMatch(new RegExp(`\\*\\*Gives up\\*\\* [^\\n]*${kilnDoc.units.concat(kilnDoc.structures).find((u) => u.slug === slug)!.name}`));
    }
    expect(generals).toContain('**Starts with** no new unit · **Promotion cards add** Crucible (rank 2 card) · **Gives up** Flint, Bison and Airstrip');
    expect(generals).toContain('**Starts with** Forge Crawler · **Promotion cards add** Stoker (rank 2 card) · **Gives up** Anvil and Pyre');
    expect(generals).toContain('**Starts with** no new unit · **Promotion cards add** Cinder (rank 2 card) · **Gives up** Hive and Blockhouse');
  });

  it('lists the four ladders (Standard, Ironclad, The Host, Firestorm), every rank 2 to 5, and every card under the name the player reads', () => {
    const promotions = section(kiln(), 'Promotions');
    expect(promotions).toContain('keep **one**');
    expect(kilnLadders.map((l) => l.general)).toEqual([null, 'ironclad', 'host', 'firestorm']);
    for (const ladder of kilnLadders) {
      const label = ladder.general === null ? 'Standard' : kilnGenerals.find((g) => g.key === ladder.general)!.label;
      const upTo = promotions.split(/\n(?=\*\*[A-Za-z ]+ promotions\*\*\n)/).find((b) => b.startsWith(`**${label} promotions**`)) ?? '';
      expect(upTo, label).not.toBe('');
      for (const rank of CARD_RANKS) {
        expect(upTo, `${label} rank ${rank}`).toContain(`**Rank ${rank}: keep one of three**`);
        expect(ladder.ranks[rank]!.length, `${label} rank ${rank}`).toBe(3);
        for (const name of ladder.ranks[rank]!) expect(upTo, `${label} rank ${rank} ${name}`).toContain(`- **${shown(name)}**: ${file.cards![name]!.text}\n`);
      }
    }
    // two cards share a printed name across ladders, and the page prints each under it
    expect(promotions).toContain('- **Long Barrels**: Ground vehicle weapons reach 15% further.\n');
    expect(promotions).toContain('- **Long Barrels**: Every weapon reaches 10% further.\n');
    expect(promotions).not.toContain('Ironclad Long Barrels');
  });

  it('has the capstone of each general at rank 5 and lists no old two-rank promotion block', () => {
    const rank5 = (key: string): string[] => kilnLadders.find((l) => l.general === key)!.ranks['5']!;
    expect(rank5('ironclad')).toContain('Unbroken');
    expect(rank5('host')).toContain('Total Mobilisation');
    expect(rank5('firestorm')).toContain('Firebreak');
    const p = kiln();
    expect(p).toContain('**Unbroken** (promotion card: rank 5 for Ironclad; from Command Bunker)');
    expect(p).toContain('**Total Mobilisation** (promotion card: rank 5 for Host; from Command Bunker)');
    expect(p).toContain('**Firebreak** (promotion card: rank 5 for Firestorm; from Command Bunker)');
    expect(p).not.toContain('**Level 1:**');
  });

  it('marks each entry only a general fields, and each entry a general gives up', () => {
    const p = kiln();
    expect(entry(p, 'Forge Crawler')).toContain('\n*The Host only: available from the start.*\n');
    expect(entry(p, 'Stoker')).toContain('\n*The Host only: unlocked by a rank 2 promotion card.*\n');
    expect(entry(p, 'Crucible')).toContain('\n*Ironclad only: unlocked by a rank 2 promotion card.*\n');
    expect(entry(p, 'Cinder')).toContain('\n*Firestorm only: unlocked by a rank 2 promotion card.*\n');
    expect(entry(p, 'Anvil')).toContain('\n*Not fielded by The Host.*\n');
    expect(entry(p, 'Flint')).toContain('\n*Not fielded by Ironclad.*\n');
    expect(entry(p, 'Levy')).not.toMatch(/only:|Not fielded/);
  });

  it('builds with no problem against the committed rules', () => {
    const problems: string[] = [];
    factionPage(kilnDoc, new RulesFacts(committed() as RulesFiles), problems, {}, file);
    expect(problems).toEqual([]);
  });
});

describe('the Null Directive page: Generals and Promotions from generals.json', () => {
  const nullDoc = loadFactionDoc(REPO, 'null-directive');
  const nullPage = factionPage(nullDoc, new RulesFacts(committed() as RulesFiles), [], {}, file);

  it('has a block for Standard and each of the three generals, what each starts with and gives up, and no Modes section', () => {
    const generals = section(nullPage, 'Generals');
    expect(file.generals.filter((g) => g.faction === 'null-directive').map((g) => g.key)).toEqual(['swarm', 'colossus', 'grid']);
    expect(generals).toContain('**Standard**');
    expect(generals).toContain('**Starts with** no new unit · **Promotion cards add** Batch (rank 2 card) · **Gives up** Mandate and Auger');
    expect(generals).toContain('**Starts with** no new unit · **Promotion cards add** Decree (rank 2 card) · **Gives up** Ripper and Spindle');
    expect(generals).toContain('**Starts with** Herald · **Promotion cards add** Lien (rank 2 card) · **Gives up** Auger and Phalanx');
    expect(nullPage).not.toContain('## Modes');
  });

  it('lists the four ladders (Standard and the three generals), three cards at each of ranks 2 to 5, and the four Stalker Firmware keys and three Field Command keys print the one name', () => {
    const promotions = section(nullPage, 'Promotions');
    const ladders = file.ladders!.filter((l) => l.faction === 'null-directive');
    expect(ladders.map((l) => l.general)).toEqual([null, 'swarm', 'colossus', 'grid']);
    for (const ladder of ladders) {
      const label = ladder.general === null ? 'Standard' : file.generals.find((g) => g.key === ladder.general)!.label;
      const block = promotions.split(/\n(?=\*\*[A-Za-z]+ promotions\*\*\n)/).find((b) => b.startsWith(`**${label} promotions**`)) ?? '';
      expect(block, label).not.toBe('');
      for (const rank of CARD_RANKS) {
        expect(block, `${label} rank ${rank}`).toContain(`**Rank ${rank}: keep one of three**`);
        expect(ladder.ranks[rank], `${label} rank ${rank}`).toHaveLength(3);
        for (const name of ladder.ranks[rank]!) expect(block, `${label} rank ${rank} ${name}`).toContain(`- **${file.cards![name]!.label ?? name}**: ${file.cards![name]!.text}\n`);
      }
    }
    expect(promotions).toContain('- **Stalker Firmware**: Stalkers and Rippers you build start Veteran');
    expect(promotions).toContain('- **Field Command**: Every unit you build starts Veteran');
    expect(promotions).toContain('- **Reactor Overclock**: ');
    for (const key of ['Swarm Stalker Firmware', 'Colossus Stalker Firmware', 'Grid Stalker Firmware', 'Null Field Command', 'Swarm Field Command', 'Grid Field Command', 'Null Long Optics']) expect(promotions, key).not.toContain(`**${key}**`);
  });
});
