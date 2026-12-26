// The setup and lobby fixes of 2026-12-12 (solar.io: "small setup and lobby fixes"): the Superweapons setting in the setup model and what it sends the sim, the core map the setup opens on,
// and what each mode gives each faction, read from the shipped rules, strings and Field Manual pages.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import type { GeneralEntry, ModeEntry } from '@threat-command/client/content/contentSet';
import { generalCard, standardLine } from '../../src/ui/theme2050/generalView';
import { defaultForm } from '../../src/editor/ui/generate';
import type { MapPick } from '../../src/ui/theme2050/setupModel';
import { SUPERWEAPON_CHOICES, decodeSetup, encodeSetup, fillOpen, newSetup, noSuperweaponsOf, openingCore, superweaponChoiceOf, superweaponRestrictionOf, withSlot, withSuperweapons } from '../../src/ui/theme2050/setupModel';
import { SUPERWEAPON_LIMIT_2050 } from '../../src/sim/inProgress';
import { giftsFromPage, giftsFromRules, modeGifts } from '../../src/ui/theme2050/modeGifts';
import type { GiftObject } from '../../src/ui/theme2050/modeGifts';
import { formFrom } from '../../src/ui/theme2050/shell';
import { rulesSkirmishOf } from '../../src/sim/rulesSkirmish';
import type { SkirmishSlotSetup } from '../../src/sim/protocol';

const SIDES = ['argent', 'kiln', 'fray'];
beforeAll(() => {
  configureSides([
    ['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }],
    ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }],
    ['fray', { faction: 'u2050.FactionFray', label: 'Fray', family: 'fray' }],
  ]);
});
const gen = (seed: number, players: number): MapPick => ({ source: 'generate', form: { ...defaultForm(seed, 'u2050.temperate'), players } });
const MODES: ModeEntry[] = [{ key: 'defensive', label: 'Defensive', upgrade: 'u2050.Upgrade_ModeDefensive' }, { key: 'aggressive', label: 'Aggressive', upgrade: 'u2050.Upgrade_ModeAggressive' }];

describe('Superweapons', () => {
  it('a new setup, and a remembered one from before the setting, plays with one each: the restriction every 2050 game had', () => {
    const s = newSetup(gen(3, 2), 2);
    expect(superweaponChoiceOf(s)).toBe('one');
    expect(superweaponRestrictionOf(s)).toBe(1);
    expect(SUPERWEAPON_LIMIT_2050).toBe(1);
    const old = JSON.parse(encodeSetup(s)) as Record<string, unknown>;
    expect('superweapons' in old).toBe(false); // nothing new in a remembered setup that keeps the default
    expect(superweaponRestrictionOf(decodeSetup(JSON.stringify(old), SIDES, formFrom) as NonNullable<ReturnType<typeof decodeSetup>>)).toBe(1);
  });

  it('Unlimited sends 0 (no limit), is remembered, and One again drops it', () => {
    const s = withSuperweapons(newSetup(gen(3, 2), 2), 'unlimited');
    expect(superweaponRestrictionOf(s)).toBe(0);
    const back = decodeSetup(encodeSetup(s), SIDES, formFrom);
    expect(back?.superweapons).toBe('unlimited');
    expect('superweapons' in withSuperweapons(s, 'one')).toBe(false);
  });

  it('None sends no restriction and the sim flag that forbids every superweapon, is remembered, and One again drops it', () => {
    const s = withSuperweapons(newSetup(gen(3, 2), 2), 'none');
    expect(superweaponChoiceOf(s)).toBe('none');
    expect([superweaponRestrictionOf(s), noSuperweaponsOf(s)]).toEqual([0, true]);
    expect([newSetup(gen(3, 2), 2), withSuperweapons(s, 'unlimited'), withSuperweapons(s, 'one')].map(noSuperweaponsOf)).toEqual([false, false, false]);
    const back = decodeSetup(encodeSetup(s), SIDES, formFrom);
    expect(back?.superweapons).toBe('none');
    expect(noSuperweaponsOf(back as NonNullable<typeof back>)).toBe(true);
    expect('superweapons' in withSuperweapons(s, 'one')).toBe(false);
  });

  it('a saved game\'s setup (the save holds it as plain JSON) that says None starts a None game, and one that says nothing or something unknown starts with one each', () => {
    const saved = JSON.parse(JSON.stringify(withSuperweapons(newSetup(gen(3, 2), 2), 'none'))) as Parameters<typeof noSuperweaponsOf>[0] & Parameters<typeof superweaponRestrictionOf>[0];
    expect([noSuperweaponsOf(saved), superweaponRestrictionOf(saved)]).toEqual([true, 0]);
    for (const old of [undefined, 'sevenfold'] as const) {
      const s = { superweapons: old } as unknown as Parameters<typeof noSuperweaponsOf>[0];
      expect([noSuperweaponsOf(s), superweaponRestrictionOf(s)]).toEqual([false, 1]);
    }
    const raw = { ...(JSON.parse(encodeSetup(newSetup(gen(3, 2), 2))) as Record<string, unknown>), superweapons: 'sevenfold' };
    const back = decodeSetup(JSON.stringify(raw), SIDES, formFrom);
    expect(back).not.toBeNull();
    expect(superweaponRestrictionOf(back as NonNullable<typeof back>)).toBe(1);
  });

  it('offers None, One and Unlimited, in that order, each with a tooltip, and One stays the default', () => {
    expect(SUPERWEAPON_CHOICES.map((c) => [c.value, c.label, c.restriction])).toEqual([['none', 'None', 0], ['one', 'One', 1], ['unlimited', 'Unlimited', 0]]);
    expect(SUPERWEAPON_CHOICES.every((c) => c.title.length > 0)).toBe(true);
    expect(superweaponChoiceOf(newSetup(gen(3, 2), 2))).toBe('one');
  });
});

describe('the core map the setup opens on', () => {
  const card = (slug: string, players: number) => ({ pick: { source: 'core' as const, slug }, players, title: slug });
  const cards = [card('ashgrove', 4), card('calder', 2), card('coldwater', 6)];
  it('the remembered core map when there is one', () => {
    expect(openingCore(cards, newSetup({ source: 'core', slug: 'coldwater' }, 6))?.title).toBe('coldwater');
  });
  it('else a map with as many starts as the remembered setup, else one with room for its open players, else the first', () => {
    expect(openingCore(cards, newSetup(gen(1, 2), 2))?.title).toBe('calder');
    expect(openingCore(cards, fillOpen(newSetup(gen(1, 5), 5), SIDES))?.title).toBe('coldwater');
    expect(openingCore(cards, withSlot(newSetup(gen(1, 3), 3), 2, { mode: 'normal' }))?.title).toBe('ashgrove');
    expect(openingCore([card('only', 2)], fillOpen(newSetup(gen(1, 8), 8), SIDES))?.title).toBe('only');
    expect(openingCore([], newSetup(gen(1, 2), 2))).toBeNull();
  });
});

describe('what each mode gives a faction', () => {
  it('reads a Field Manual page\'s Modes section as a name and a short line per mode', () => {
    const page = '# X\n\n## Modes\n\n- **Defensive:** Lattice Protocol: Sentinels share damage.\n- **Aggressive:** Herald: a walking reactor.\n\n## Units\n';
    expect(giftsFromPage(page, MODES)).toEqual([
      { mode: 'defensive', name: 'Lattice Protocol', on: null, text: 'Sentinels share damage', tip: 'Lattice Protocol: Sentinels share damage.' },
      { mode: 'aggressive', name: 'Herald', on: null, text: 'A walking reactor', tip: 'Herald: A walking reactor.' },
    ]);
    expect(giftsFromPage('# X\n\n## Units\n', MODES)).toBeNull();
  });

  it('reads a mode-gated unit and a mode-tagged ability line of the faction\'s own units from the rules and strings, and nothing of another faction', () => {
    const objects: GiftObject[] = [
      { id: 'u2050.Relay', label: 'Relay', faction: 'u2050.FactionArgent', prerequisites: [{ upgrade: 'u2050.Upgrade_ModeAggressive' }] },
      { id: 'u2050.Pylon', label: 'Pylon', faction: 'u2050.FactionArgent', prerequisites: [] },
      { id: 'u2050.Furnace', label: 'Furnace', faction: 'u2050.FactionKiln' },
    ];
    const strings = new Map([
      ['u2050.relay.desc', 'Armoured truck that carries the network: a mast. More words.'], ['u2050.relay.ability.1', 'Sweep (Aggressive mode): part of the unit'],
      ['u2050.pylon.ability.2', 'Live Mesh (Defensive mode): carries an arc gun'], ['u2050.furnace.ability.0', 'Smog (Defensive mode): hurts infantry'],
    ]);
    expect(giftsFromRules('argent', objects, strings, MODES).map((g) => [g.mode, g.name, g.on, g.text])).toEqual([
      ['defensive', 'Live Mesh', 'Pylon', 'Carries an arc gun'],
      ['aggressive', 'Relay', null, 'Armoured truck that carries the network'],
    ]);
  });

  // a faction with generals (Argent today) takes a General control and no mode (docs/plans/2050-generals-build.md section 5); the others keep their two modes until their generals exist (solar.io, 2026-12-12)
  it('every shipped faction gets what its lobby control shows from the shipped content: a Defensive and an Aggressive entry, or for a faction with generals Standard and a card per general', () => {
    const repo = new URL('../../../../', import.meta.url);
    const objects = (JSON.parse(readFileSync(new URL('content/packs/u2050-rules/rules/objects.json', repo), 'utf8')) as { entries: GiftObject[] }).entries;
    const doc = JSON.parse(readFileSync(new URL('content/packs/u2050-rules/ui/strings/en.json', repo), 'utf8')) as { strings: { key: string; value: string }[] };
    const strings = new Map(doc.strings.map((s) => [s.key.toLowerCase(), s.value]));
    const generals = (JSON.parse(readFileSync(new URL('content/games/2050.json', repo), 'utf8')) as { setup: { generals: GeneralEntry[] } }).setup.generals;
    const page = (f: string): string | undefined => { try { return readFileSync(new URL(`content/help/u2050/factions/${f}.md`, repo), 'utf8'); } catch { return undefined; } };
    const gifts = modeGifts({ objects, strings, modes: MODES, page });
    const FACTION: Readonly<Record<string, string>> = { argent: 'u2050.FactionArgent', kiln: 'u2050.FactionKiln', fray: 'u2050.FactionFray', 'null-directive': 'u2050.FactionNullDirective' };
    const withGenerals: string[] = [];
    for (const f of ['argent', 'kiln', 'fray', 'null-directive'] as const) {
      const own = generals.filter((g) => g.faction === FACTION[f]);
      if (own.length > 0) {
        withGenerals.push(f);
        expect(standardLine('Argent')).toBe('The full Argent roster, no tilt.');
        for (const g of own) {
          const card = generalCard(g, (k) => strings.get(k));
          expect(card.name, `${f} ${g.key} name`).not.toBe('');
          expect(card.tagline, `${f} ${g.key} tagline`).not.toBe('');
          expect(card.adds, `${f} ${g.key} adds`).not.toBe('');
          expect(card.loses, `${f} ${g.key} gives up`).not.toBe('');
          expect(card.tilt.length, `${f} ${g.key} tilt`).toBeGreaterThan(0);
        }
        continue;
      }
      const g = gifts.get(f) ?? [];
      expect(g.some((x) => x.mode === 'defensive' && x.name !== '' && x.text !== ''), `${f} Defensive`).toBe(true);
      expect(g.some((x) => x.mode === 'aggressive' && x.name !== '' && x.text !== ''), `${f} Aggressive`).toBe(true);
    }
    // the shipped game: Argent, Kiln (K12), Fray (F11) and the Null Directive (N8) have their three generals each
    expect(withGenerals).toEqual(['argent', 'kiln', 'fray', 'null-directive']);
    expect(generals.map((g) => g.key)).toEqual(['skyward', 'hardlight', 'netrunner', 'ironclad', 'host', 'firestorm', 'wreckers', 'ghost-cell', 'sky-rats', 'swarm', 'colossus', 'grid']);
  });
});

describe('the Superweapons setting reaches the sim setup the page sends (`rulesSkirmishOf`)', () => {
  const slots: SkirmishSlotSetup[] = [
    { kind: 'human', difficulty: null, faction: 'u2050.FactionArgent', color: 0, start: 1 },
    { kind: 'ai', difficulty: 'normal', faction: 'u2050.FactionKiln', color: 1, start: 2 },
  ];
  const sent = (extra: { superweaponRestriction?: number; noSuperweapons?: boolean }) => rulesSkirmishOf({ slots, startingCash: 15000, modes: [], ...extra });

  it('no setting: one of a kind, and no "None" flag (what every save and test save was made with)', () => {
    const s = sent({});
    expect(s.superweaponRestriction).toBe(SUPERWEAPON_LIMIT_2050);
    expect('noSuperweapons' in s).toBe(false);
  });

  it('Unlimited sends 0, and None sends the flag', () => {
    expect(sent({ superweaponRestriction: 0 }).superweaponRestriction).toBe(0);
    const none = sent({ superweaponRestriction: 0, noSuperweapons: true });
    expect([none.superweaponRestriction, none.noSuperweapons]).toEqual([0, true]);
    expect('noSuperweapons' in sent({ noSuperweapons: false })).toBe(false);
  });
});
