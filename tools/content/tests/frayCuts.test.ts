// Fray cuts (cards C3 star and C6 "Roster size"). The Scrapyard: the building is gone from the game and its Sell Scrap toggle lives on the Chop Shop. The Barricade: the wall segment is gone and the Tank Trap is
// the Fray's one wall. The checks read the built ruleset and the
// computer's compiled plan, with the numbers written out. (Its art, icon, voice and sound files stay in their packs, unused: nothing here touches them.)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import { entriesOf, objectOf, REPO, toolchain } from './helpers';

type Any = Record<string, any>;
const { built, all, models } = toolchain();
const fray = models.find((m) => m.slug === 'fray')!;
const set = (id: string): Any => entriesOf(built, 'commandSets').find((s) => s['id'] === id) as Any;

describe('the Scrapyard is cut', () => {
  it('has no template, no build button, no command set, no power and no roster entry in the built rules', () => {
    expect(entriesOf(built, 'objects').map((o) => String(o['id'])).filter((id) => /Scrapyard|Bazaar/.test(id))).toEqual([]);
    expect(entriesOf(built, 'commands').map((c) => String(c['id'])).filter((id) => /Scrapyard/.test(id))).toEqual([]);
    expect(entriesOf(built, 'commandSets').map((c) => String(c['id'])).filter((id) => /Scrapyard/.test(id))).toEqual([]);
    expect(entriesOf(built, 'specialPowers').map((c) => String(c['id'])).filter((id) => /Scrapyard/.test(id))).toEqual([]);
    expect(built.roster.objects.filter((id) => /Scrapyard/.test(id))).toEqual([]);
    expect(fray.entries.map((e) => e.name)).not.toContain('Scrapyard');
    const tinker = set('u2050.Set_Tinker').slots.map((s: Any) => s.command as string);
    expect(tinker.filter((c) => /Scrapyard/.test(c))).toEqual([]);
  });

  it('is named in no generated file: the rules, the strings, the roster, the Field Manual, the computer roster page', () => {
    const named = [...all.files.entries()].filter(([, text]) => /Scrapyard|u2050\.Bazaar/.test(text)).map(([path]) => path);
    // the art binding file keeps listing the unused Bazaar art of the release; nothing else may name the building
    expect(named.filter((p) => !p.endsWith('unit-bindings.json'))).toEqual([]);
  });

  it("the Fray computer's plan neither builds nor names it", () => {
    const plan = (entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[]).find((p) => p.id === fray.id) as unknown as Any;
    expect(JSON.stringify(plan)).not.toMatch(/Scrapyard|Bazaar/);
    const order = JSON.parse(readFileSync(join(REPO, 'tools/content/ai/build-orders/fray.json'), 'utf8')) as { buildList: { slug: string }[]; steps: { slug: string }[] };
    expect([...order.buildList, ...order.steps].map((s) => s.slug)).not.toContain('bazaar');
  });
});

describe('Sell Scrap on the Chop Shop', () => {
  it('is the same toggle with the same numbers: 10 scrap a second above a reserve of 300, 0.3 money each, off at the start', () => {
    const shop = objectOf(built, 'u2050.ChopShop');
    const ex = shop['components'].find((c: Any) => c.type === 'exchange').config;
    expect(ex.source).toBe('scrap');
    expect(ex.rate).toBe(0.3);
    expect(ex.reserve).toBe(300);
    expect(ex.perSecond).toBe(10);
    expect(ex.periodSeconds).toBe(1);
    expect(ex.specialPower).toBe('u2050.Ability_ChopShopSellScrap');
    const power = entriesOf(built, 'specialPowers').find((p) => p['id'] === 'u2050.Ability_ChopShopSellScrap') as Any;
    expect(power).toBeDefined();
    expect(shop['components'].some((c: Any) => c.type === 'autoDeposit')).toBe(false);
  });

  it('has its button on the Chop Shop bar, beside the units it builds, with Rally and Sell still on it', () => {
    const slots = set('u2050.Set_ChopShop').slots as { slot: number; command: string }[];
    expect(slots.some((s) => s.command === 'u2050.Cmd_ChopShopSellScrap')).toBe(true);
    expect(slots.some((s) => s.command === 'u2050.Cmd_Rally')).toBe(true);
    expect(slots.some((s) => s.command === 'u2050.Cmd_Sell')).toBe(true);
    const cmd = entriesOf(built, 'commands').find((c) => c['id'] === 'u2050.Cmd_ChopShopSellScrap') as Any;
    expect([cmd['action'], cmd['specialPower']]).toEqual(['specialPower', 'u2050.Ability_ChopShopSellScrap']);
  });
});

describe('the Barricade is cut', () => {
  it('has no template, no build button, no strings and no roster entry in the built rules; the Tinker builds the Tank Trap and nothing else of that name', () => {
    expect(entriesOf(built, 'objects').map((o) => String(o['id'])).filter((id) => /Barricade/.test(id))).toEqual([]);
    expect(entriesOf(built, 'commands').map((c) => String(c['id'])).filter((id) => /Barricade/.test(id))).toEqual([]);
    expect(built.roster.objects.filter((id) => /Barricade/.test(id))).toEqual([]);
    expect(fray.entries.map((e) => e.name)).not.toContain('Barricade');
    const tinker = set('u2050.Set_Tinker').slots.map((s: Any) => s.command as string);
    expect(tinker.filter((c) => /Barricade/.test(c))).toEqual([]);
    expect(tinker).toContain('u2050.Cmd_BuildTankTrap');
    expect(entriesOf(built, 'objects').map((o) => String(o['id']))).toContain('u2050.TankTrap');
  });

  it('is named in no generated file but the art bindings (its art, and its audio events, stay in their packs unused)', () => {
    const named = [...all.files.entries()].filter(([, text]) => /Barricade/.test(text)).map(([path]) => path);
    expect(named.filter((p) => !p.endsWith('unit-bindings.json'))).toEqual([]);
  });

  it("the Fray computer's plan neither builds nor names it", () => {
    const plan = (entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[]).find((p) => p.id === fray.id) as unknown as Any;
    expect(JSON.stringify(plan)).not.toMatch(/Barricade/);
    const order = JSON.parse(readFileSync(join(REPO, 'tools/content/ai/build-orders/fray.json'), 'utf8')) as { notBuilt: unknown[]; walls: { slug: string }[]; buildList: { slug: string }[]; steps: { slug: string }[] };
    expect(JSON.stringify(order)).not.toMatch(/barricade/i);
    expect(order.walls.map((w) => w.slug)).toEqual(['tank-trap']);
  });
});

// Card C6 "Upgrade, cut three", the third cut: the Argent Sweeper (a hidden, unbuildable, unarmed infantry that never had a working job: no 2050 weapon leaves a field to clear). Its art, icon, voice and sound files stay on disk, unused.
describe('the Sweeper is cut', () => {
  it('has no template, no Train button and no roster entry in the built rules, and no entry in the Argent document', () => {
    expect(entriesOf(built, 'objects').map((o) => String(o['id'])).filter((id) => /Sweeper/.test(id))).toEqual([]);
    expect(entriesOf(built, 'commands').map((c) => String(c['id'])).filter((id) => /Sweeper/.test(id))).toEqual([]);
    expect(built.roster.objects.filter((id) => /Sweeper/.test(id))).toEqual([]);
    expect(built.report.hidden.map((h) => h.id).filter((id) => /Sweeper/.test(id))).toEqual([]);
    const argent = models.find((m) => m.slug === 'argent')!;
    expect(argent.entries.map((e) => e.name)).not.toContain('Sweeper');
  });

  it('is named in no generated file but the art bindings (its art, and its audio events, stay in their packs unused)', () => {
    const named = [...all.files.entries()].filter(([, text]) => /Sweeper/.test(text)).map(([path]) => path);
    expect(named.filter((p) => !p.endsWith('unit-bindings.json'))).toEqual([]);
  });

  // The roster baseline is left out on purpose: it is frozen and only grows (rosterMap.test.ts), and it keeps the Barricade and Scrapyard pairs too.
  it('is named in none of the hand-kept lists (unit-guide notes, help left-out list, footprints, icon index) or the Argent assignments and document', () => {
    for (const f of ['tools/unit-guide/notes.json', 'tools/content/help-known-faults.json', 'tools/content/footprints.json', 'apps/game/src/ui/theme2050/iconIndex.json', 'tools/content/assignments.json', 'docs/skins/2050/argent.json']) {
      expect(readFileSync(join(REPO, f), 'utf8'), f).not.toMatch(/sweeper/i);
    }
  });

  it("no faction's computer plan or build order names it", () => {
    for (const p of entriesOf(built, 'skirmishAi') as unknown as Any[]) expect(JSON.stringify(p), String(p['id'])).not.toMatch(/Sweeper/);
    for (const f of ['argent', 'kiln', 'fray', 'null-directive']) {
      expect(readFileSync(join(REPO, `tools/content/ai/build-orders/${f}.json`), 'utf8'), f).not.toMatch(/sweeper/i);
    }
  });
});
