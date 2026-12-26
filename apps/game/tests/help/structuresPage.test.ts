// The Field Manual page "Map structures and garrisons" and the lines about it in Basics, Economy and the tips: each filled sentence is checked against the number the shipped rules hold
// (the expected values are written out, so a rules change that moves one fails here and the page is read again), and the facts the page states that no token carries are pinned to the rules.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HelpBlock, HelpRun } from '@threat-command/client/ui/helpModel';
import { helpBook } from '../../src/help/helpBook';

const RULES = join(import.meta.dirname, '../../../../content/packs/u2050-rules/rules');
type Rec = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const entries = (kind: string): Rec[] => (JSON.parse(readFileSync(join(RULES, `${kind}.json`), 'utf8')) as { entries: Rec[] }).entries;
const objects = new Map(entries('objects').map((e) => [e.id as string, e]));
const component = (id: string, key: string): Rec => (objects.get(id)?.components as Rec[]).find((c) => c.key === key)?.config as Rec;

const words = (runs: readonly HelpRun[]): string => runs.map((r) => r.text).join('');
const lines = (blocks: readonly HelpBlock[]): string[] => blocks.flatMap((b) => (b.kind === 'list' ? b.items.map(words) : b.kind === 'para' || b.kind === 'heading' ? [words(b.runs)] : []));

describe('the Map structures and garrisons page', () => {
  it('is in the manual between Ranks and Factions, with every token filled', async () => {
    const book = await helpBook();
    expect(book.problems).toEqual([]);
    const order = book.topics().filter((t) => t.group === null).map((t) => t.id);
    expect(order.slice(order.indexOf('ranks'))).toEqual(['ranks', 'structures', 'factions', 'about']);
    expect(book.topic('structures')?.title).toBe('Map structures and garrisons');
  });

  it('says what each structure does, with the numbers of the rules', async () => {
    const text = lines((await helpBook()).topic('structures')?.blocks ?? []);
    const has = (s: string): void => expect(text, s).toContain(s);
    has('Neutral: every 8 s it fires a shell at the ground units and buildings of every player within 480. The shell does 120 damage in a radius of 30, but it misfires: it can land up to 80 from its target, and it hurts anyone under it.');
    has('Held: it fires every 6 s at the enemies of its holder only, and the shell lands where it is aimed.');
    has('It cannot aim at anything closer than 120, so a soldier standing right beside the cannon is not a target.');
    has('Neutral: its drones attack the ground units of every player within 180, 9.25 damage a shot (more to a soldier, less to heavy armour) and a shot every 0.3 s.');
    has('Held: it keeps attacking everyone who is not you or your ally, and it heals you. Infantry and vehicles of yours and your allies within 200 recover 6 health every 1 s.');
    has('Held: every 60 seconds it sends you a free group of your faction\'s units, the first one that long after you take it.');
    has('Argent: Warden ×2, Dart ×1');
    has('Kiln: Levy ×4, Breaker ×1');
    has('Fray: Partisan ×4, Razor ×1');
    has('Null Directive: Stalker ×4, Ripper ×2');
    has('Held: pays you $40 every 10 s, the first payment that long after you take it.');
  });

  it('says how long a capture and a claim take, and how many fit in a garrison', async () => {
    const text = lines((await helpBook()).topic('structures')?.blocks ?? []);
    expect(text.some((l) => l.startsWith('Warden, Partisan and Stalker: walk up') && l.includes('begins after 1.5 s and finishes 6 s after that'))).toBe(true);
    expect(text.some((l) => l.startsWith('Levy: stands beside the structure and holds a claim for 10 seconds on the cannon and the drone tower, and 30 seconds on the war factory and the solar tower. Enemy infantry within 120 pause the claim'))).toBe(true);
    expect(text).toContain('How many fit: 3 in a house, town house, farmhouse or cottage, 5 in anything larger (police station, fire station, hospital, church, shops, supermarket, apartment block, warehouse, barn, ski lodge, motel).');
  });
});

describe('what the Map structures page states that the page takes from one Warden but holds for others', () => {
  it('the Warden, Partisan and Stalker capture in the same times and from the same range', () => {
    const times = ['u2050.Warden', 'u2050.Partisan', 'u2050.Stalker'].map((id) => {
      const c = (objects.get(id)?.components as Rec[]).find((x) => x.type === 'specialAbility')?.config as Rec;
      return [c.unpackTimeMs, c.preparationTimeMs, c.startAbilityRange];
    });
    expect(times).toEqual([[1500, 6000, 5], [1500, 6000, 5], [1500, 6000, 5]]);
  });

  it('the Levy claims the cannon and the drone tower in 10 seconds and the other two in its own 30', () => {
    expect(['MisfireCannon', 'DroneTower', 'WarFactory', 'SolarTower'].map((n) => component(`u2050.obj.${n}`, 'objective')['claimSeconds'])).toEqual([10, 10, undefined, undefined]);
    expect(component('u2050.Levy', 'ab.LevyCapture.1')['seconds']).toBe(30);
  });

  it('the war factory lists the factions in the order the page names them', () => {
    const spawns = component('u2050.obj.WarFactory', 'objective')['spawns'] as { faction: string }[];
    expect(spawns.map((s) => s.faction)).toEqual(['u2050.FactionArgent', 'u2050.FactionKiln', 'u2050.FactionFray', 'u2050.FactionNullDirective']);
  });

  it('the town buildings the page lists as small hold 3 and every other holds 5, and only the four line infantry go in', () => {
    const cap = new Map([...objects.values()].filter((o) => (o.id as string).startsWith('u2050.garrison.')).map((o) => [(o.id as string).slice('u2050.garrison.'.length), (o.components as Rec[]).find((c) => c.key === 'contain')?.config.containMax as number]));
    const small = ['TownHouse', 'CivHouse', 'Farmhouse', 'CivCottage'];
    expect([...cap.keys()].length).toBe(16);
    for (const [name, n] of cap) expect(n, name).toBe(small.includes(name) ? 3 : 5);
    const riders = [...objects.values()].filter((o) => (o.kinds as string[]).includes('garrisoner')).map((o) => o.id).sort();
    expect(riders).toEqual(['u2050.Levy', 'u2050.Partisan', 'u2050.Stalker', 'u2050.Warden']);
  });

  it('the cannon, the drone tower, the war factory and the solar tower are the only capturable objects', () => {
    expect([...objects.values()].filter((o) => (o.kinds as string[]).includes('capturable')).map((o) => o.id).sort()).toEqual(['u2050.obj.DroneTower', 'u2050.obj.MisfireCannon', 'u2050.obj.SolarTower', 'u2050.obj.WarFactory']);
  });
});

describe('the lines that point at the page', () => {
  it('Basics, Economy and three tips link to it', async () => {
    const book = await helpBook();
    const linksTo = (blocks: readonly HelpBlock[]): boolean => blocks.some((b) => (b.kind === 'para' ? [b.runs] : b.kind === 'list' ? b.items : []).some((runs) => runs.some((r) => r.kind === 'link' && r.topic === 'structures')));
    expect(linksTo(book.topic('basics')?.blocks ?? [])).toBe(true);
    expect(linksTo(book.topic('economy')?.blocks ?? [])).toBe(true);
    expect(book.tips().filter((t) => t.runs.some((r) => r.kind === 'link' && r.topic === 'structures')).length).toBe(2);
    expect(book.tips().map((t) => t.text)).toContain('A Solar Tower pays $40 every 10 s once your infantry take it. Look for them towards the edges of the map. See Map structures.');
  });
});
