// Per-entry tuning (tools/content/tuning.json, review step 2 task K2), the weapon slot form of assignments.json, and the two build errors that keep an upgrade from silently losing its targets.
import { describe, expect, it } from 'vitest';
import { buildPlans } from '../build-ai';
import { buildRules } from '../build-rules';
import { loadArchetypes } from '../lib/archetypes';
import { FACTIONS, loadFactionDoc } from '../lib/factionDocs';
import { buildModel, loadAssignments, ModelError } from '../lib/model';
import type { Assignments } from '../lib/model';
import { loadGenerals } from '../lib/generals';
import { loadTuning, parseTuning, TuningError } from '../lib/tuning';
import type { Tuning } from '../lib/tuning';
import { clone, objectOf, REPO, toolchain } from './helpers';

type Any = Record<string, any>;

const docs = Object.fromEntries(FACTIONS.map((s) => [s, loadFactionDoc(REPO, s)])) as Parameters<typeof buildModel>[0];
const build = (edit: (a: Assignments) => void = () => {}, tuning: Tuning = loadTuning(REPO, FACTIONS)): ReturnType<typeof buildRules> => {
  const a = clone(loadAssignments(REPO));
  edit(a);
  const file = loadGenerals(REPO);
  a.generals = file.generals; // the generals, and their promotion cards and ladders, are part of the committed rules (loadModel does the same)
  a.cards = file.cards;
  a.ladders = file.ladders;
  const lib = loadArchetypes();
  const models = buildModel(docs, a, tuning);
  return buildRules({ lib, models, plans: buildPlans(REPO, models, lib, [...FACTIONS]) });
};
const faction = (a: Assignments, slug: string): Any => a.factions[slug] as Any;

describe('tuning.json', () => {
  it('ships with a row table that is empty or only names real entries (the model checks the slugs)', () => {
    const t = loadTuning(REPO, FACTIONS);
    expect(Object.keys(t).sort()).toEqual(['argent', 'fray', 'kiln', 'null-directive']);
  });

  it('the shipped tuning builds the committed rules and every row is reported as fromTuning; an empty tuning is the archetypes alone', () => {
    const shipped = build();
    expect(JSON.stringify(shipped.files)).toBe(JSON.stringify(toolchain().built.files));
    expect(shipped.report.entries.find((e) => e.id === 'u2050.Sabre')!.fromTuning).toEqual({ hp: 240, buildTimeSec: 14 });
    const empty = build(() => {}, { argent: {}, kiln: {}, fray: {}, 'null-directive': {} });
    expect(empty.report.entries.some((e) => e.fromTuning !== undefined)).toBe(false);
    const sabre = (r: ReturnType<typeof buildRules>): { hp: number; buildTimeSec: number } => ({ hp: (objectOf(r, 'u2050.Sabre').components as Any[]).find((c) => c.key === 'body')!.config.maxHealth, buildTimeSec: objectOf(r, 'u2050.Sabre').cost.buildTimeSec });
    expect(sabre(empty)).toEqual({ hp: 420, buildTimeSec: 10 });
    expect(sabre(shipped)).toEqual({ hp: 240, buildTimeSec: 14 });
  });

  it('a row sets health, build time, vision, experience and skill points on that entry only, and the report says so', () => {
    const plain = toolchain().built;
    const shipped = loadTuning(REPO, FACTIONS);
    const built = build(() => {}, {
      ...shipped,
      argent: { ...shipped['argent'], sabre: { hp: 777, buildTimeSec: 9, vision: 321, experience: { value: [11, 12, 13, 14], required: [0, 21, 22, 23] }, skillPointValue: [1, 2, 3, 4] } },
    });
    const o = objectOf(built, 'u2050.Sabre');
    const body = (o.components as Any[]).find((c) => c.key === 'body')!.config;
    expect(body.maxHealth).toBe(777);
    expect(body.initialHealth).toBe(777);
    expect(o.cost.buildTimeSec).toBe(9);
    expect(o.cost.money).toBe(objectOf(plain, 'u2050.Sabre').cost.money);
    expect(o.vision).toMatchObject({ range: 321, shroudClearRange: 321 });
    expect(o.experience).toMatchObject({ value: [11, 12, 13, 14], required: [0, 21, 22, 23], trainable: true });
    expect(o.skillPointValue).toEqual([1, 2, 3, 4]);
    // nothing else moved
    expect(JSON.stringify(objectOf(built, 'u2050.Ram'))).toBe(JSON.stringify(objectOf(plain, 'u2050.Ram')));
    const row = built.report.entries.find((e) => e.id === 'u2050.Sabre')!;
    expect(row.fromTuning).toEqual({ hp: 777, buildTimeSec: 9, vision: 321, experience: { value: [11, 12, 13, 14], required: [0, 21, 22, 23] }, skillPointValue: [1, 2, 3, 4] });
    expect(row.fromArchetype['hp']).toBeUndefined();
    expect(row.fromArchetype['buildTimeSec']).toBeUndefined();
    expect(built.report.entries.find((e) => e.id === 'u2050.Ram')!.fromTuning).toEqual({ hp: 415, buildTimeSec: 8 });
  });

  it('refuses a malformed file and an entry the faction document does not have', () => {
    const ok = { schema: 'gen.tuning/0', factions: { argent: { sabre: { hp: 5 } } } };
    expect(parseTuning(ok, FACTIONS)).toEqual({ argent: { sabre: { hp: 5 } } });
    for (const [bad, message] of [
      [{ ...ok, schema: 'x' }, /schema/],
      [{ ...ok, factions: { usa: {} } }, /"usa" is not a faction/],
      [{ ...ok, factions: { argent: { sabre: { hp: 0 } } } }, /argent\/sabre: hp/],
      [{ ...ok, factions: { argent: { sabre: { hp: 1.5 } } } }, /argent\/sabre: hp/],
      [{ ...ok, factions: { argent: { sabre: { speed: 3 } } } }, /unknown field "speed"/],
      [{ ...ok, factions: { argent: { sabre: { skillPointValue: [1, 2, 3] } } } }, /skillPointValue/],
      [{ ...ok, factions: { argent: { sabre: { experience: { value: [1, 2, 3, 4] } } } } }, /experience/],
    ] as const) expect(() => parseTuning(bad, FACTIONS), JSON.stringify(bad)).toThrow(message);
    expect(() => parseTuning(ok, FACTIONS)).not.toThrow(TuningError);
    expect(() => build(() => {}, { argent: { ghost: { hp: 5 } } })).toThrow(new ModelError('argent: tuning.json names "ghost", which the document does not have'));
  });
});

describe('weapon slot form', () => {
  const slots = (id: string, built = toolchain().built): { slot: string; ref: string }[] => (objectOf(built, id).weaponSets[0].weapons as { slot: string; ref: string }[]).map((w) => ({ slot: w.slot, ref: w.ref }));

  it('a plain string still sets the primary slot, and null still leaves the entry unarmed', () => {
    const base = slots('u2050.Sabre');
    expect(base.map((w) => w.slot)).toEqual(['primary']);
    const swapped = build((a) => { faction(a, 'argent').weapon['sabre'] = 'rifle'; });
    expect(slots('u2050.Sabre', swapped)).toEqual([{ slot: 'primary', ref: 'u2050.Weapon_Rifle' }]);
    const bare = build((a) => { faction(a, 'argent').weapon['sabre'] = null; });
    expect(objectOf(bare, 'u2050.Sabre').weaponSets).toEqual([]);
  });

  it('{ primary, secondary } sets both slots and keeps the kind that lets the unit attack', () => {
    const built = build((a) => { faction(a, 'argent').weapon['sabre'] = { primary: 'rifle', secondary: 'lightCannon' }; });
    expect(slots('u2050.Sabre', built)).toEqual([{ slot: 'primary', ref: 'u2050.Weapon_Rifle' }, { slot: 'secondary', ref: 'u2050.Weapon_LightCannon' }]);
    expect(objectOf(built, 'u2050.Sabre').kinds).toContain('canAttack');
  });

  it('the slot form changes only the slots it names', () => {
    const built = build((a) => { faction(a, 'argent').weapon['sabre'] = { secondary: 'lightCannon' }; });
    expect(slots('u2050.Sabre', built)).toEqual([{ slot: 'primary', ref: 'u2050.Weapon_MainGun' }, { slot: 'secondary', ref: 'u2050.Weapon_LightCannon' }]);
    const emptied = build((a) => { faction(a, 'argent').weapon['sabre'] = { primary: null }; });
    expect(objectOf(emptied, 'u2050.Sabre').weaponSets).toEqual([]);
  });

  it('refuses a weapon that is not in the library and a slot that does not exist', () => {
    expect(() => build((a) => { faction(a, 'argent').weapon['sabre'] = { secondary: 'nope' }; })).toThrow(/argent\/sabre: weapon "nope" is not in the library/);
    expect(() => build((a) => { faction(a, 'argent').weapon['sabre'] = { tertiary: 'rifle' }; })).toThrow(/weapon slot "tertiary" is not primary or secondary/);
  });
});

describe('upgrades must reach something', () => {
  it('an effect that selects no object fails the build (an empty slug list)', () => {
    expect(() => build((a) => { faction(a, 'kiln').upgrades['Rail Rotors'].effects[0].on = []; })).toThrow(/kiln\/Rail Rotors effect 0: the effect selects no object/);
  });

  it('a selector that matches no entry fails the build (every user of the weapon moved away)', () => {
    expect(() => build((a) => { faction(a, 'argent').upgrades['Seeker Missiles'].effects[0].on = { weapon: 'noSuchWeapon' }; })).toThrow(/argent\/Seeker Missiles effect 0: the selector .* matches no entry/);
  });

  it('a weapon bonus that lands on no weapon of a buildable unit fails the build (the units it names lost their weapons)', () => {
    // the strip left only weapon-selected bonuses, so this one names the unit by slug (the Rotary Turret, which fires the rotary gun) and takes its weapon away.
    // The Thresher is not used: its Flak Mode ability carries two weapons of its own, so it never has none.
    const users = ['rotary-turret'];
    expect(() => build((a) => { faction(a, 'kiln').upgrades['Rail Rotors'].effects[0].on = users; for (const s of users) faction(a, 'kiln').weapon[s] = null; })).toThrow(/kiln\/Rail Rotors effect \d: the weapon bonus .* lands on no weapon fired by a buildable unit/);
  });

  it('the shipped data passes both checks (the build above them succeeds)', () => {
    expect(toolchain().built.report.encoded.upgrades.length).toBe(19); // 2026-12-14 (card C3 refits): the Flak Kit, Piercer, HE, Plating and Patch kits went (-5); the Flak Pod, Plow and Weld Rig are encoded (+3). Before that, 21. C1: Ablative Airframes; FI-6: the five Argent upgrades went;  Base Stealth, one per faction (the open map), made it 26; FI-6b-1 took the two Orbital Taps; the upgrades the documents encode after the strip
  });
});
