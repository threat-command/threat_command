// The Milestone 6b player-level models (WP-D): the superweapon timer list, stealth looks (mutation 27 is in apps/game's protocol test), garrison pips, the battle-plan badge and the
// power shortcut bar.
import { describe, expect, it } from 'vitest';
import type { PowerView, SimEvent } from '@threat-command/sim';
import type { UiCameosV0, UiImagesV0, UiStringsV0 } from '@threat-command/packs';
import { planBadgeAfter } from '../../src/ui/battlePlanModel';
import { CameoBook } from '../../src/ui/cameoBook';
import type { ButtonInfo } from '../../src/ui/controlBarModel';
import { garrisonPips } from '../../src/ui/garrisonModel';
import { buildShortcuts, readyPowers } from '../../src/ui/shortcutBarModel';
import { stealthCue, stealthLine, stealthLook } from '../../src/ui/stealthModel';
import { buildTimers, superweaponName } from '../../src/ui/timersModel';

const pv = (power: string, source: number, readyTick: number, over: Partial<PowerView> = {}): PowerView => ({ power, source, readyTick, paused: false, unpowered: false, percent: 50, ...over });

describe('buildTimers', () => {
  const players = [{ publicTimers: [] }, { publicTimers: [pv('zh.Particle', 11, 3000)] }, { publicTimers: [pv('zh.Neutron', 22, 1000), pv('zh.Scud', 23, 100), pv('zh.Held', 24, 2000, { paused: true })] }];
  it('lists own and enemy timers, soonest first, with the mm:ss text and Ready for a charged one', () => {
    const rows = buildTimers(players, 200, 1, (p) => p.replace('zh.', ''));
    expect(rows.map((r) => [r.player, r.label, r.text, r.own, r.ready])).toEqual([
      [2, 'Scud', 'Ready', false, true], [2, 'Neutron', '00:27', false, false], [1, 'Particle', '01:34', true, false], [2, 'Held', '01:00', false, false],
    ]);
    expect(rows).toHaveLength(4);
  });
  it('a paused timer sorts last and never reads ready; no timers is an empty list', () => {
    const rows = buildTimers(players, 200, 1, (p) => p);
    expect(rows[rows.length - 1]!.paused).toBe(true);
    expect(rows[rows.length - 1]!.remaining).toBe(Number.POSITIVE_INFINITY);
    expect(buildTimers([{ publicTimers: [] }], 0, 1, (p) => p)).toEqual([]);
  });
  it('a paused row stays, frozen at readyTick - tick, and says why: no power for a brown-out, disabled for EMP, hack or subdue', () => {
    const rows = buildTimers([{ publicTimers: [] }, { publicTimers: [pv('a', 1, 2000, { paused: true, unpowered: true, percent: 30 }), pv('b', 2, 3000, { paused: true, percent: 40 }), pv('c', 3, 900)] }], 200, 1, (p) => p);
    expect(rows.map((r) => [r.label, r.text, r.paused, r.unpowered, r.note, r.percent])).toEqual([
      ['c', '00:24', false, false, null, 50], ['a', '01:00', true, true, 'No power', 30], ['b', '01:34', true, false, 'Disabled', 40],
    ]);
    // frozen: the same row a second later reads the same
    expect(buildTimers([{ publicTimers: [] }, { publicTimers: [pv('a', 1, 2030, { paused: true, unpowered: true })] }], 230, 1, (p) => p)[0]!.text).toBe('01:00');
  });
});

describe('stealthLook', () => {
  it('shimmers the viewer\'s own stealthed object at its opacity, never fully invisible', () => {
    expect(stealthLook({ owner: 1, stealthOpacity: 128, detected: false }, 1)).toEqual({ alpha: 128 / 255, shimmer: true, outline: false });
    expect(stealthLook({ owner: 1, stealthOpacity: 10, detected: false }, 1).alpha).toBe(0.25);
  });
  it('outlines a detected enemy and draws everything else plainly', () => {
    expect(stealthLook({ owner: 2, stealthOpacity: 0, detected: true }, 1)).toEqual({ alpha: 1, shimmer: false, outline: true });
    expect(stealthLook({ owner: 2, stealthOpacity: 0, detected: false }, 1)).toEqual({ alpha: 1, shimmer: false, outline: false });
    expect(stealthLook({ owner: 1, stealthOpacity: 0, detected: false }, 1)).toEqual({ alpha: 1, shimmer: false, outline: false });
    expect(stealthLook({ owner: 1, stealthOpacity: 255, detected: false }, 1).shimmer).toBe(false); // fully visible: not stealthed
    expect(stealthLook({ owner: 1, stealthOpacity: 90, detected: true }, 1).outline).toBe(false); // an own object never gets the enemy outline
  });
});

describe('garrisonPips', () => {
  it('shows count out of capacity in the apparent owner\'s colour', () => {
    expect(garrisonPips(2, 4, 3)).toEqual({ filled: 2, capacity: 4, colorOf: 3, text: '2/4' });
    expect(garrisonPips(4, 4, null)).toEqual({ filled: 4, capacity: 4, colorOf: null, text: '4/4' });
    expect(garrisonPips(9, 4, 2)?.filled).toBe(4); // never more pips than seats
  });
  it('draws nothing for an empty building or one without a garrison', () => {
    expect(garrisonPips(0, 4, 1)).toBeNull();
    expect(garrisonPips(3, 0, 1)).toBeNull();
  });
});

describe('planBadgeAfter', () => {
  const plan = (p: 'bombardment' | 'holdTheLine' | null, player = 1): SimEvent => ({ type: 'battlePlanChanged', tick: 1, player, plan: p, source: 5 });
  it('follows the local player\'s last battlePlanChanged and clears on null', () => {
    const a = planBadgeAfter(null, [plan('bombardment')], 1);
    expect(a).toEqual({ plan: 'bombardment', label: 'Bombardment' });
    expect(planBadgeAfter(a, [plan('holdTheLine'), plan(null), plan('holdTheLine')], 1)).toEqual({ plan: 'holdTheLine', label: 'Hold the Line' });
    expect(planBadgeAfter(a, [plan(null)], 1)).toBeNull();
  });
  it('ignores another player\'s plan and other events', () => {
    const a = { plan: 'bombardment' as const, label: 'Bombardment' };
    expect(planBadgeAfter(a, [plan('holdTheLine', 2), { type: 'moneyChanged', tick: 1, player: 1, amount: 1, delta: 1 } as unknown as SimEvent], 1)).toBe(a);
  });
});

describe('buildShortcuts', () => {
  const cam = (id: string, label: string): UiCameosV0['cameos'][number] => ({ kind: 'commands', id, buttonImage: null, selectPortrait: null, upgradeCameos: [], textLabel: label, descriptLabel: null });
  const book = new CameoBook({
    images: { schema: 'gen.ui-images/0', atlases: [], images: [] } satisfies UiImagesV0,
    cameos: { schema: 'gen.ui-cameos/0', cameos: [cam('c.A', 'L:A'), cam('c.B', 'L:B'), cam('c.C', 'L:C')] } satisfies UiCameosV0,
    strings: { schema: 'gen.strings/0', language: 'English', strings: [{ key: 'l:a', value: 'A10 &Strike' }] } satisfies UiStringsV0,
  });
  const btn = (slot: number, command: string, power: string, state: ButtonInfo['state'], reason?: ButtonInfo['reason']): ButtonInfo => ({
    slot, command, action: 'specialPowerFromShortcut', state, ...(reason === undefined ? {} : { reason }), object: null, upgrade: null, cost: null, timeSec: null, power: { power, options: ['needTargetPos'], radius: 150 },
  });
  const buttons = [btn(2, 'c.B', 'zh.B', 'restricted', 'notReady'), btn(1, 'c.A', 'zh.A', 'active'), btn(3, 'c.C', 'zh.C', 'hidden', 'noScience')];

  it('a power with no building to fire it says which one it needs, on the tile and by name', () => {
    const lost: ButtonInfo = { ...btn(1, 'c.A', 'zh.A', 'restricted', 'invalidTarget'), missing: [{ kind: 'objects', ids: ['u2050.CommandHub'] }] };
    const [cell] = buildShortcuts([lost], book, [], 100, undefined, () => 'Command Hub');
    expect(cell).toMatchObject({ enabled: false, needs: 'Command Hub', readout: { label: 'No Hub' } });
  });
  it('has one cell per visible button in slot order, enabled only when the sim says active, with the readout of the best module', () => {
    const cells = buildShortcuts(buttons, book, [pv('zh.A', 1, 100), pv('zh.A', 2, 500), pv('zh.B', 3, 900)], 100);
    expect(cells.map((c) => [c.slot, c.command, c.enabled, c.readout.label])).toEqual([[1, 'c.A', true, 'Ready'], [2, 'c.B', false, '00:27']]);
    expect(cells[0]!.label.text).toBe('A10 Strike');
    expect(cells[0]!.click).toMatchObject({ kind: 'power', shortcut: true, radius: 150 });
    expect(cells).toHaveLength(2);
  });
  it('a power whose promotion card is not taken shows the rank that opens it, never a running countdown (Hardline at rank 1)', () => {
    const hardline: ButtonInfo = { ...btn(2, 'c.B', 'u2050.Power_Hardline', 'restricted', 'notReady'), power: { power: 'u2050.Power_Hardline', options: ['needTargetLine:400'], radius: 0, science: 'u2050.Science_Hardline' } };
    const card = (slot: number, command: string, id: string, excludes: string[]): ButtonInfo => ({ ...btn(slot, command, 'none', 'restricted'), action: 'purchaseScience', power: null, science: { id, cost: 1, prerequisites: [], excludes } });
    const purchase = [{ rank: 3 as const, commandSet: 'set3', buttons: [card(1, 'c.C', 'u2050.Science_Hardline', ['u2050.Science_Recall']), card(2, 'c.A', 'u2050.Science_Recall', ['u2050.Science_Hardline'])] }];
    // the module's clock runs from the Command Hub's completion: 2700 ticks, read at tick 630 (01:09 left)
    const atRank1 = buildShortcuts([hardline], book, [pv('u2050.Power_Hardline', 787, 2700, { percent: 17 })], 630, { rank: 1, sciences: ['u2050.Science_Argent', 'u2050.Science_Rank1'], purchase });
    expect(atRank1.map((c) => [c.readout.label, c.readout.ready, c.readout.percent, c.enabled])).toEqual([['Rank 3', false, 0, false]]);
    expect(atRank1[0]!.locked).toEqual({ why: 'rank', rank: 'Rank 3', card: 'C', rival: null });
    // at rank 3 with the card still on the panel it says so; with the rival taken it is locked for good
    const at3 = (sciences: string[]) => buildShortcuts([hardline], book, [pv('u2050.Power_Hardline', 787, 2700)], 630, { rank: 3, sciences, purchase })[0]!;
    expect([at3([]).readout.label, at3([]).locked?.why]).toEqual(['Take card', 'take']);
    expect([at3(['u2050.Science_Recall']).readout.label, at3(['u2050.Science_Recall']).locked]).toEqual(['Locked', { why: 'rival', rank: 'Rank 3', card: 'C', rival: 'A10 Strike' }]);
    // once the card is taken the sim makes it ready at once (Player.cpp:2562), and the tile reads the sim's clock again
    const taken = buildShortcuts([{ ...hardline, state: 'active', reason: undefined }], book, [pv('u2050.Power_Hardline', 787, 900, { percent: 100 })], 900, { rank: 3, sciences: ['u2050.Science_Hardline'], purchase });
    expect(taken.map((c) => [c.readout.label, c.readout.ready, c.enabled, c.locked])).toEqual([['Ready', true, true, null]]);
    // a power that needs no science, or a game that passes no sciences (Zero Hour hides those buttons), reads its clock as before
    expect(buildShortcuts([hardline], book, [pv('u2050.Power_Hardline', 787, 2700)], 630).map((c) => c.readout.label)).toEqual(['01:09']);
  });
  it('readyPowers lists the local player\'s powers that became ready, once each', () => {
    const ev = (player: number, power: string): SimEvent => ({ type: 'specialPowerReady', tick: 1, player, power, source: 1 });
    expect(readyPowers([ev(1, 'zh.A'), ev(2, 'zh.B'), ev(1, 'zh.A'), ev(1, 'zh.C')], 1)).toEqual(['zh.A', 'zh.C']);
  });
});

describe('superweaponName', () => {
  it('is the GUI string of the special power template, with no faction-pack prefix; null when the install lacks it', () => {
    const strings: Record<string, string> = { 'GUI:SuperweaponNeutronMissile': 'Nuclear Missile', 'GUI:Nuke_SuperweaponNeutronMissile': 'Nuclear Missile' };
    const lookup = (k: string): string | null => strings[k] ?? null;
    expect(superweaponName('zh.SuperweaponNeutronMissile', lookup)).toBe('Nuclear Missile');
    expect(superweaponName('zh.Nuke_SuperweaponNeutronMissile', lookup)).toBe('Nuclear Missile');
    expect(superweaponName('zh.SuperweaponUnknown', lookup)).toBeNull();
  });
});

describe('stealthCue', () => {
  it('cues the viewer\'s own stealthed unit: hidden while no detector sees it, detected while one does', () => {
    expect(stealthCue({ owner: 1, stealthOpacity: 128, detected: false }, 1)).toBe('hidden');
    expect(stealthCue({ owner: 1, stealthOpacity: 128, detected: true }, 1)).toBe('detected');
  });
  it('no cue once it moves or fires (not stealthed), and never for an object that is not the viewer\'s', () => {
    expect(stealthCue({ owner: 1, stealthOpacity: 0, detected: false }, 1)).toBeNull();
    expect(stealthCue({ owner: 1, stealthOpacity: 255, detected: false }, 1)).toBeNull();
    expect(stealthCue({ owner: 2, stealthOpacity: 128, detected: false }, 1)).toBeNull(); // an ally's stealthed unit arrives with an opacity too
    expect(stealthCue({ owner: 2, stealthOpacity: 0, detected: true }, 1)).toBeNull(); // a detected enemy keeps its outline, no cue
    expect(stealthCue({ owner: 1, stealthOpacity: 128, detected: false }, 2)).toBeNull(); // the enemy's view of the unit
  });
});

describe('stealthLine', () => {
  it('says one unit\'s state in a tag and a sentence', () => {
    expect(stealthLine(['hidden'])).toEqual({ tone: 'hidden', tag: 'Hidden', text: 'The enemy cannot see it' });
    expect(stealthLine(['detected'])).toEqual({ tone: 'detected', tag: 'Detected', text: 'An enemy detector can see it' });
    expect(stealthLine([null])).toEqual({ tone: 'seen', tag: 'Not hidden', text: 'The enemy can see it' });
  });
  it('counts a group, and has no line for a selection without stealth units', () => {
    expect(stealthLine(['hidden', 'hidden'])).toEqual({ tone: 'hidden', tag: 'Hidden', text: 'All 2 hidden' });
    expect(stealthLine(['hidden', null, null])).toEqual({ tone: 'seen', tag: 'Not hidden', text: '1 of 3 hidden' });
    expect(stealthLine(['hidden', 'detected', null])).toEqual({ tone: 'detected', tag: 'Detected', text: '1 of 3 hidden, 1 detected' });
    expect(stealthLine([])).toBeNull();
  });
});
