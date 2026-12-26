// FI-5f UI: Fray's field orders as the bar shows them (packages/client/src/ui/fieldOrders.ts): Tow and Set down for Tinkers under the Defensive mode, a button per kit, the words of a
// refused order, the Tow cursor and the tags over wrecks in tow. Expected words and slots are written out by hand.
import { describe, expect, it } from 'vitest';
import { CameoBook } from '../../src/ui/cameoBook';
import { buildGrid, clickFor } from '../../src/ui/controlBarModel';
import {
  fieldButtons, fieldCommands, fieldRefusal, fitPlaceWords, kitCommand, SET_DOWN_SLOT, TOW_SLOT, towCommand, towCursorText, towTags,
  type FieldFacts, type KitFacts, type TowFacts,
} from '../../src/ui/fieldOrders';
import { confirmCommand, startTowTargeting } from '../../src/ui/targeting';

const names: Record<string, string> = { 'u2050.ChopShop': 'Chop Shop', 'u2050.WarRig': 'War Rig' };
const nameOf = (id: string): string => names[id] ?? id;
const tow = (over: Partial<TowFacts> = {}): TowFacts => ({ tinkers: [10], granted: true, mode: 'u2050.Upgrade_ModeDefensive', towing: [], blocked: [], ...over });
const kit = (over: Partial<KitFacts> = {}): KitFacts => ({ kit: 'u2050.Upgrade_WeldRig', price: 80, takers: [20], fitted: [], inReach: [20], ...over });
const facts = (over: Partial<FieldFacts> = {}): FieldFacts => ({ scrap: 200, tow: null, kits: [], fitAt: ['u2050.ChopShop', 'u2050.WarRig'], fitRange: 150, ...over });
const none = new Set<number>();

describe('the ids', () => {
  it('names Tow and Set down in the content\'s namespace, and a kit\'s button after its upgrade', () => {
    expect(towCommand('u2050')).toBe('u2050.Cmd_TowWreck');
    expect(kitCommand('u2050.Upgrade_FlakPod')).toBe('u2050.Cmd_UpgradeFlakPod');
    expect(kitCommand('u2050.Upgrade_Plow')).toBe('u2050.Cmd_UpgradePlow');
  });

  it('makes the book\'s commands from the units that carry the components, once each, sorted', () => {
    const objects = [
      { id: 'u2050.Tinker', components: [{ type: 'wreckTow', config: {} }] },
      { id: 'u2050.Rattler', components: [{ type: 'scrapKits', config: { kits: [{ upgrade: 'u2050.Upgrade_WeldRig' }, { upgrade: 'u2050.Upgrade_Plow' }] } }] },
      { id: 'u2050.Magpie', components: [{ type: 'scrapKits', config: { kits: [{ upgrade: 'u2050.Upgrade_Plow' }] } }] },
      { id: 'u2050.Sabre', components: [{ type: 'body' }] },
    ];
    expect(fieldCommands(objects)).toEqual([
      { id: 'u2050.Cmd_SetDownWreck', action: 'releaseWreck', object: null, upgrade: null },
      { id: 'u2050.Cmd_TowWreck', action: 'towWreck', object: null, upgrade: null },
      { id: 'u2050.Cmd_UpgradePlow', action: 'fitKit', object: null, upgrade: 'u2050.Upgrade_Plow' },
      { id: 'u2050.Cmd_UpgradeWeldRig', action: 'fitKit', object: null, upgrade: 'u2050.Upgrade_WeldRig' },
    ]);
    expect(fieldCommands([{ id: 'zh.Tank', components: [{ type: 'body' }] }])).toEqual([]);
  });

  it('words the fitting places', () => {
    expect(fitPlaceWords(['u2050.ChopShop', 'u2050.WarRig'], nameOf)).toBe('Chop Shop or War Rig');
    expect(fitPlaceWords(['u2050.ChopShop'], nameOf)).toBe('Chop Shop');
    expect(fitPlaceWords(['a', 'b', 'c'], (id) => id.toUpperCase())).toBe('A, B or C');
  });
});

describe('Tow and Set down', () => {
  it('shows nothing without facts or without the Defensive mode', () => {
    expect(fieldButtons(undefined, 'u2050', none, nameOf)).toEqual([]);
    expect(fieldButtons(facts({ tow: tow({ granted: false }) }), 'u2050', none, nameOf)).toEqual([]);
  });

  it('a free Tinker gets Tow in slot 13 and no Set down', () => {
    const b = fieldButtons(facts({ tow: tow() }), 'u2050', none, nameOf);
    expect(b).toEqual([{ slot: TOW_SLOT, command: 'u2050.Cmd_TowWreck', action: 'towWreck', state: 'active', object: null, upgrade: null, cost: null, timeSec: null }]);
    expect(clickFor(b[0]!)).toEqual({ kind: 'towWreck' });
  });

  it('a Tinker with a wreck on the hitch over clear ground: Tow is busy, Set down is lit in slot 14', () => {
    const [t, d] = fieldButtons(facts({ tow: tow({ towing: [10] }) }), 'u2050', none, nameOf);
    expect(t).toMatchObject({ slot: 13, state: 'restricted', reason: 'busy', why: 'Already towing a wreck. Set it down first.' });
    expect(d).toMatchObject({ slot: SET_DOWN_SLOT, command: 'u2050.Cmd_SetDownWreck', action: 'releaseWreck', state: 'active', lit: true });
    expect(d?.warn).toBeUndefined();
    expect(clickFor(d!)).toEqual({ kind: 'releaseWreck' });
  });

  it('no room under the wreck: Set down stays clickable but warns NO ROOM and says why', () => {
    const d = fieldButtons(facts({ tow: tow({ towing: [10], blocked: [10] }) }), 'u2050', none, nameOf)[1];
    expect(d).toMatchObject({ state: 'active', warn: true, badge: 'NO ROOM', why: 'No room here: something is in the way. Move to open ground to set it down.' });
    expect(d?.lit).toBeUndefined();
  });

  it('several Tinkers: counts who is free and whose wreck has no room', () => {
    const [t, d] = fieldButtons(facts({ tow: tow({ tinkers: [10, 11, 12], towing: [10, 11], blocked: [11] }) }), 'u2050', none, nameOf);
    expect(t).toMatchObject({ state: 'active', why: '1 of 3 selected Tinkers are free to tow.' });
    expect(d).toMatchObject({ lit: true, warn: true, badge: 'NO ROOM', why: '1 of 2 wrecks have no room here and stay in tow.' });
    const all = fieldButtons(facts({ tow: tow({ tinkers: [10, 11], towing: [10, 11] }) }), 'u2050', none, nameOf)[0];
    expect(all).toMatchObject({ state: 'restricted', why: 'Every selected Tinker is towing. Set the wrecks down first.' });
  });

  it('takes the first free slot when the command set holds 13 or 14', () => {
    const b = fieldButtons(facts({ tow: tow({ towing: [10] }) }), 'u2050', new Set([1, 2, 13, 14]), nameOf);
    expect(b.map((x) => [x.command, x.slot])).toEqual([['u2050.Cmd_TowWreck', 3], ['u2050.Cmd_SetDownWreck', 4]]);
  });
});

describe('the kit buttons', () => {
  it('a kit within reach and affordable is plain, priced in scrap', () => {
    const [b] = fieldButtons(facts({ kits: [kit()] }), 'u2050', none, nameOf);
    expect(b).toEqual({ slot: 1, command: 'u2050.Cmd_UpgradeWeldRig', action: 'fitKit', state: 'active', object: null, upgrade: 'u2050.Upgrade_WeldRig', cost: null, timeSec: null, costText: '80 scrap' });
    expect(clickFor(b!)).toEqual({ kind: 'fitKit', kit: 'u2050.Upgrade_WeldRig' });
  });

  it('too far from a Chop Shop or War Rig: clickable, warns TOO FAR and names the places and the range', () => {
    const [b] = fieldButtons(facts({ kits: [kit({ inReach: [] })] }), 'u2050', none, nameOf);
    expect(b).toMatchObject({ state: 'active', warn: true, badge: 'TOO FAR', why: 'Too far from your Chop Shop or War Rig. Kits are fitted within 150 of one.' });
  });

  it('short of scrap, already fitted, partly in reach and several takers each say so', () => {
    expect(fieldButtons(facts({ scrap: 30, kits: [kit()] }), 'u2050', none, nameOf)[0]).toMatchObject({ state: 'cantAfford', reason: 'cannotAfford', why: 'Needs 80 scrap. You have 30.' });
    expect(fieldButtons(facts({ kits: [kit({ fitted: [20], inReach: [] })] }), 'u2050', none, nameOf)[0]).toMatchObject({ state: 'restricted', reason: 'alreadyOwned', why: 'Already fitted.' });
    expect(fieldButtons(facts({ kits: [kit({ takers: [20, 21, 22], inReach: [20] })] }), 'u2050', none, nameOf)[0])
      .toMatchObject({ state: 'active', why: '80 scrap each. 1 of 3 are near enough to your Chop Shop or War Rig; the rest are too far.' });
    expect(fieldButtons(facts({ kits: [kit({ takers: [20, 21], inReach: [20, 21] })] }), 'u2050', none, nameOf)[0]).toMatchObject({ state: 'active', why: '80 scrap each.' });
  });

  it('kits fill the free slots in order after Tow and Set down', () => {
    const b = fieldButtons(facts({ tow: tow({ towing: [10] }), kits: [kit({ kit: 'u2050.Upgrade_FlakPod' }), kit()] }), 'u2050', new Set([1]), nameOf);
    expect(b.map((x) => [x.command, x.slot])).toEqual([['u2050.Cmd_TowWreck', 13], ['u2050.Cmd_SetDownWreck', 14], ['u2050.Cmd_UpgradeFlakPod', 2], ['u2050.Cmd_UpgradeWeldRig', 3]]);
  });
});

describe('on the bar', () => {
  it('a warned field button reaches its cell with its badge, its own line and its scrap price', () => {
    const book = new CameoBook({ images: { schema: 'gen.ui-images/0', atlases: [], images: [] }, cameos: { schema: 'gen.ui-cameos/0', cameos: [] }, strings: { schema: 'gen.strings/0', language: 'en', strings: [] } });
    const grid = buildGrid(fieldButtons(facts({ tow: tow({ towing: [10], blocked: [10] }), kits: [kit({ inReach: [] })] }), 'u2050', none, nameOf), book);
    const down = grid.find((c) => c?.slot === SET_DOWN_SLOT);
    expect(down).toMatchObject({ warn: true, badge: 'NO ROOM', why: 'No room here: something is in the way. Move to open ground to set it down.', costText: null, click: { kind: 'releaseWreck' } });
    const plating = grid.find((c) => c?.command === 'u2050.Cmd_UpgradeWeldRig');
    expect(plating).toMatchObject({ warn: true, badge: 'TOO FAR', costText: '80 scrap', click: { kind: 'fitKit', kit: 'u2050.Upgrade_WeldRig' } });
  });
});

describe('aiming Tow', () => {
  it('a click on a neutral object sends towWreck from the selected Tinkers; the ground and an enemy do not', () => {
    const s = startTowTargeting('u2050.Cmd_TowWreck', [10, 11]);
    expect(confirmCommand(s, 3, { kind: 'object', id: 99, relation: 'neutral', pos: { x: 1, y: 2 } })).toEqual({ type: 'towWreck', player: 3, objects: [10, 11], target: 99 });
    expect(confirmCommand(s, 3, { kind: 'ground', pos: { x: 1, y: 2 } })).toBeNull();
    expect(confirmCommand(s, 3, { kind: 'object', id: 5, relation: 'enemy', pos: { x: 1, y: 2 } })).toBeNull();
    expect(confirmCommand(startTowTargeting('u2050.Cmd_TowWreck', []), 3, { kind: 'object', id: 99, relation: 'neutral', pos: { x: 1, y: 2 } })).toBeNull();
  });

  it('the cursor words the worker\'s verdict', () => {
    expect(towCursorText(null)).toBe('Tow wreck');
    expect(towCursorText('prerequisites')).toBe('Tow: needs Defensive mode');
    expect(towCursorText('busy')).toBe('Tow: set the one in tow down first');
    expect(towCursorText('invalidTarget')).toBe('Tow: pick a wreck not in tow');
  });
});

describe('the tags and the refusals', () => {
  it('a wreck in tow wears "In tow" in the faction light, or "No room" in red where it cannot go down', () => {
    expect(towTags([{ tinker: 10, wreck: 70, clear: true }, { tinker: 11, wreck: 71, clear: false }])).toEqual([
      { building: 70, kind: 'mine', label: 'In tow', title: 'Wreck in tow. Set down puts it here.' },
      { building: 71, kind: 'marked', label: 'No room', title: 'Something is in the way: the wreck cannot be set down here.' },
    ]);
    expect(towTags(undefined)).toEqual([]);
  });

  it('words the sim\'s refusals of the field orders, and nothing else', () => {
    expect(fieldRefusal('releaseWreck', 'illegalLocation', 'Chop Shop or War Rig')).toBe('No room to set the wreck down here. Move the Tinker to open ground and try again.');
    expect(fieldRefusal('fitKit', 'invalidTarget', 'Chop Shop or War Rig')).toBe('Too far to fit a kit. Move within range of your Chop Shop or War Rig.');
    expect(fieldRefusal('towWreck', 'prerequisites', '')).toBe('Towing wrecks needs the Defensive mode.');
    expect(fieldRefusal('towWreck', 'busy', '')).toBe('That Tinker already has a wreck in tow. Set it down first.');
    expect(fieldRefusal('towWreck', 'invalidTarget', '')).toBe('That wreck is gone or already in tow.');
    expect(fieldRefusal('fitKit', 'cannotAfford', '')).toBeNull();
    expect(fieldRefusal('move', 'invalidTarget', '')).toBeNull();
  });
});
