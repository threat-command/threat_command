// The GLA client models (GLA milestone plan section 7, WP-D acceptance 2): the power meter, the tunnel panel (mutation 25), the disguise look, masked holes, the hole timer, the enter
// cursors, the Sneak Attack ghost, the toggles on the bar, the Combat Bike and the Battle Bus. Pure facts in, plain data out; counts are asserted.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileContent } from '@threat-command/sim';
import type { SimEvent } from '@threat-command/sim';
import { glaRuleset } from '../../../sim/tests/fixtures/glaEngine';
import { buildGrid, clickFor } from '../../src/ui/controlBarModel';
import type { ButtonInfo } from '../../src/ui/controlBarModel';
import { CameoBook } from '../../src/ui/cameoBook';
import {
  ENTER_CURSOR_LABEL, HIDDEN_TUNNEL_PANEL, HoleTimers, SALVAGE_FLASH, busState, drawnAs, enterCommand, enterCursor, enterCursorKindOf, fadeIn, powerMeterVisible, recrewCursor, riderLine, rulesRecrew,
  riderToast, salvageText, sideEnergyObjects, toggleBadge, tunnelEvacuateCommand, tunnelExitCommand, tunnelPanel, weaponSwitchLit,
} from '../../src/ui/glaModel';
import { confirm, nextQuery, onAnswer, movePointer, startPlacement } from '../../src/ui/placement';
import { confirmCommand, startEnterTargeting, startFireTargeting } from '../../src/ui/targeting';

describe('the power meter', () => {
  const content = compileContent(glaRuleset());
  it('a side with no energy object has no meter: the GLA fixture side has none, the USA side of the same ruleset has one', () => {
    expect(sideEnergyObjects(content, 'fxg.FactionGla')).toBe(false);
    expect(sideEnergyObjects(content, 'fx.FactionUsa')).toBe(true);
    // an unknown faction keeps the meter: nothing is hidden on a guess
    expect(sideEnergyObjects(content, 'zh.Nowhere')).toBe(true);
  });
  it('the meter shows unless the side has no energy object and its block shows none, so a captured plant would still show', () => {
    expect(powerMeterVisible(undefined, undefined)).toBe(true);
    expect(powerMeterVisible(true, { energyProduction: 0, energyConsumption: 0 })).toBe(true);
    expect(powerMeterVisible(false, { energyProduction: 0, energyConsumption: 0 })).toBe(false);
    expect(powerMeterVisible(false, { energyProduction: 5, energyConsumption: 0 })).toBe(true);
    expect(powerMeterVisible(false, { energyProduction: 0, energyConsumption: 3 })).toBe(true);
  });
});

describe('the tunnel panel (mutation 25: only the selected tunnel\'s occupants)', () => {
  const poses = new Map([[10, { template: 'zh.Rebel', health: 1 }], [11, { template: 'zh.Terrorist', health: 0.5 }], [12, { template: 'zh.Rebel', health: 0.25 }]]);
  const poseOf = (id: number) => poses.get(id);
  const nameOf = (t: string) => t.replace('zh.', '');
  const block = { tunnel: { count: 3, max: 10, ids: [10, 11, 12] } };
  const own = (id: number, tunnel = true, owner = 1) => ({ id, owner, tunnel });

  it('lists the whole network\'s occupants in entry order whichever tunnel they entered, with count and capacity', () => {
    // 10 and 11 entered tunnel 2, 12 entered tunnel 3; tunnel 2 is selected and still all three are there
    const p = tunnelPanel([own(2)], 1, block, poseOf, nameOf);
    expect(p.visible).toBe(true);
    expect(p.occupants.map((o) => o.id)).toEqual([10, 11, 12]);
    expect(p.occupants.map((o) => o.name)).toEqual(['Rebel', 'Terrorist', 'Rebel']);
    expect(p.occupants.map((o) => o.health)).toEqual([1, 0.5, 0.25]);
    expect([p.count, p.max, p.full, p.canEvacuate]).toEqual([3, 10, false, true]);
    // the other tunnel's panel is the same list: a unit entering any tunnel appears in every tunnel's panel
    expect(tunnelPanel([own(3)], 1, block, poseOf, nameOf).occupants.map((o) => o.id)).toEqual([10, 11, 12]);
  });
  it('is full at capacity, empty without occupants, and Evacuate needs an occupant', () => {
    expect(tunnelPanel([own(2)], 1, { tunnel: { count: 10, max: 10, ids: [10] } }, poseOf, nameOf).full).toBe(true);
    const empty = tunnelPanel([own(2)], 1, { tunnel: { count: 0, max: 10, ids: [] } }, poseOf, nameOf);
    expect([empty.visible, empty.occupants.length, empty.canEvacuate]).toEqual([true, 0, false]);
  });
  it('an occupant the snapshot does not show is still a row', () => {
    const p = tunnelPanel([own(2)], 1, { tunnel: { count: 1, max: 10, ids: [99] } }, poseOf, nameOf);
    expect(p.occupants).toEqual([{ id: 99, template: '', name: 'Unit 99', health: 1 }]);
  });
  it('is hidden without a selection, for a selection that is not all own tunnels, and without a block', () => {
    expect(tunnelPanel([], 1, block, poseOf, nameOf)).toBe(HIDDEN_TUNNEL_PANEL);
    expect(tunnelPanel([own(2, false)], 1, block, poseOf, nameOf).visible).toBe(false);
    expect(tunnelPanel([own(2), own(5, false)], 1, block, poseOf, nameOf).visible).toBe(false);
    expect(tunnelPanel([own(2, true, 2)], 1, block, poseOf, nameOf).visible).toBe(false);
    expect(tunnelPanel([own(2)], 1, undefined, poseOf, nameOf).visible).toBe(false);
  });
  it('the exit button and Evacuate are the sim\'s commands', () => {
    expect(tunnelExitCommand(1, 2, 11)).toEqual({ type: 'exit', player: 1, objects: [2], passenger: 11 });
    expect(tunnelEvacuateCommand(1, [2, 3])).toEqual({ type: 'evacuate', player: 1, objects: [2, 3] });
  });
});

describe('disguise rendering', () => {
  it('a disguised object is drawn as the disguise in the disguised player\'s colour; an undisguised one as itself', () => {
    expect(drawnAs({ template: 'zh.BombTruck', owner: 1, disguise: { template: 'zh.Crusader', player: 2 } })).toEqual({ template: 'zh.Crusader', owner: 2, disguised: true });
    expect(drawnAs({ template: 'zh.BombTruck', owner: 1, disguise: { template: 'zh.Crusader', player: 1 } })).toEqual({ template: 'zh.Crusader', owner: 1, disguised: true });
    expect(drawnAs({ template: 'zh.Rebel', owner: 1, disguise: null })).toEqual({ template: 'zh.Rebel', owner: 1, disguised: false });
    expect(drawnAs({ template: 'zh.Rebel', owner: 1 })).toEqual({ template: 'zh.Rebel', owner: 1, disguised: false });
  });
  it('the cross-fade runs from 0 to 1 over half a second and clamps', () => {
    expect([fadeIn(-5), fadeIn(0), fadeIn(250), fadeIn(500), fadeIn(900)]).toEqual([0, 0, 0.5, 1, 1]);
  });
});

describe('the rebuild timer of a hole', () => {
  const ev = (e: Partial<SimEvent> & { type: string }): SimEvent => e as unknown as SimEvent;
  it('counts down the worker\'s respawn delay from the hole being made, then says the worker is coming', () => {
    const t = new HoleTimers();
    t.onEvent(ev({ type: 'holeCreated', tick: 100, hole: 7, structure: 'zh.GLABarracks', owner: 1 }));
    expect(t.label(7, 100, 20000)).toEqual({ text: 'Rebuild in 20 s', secondsLeft: 20 });
    expect(t.label(7, 100 + 30 * 5, 20000).text).toBe('Rebuild in 15 s');
    expect(t.label(7, 100 + 599, 20000).text).toBe('Rebuild in 1 s');
    expect(t.label(7, 100 + 600, 20000)).toEqual({ text: 'Worker coming', secondsLeft: 0 });
  });
  it('says Rebuilding once the worker was ordered, and forgets a hole that died; a hole met late counts from first sight', () => {
    const t = new HoleTimers();
    t.onEvent(ev({ type: 'holeCreated', tick: 0, hole: 7, structure: 'x', owner: 1 }));
    t.onEvent(ev({ type: 'rebuildStarted', tick: 600, hole: 7, worker: 8, template: 'x' }));
    expect(t.label(7, 610, 20000)).toEqual({ text: 'Rebuilding', secondsLeft: null });
    t.onEvent(ev({ type: 'objectDied', tick: 700, victim: 7 }));
    // never seen: first sight at tick 900 starts the count
    expect(t.label(7, 900, 20000).text).toBe('Rebuild in 20 s');
    expect(t.label(7, 960, 20000).text).toBe('Rebuild in 18 s');
  });
});

describe('enter cursors and the commands they become', () => {
  it('names the eight actions (Fray\'s Tow the eighth, FI-5f UI), plus the labels of the base shield and of a wreck (no action: they say how a shape can be shot, if at all), and is red with the sim\'s refusal', () => {
    expect(Object.keys(ENTER_CURSOR_LABEL)).toEqual(['hijack', 'carBomb', 'sabotage', 'recrew', 'boobyTrap', 'capture', 'tap', 'latch', 'tow', 'shield', 'wreck']);
    expect(enterCursor('tow', null)).toEqual({ kind: 'tow', label: 'Tow wreck', valid: true, reason: null });
    expect(enterCursor('hijack', null)).toEqual({ kind: 'hijack', label: 'Hijack', valid: true, reason: null });
    expect(enterCursor('hijack', undefined).valid).toBe(true); // before the sim's answer: the cursor is not red
    expect(enterCursor('sabotage', 'invalidTarget')).toEqual({ kind: 'sabotage', label: 'Sabotage', valid: false, reason: 'invalidTarget' });
  });
  it('the cursor kind of a button: the three enter actions, the Rebel\'s booby trap and capture, nothing for the rest', () => {
    expect(enterCursorKindOf('hijackVehicle', 'zh.Command_GLAInfantryHijack', null)).toBe('hijack');
    expect(enterCursorKindOf('convertToCarBomb', 'x', null)).toBe('carBomb');
    expect(enterCursorKindOf('sabotageBuilding', 'x', null)).toBe('sabotage');
    expect(enterCursorKindOf('specialPower', 'zh.Command_GLAInfantryRebelBoobyTrapAttack', 'zh.SpecialAbilityRebelBoobyTrapAttack')).toBe('boobyTrap');
    expect(enterCursorKindOf('specialPower', 'zh.Command_GLAInfantryRebelCaptureBuilding', 'zh.SpecialAbilityRebelCaptureBuilding')).toBe('capture');
    expect(enterCursorKindOf('specialPower', 'zh.Command_ScudStorm', 'zh.SuperweaponScudStorm')).toBeNull();
  });
  it('the re-crew cursor: infantry over a vehicle, valid only over an unmanned one', () => {
    expect(recrewCursor(true, true, true)).toEqual({ kind: 'recrew', label: 'Re-crew', valid: true, reason: null });
    expect(recrewCursor(true, true, false)).toMatchObject({ kind: 'recrew', valid: false, reason: 'notUnmanned' });
    expect(recrewCursor(false, true, true)).toBeNull();
    expect(recrewCursor(true, false, true)).toBeNull();
  });
  it('the re-crew cursor is only for a ruleset that can empty a vehicle: yes with a pilot-killing weapon (Zero Hour), no for the shipped 2050 rules', () => {
    const weapons = (type: string) => ({ weapons: { entries: [{ id: 'a', damage: { type: 'armorPiercing' } }, { id: 'b', damage: { type } }] } });
    expect(rulesRecrew(weapons('killPilot'))).toBe(true);
    expect(rulesRecrew(weapons('explosion'))).toBe(false);
    expect(rulesRecrew(null)).toBe(true);
    const shipped = JSON.parse(readFileSync(new URL('../../../../content/packs/u2050-rules/rules/weapons.json', import.meta.url), 'utf8')) as { entries: unknown[] };
    expect(shipped.entries.length).toBeGreaterThan(50);
    expect(rulesRecrew({ weapons: shipped })).toBe(false);
  });
  it('a confirmed enter click walks the selected units into the target (`enterAndCollide`); only an object of the button\'s relation fits', () => {
    const state = startEnterTargeting({ enter: 'hijack', target: { kind: 'target', position: false, enemy: true, neutral: false, ally: false } }, 'zh.Command_GLAInfantryHijack', [5, 6]);
    expect(confirmCommand(state, 1, { kind: 'object', id: 40, relation: 'enemy', pos: { x: 1, y: 2 } })).toEqual({ type: 'enterAndCollide', player: 1, objects: [5, 6], target: 40, kind: 'hijack' });
    expect(confirmCommand(state, 1, { kind: 'object', id: 41, relation: 'ally', pos: { x: 1, y: 2 } })).toBeNull();
    expect(confirmCommand(state, 1, { kind: 'ground', pos: { x: 1, y: 2 } })).toBeNull();
    expect(enterCommand(1, [5], 9, 'carBomb')).toEqual({ type: 'enterAndCollide', player: 1, objects: [5], target: 9, kind: 'carBomb' });
  });
  it('a weapon button that takes a target fires its slot at the object or the point', () => {
    const state = startFireTargeting({ slot: 'secondary', target: { kind: 'target', position: true, enemy: false, neutral: false, ally: false } }, 'zh.Command_GLAToxinTractorContaminateGround', [3]);
    expect(confirmCommand(state, 1, { kind: 'ground', pos: { x: 10, y: 20 } })).toEqual({ type: 'fireWeapon', player: 1, objects: [3], slot: 'secondary', pos: { x: 10, y: 20 } });
    const snipe = startFireTargeting({ slot: 'secondary', target: { kind: 'target', position: false, enemy: true, neutral: false, ally: false } }, 'zh.Command_Snipe', [3]);
    expect(confirmCommand(snipe, 1, { kind: 'object', id: 77, relation: 'enemy', pos: { x: 0, y: 0 } })).toEqual({ type: 'fireWeapon', player: 1, objects: [3], slot: 'secondary', target: 77 });
  });
});

describe('the Sneak Attack ghost (a placement driven by the power)', () => {
  const green = (s: ReturnType<typeof startPlacement>) => {
    let st = movePointer(s, { x: 100, y: 200 });
    const q = nextQuery(st);
    st = q.state;
    return onAnswer(st, q.query!.id, 'ok');
  };
  it('the query asks the sim about the power\'s object from the source object; a green ghost fires the power at the spot with the yaw', () => {
    const s = startPlacement('zh.GLASneakAttackTunnelNetwork', 42, 90, { power: 'zh.SuperweaponSneakAttack', shortcut: false });
    expect(nextQuery(movePointer(s, { x: 1, y: 2 })).query).toMatchObject({ dozer: 42, template: 'zh.GLASneakAttackTunnelNetwork', yawDeg: 90 });
    const cmds = confirm(green(s), 1);
    expect(cmds).toEqual([{ type: 'specialPowerConstruct', player: 1, objects: [42], power: 'zh.SuperweaponSneakAttack', pos: { x: 100, y: 200 }, yaw: Math.PI / 2 }]);
  });
  it('the shortcut twin has no source object', () => {
    const s = startPlacement('zh.GLASneakAttackTunnelNetwork', 0, 0, { power: 'zh.SuperweaponSneakAttack', shortcut: true });
    expect(confirm(green(s), 1)).toEqual([{ type: 'specialPowerConstructShortcut', player: 1, power: 'zh.SuperweaponSneakAttack', pos: { x: 100, y: 200 }, yaw: 0 }]);
  });
  it('a red ghost fires nothing, and an ordinary placement is still `build`', () => {
    const s = startPlacement('zh.GLASneakAttackTunnelNetwork', 42, 0, { power: 'p', shortcut: false });
    let st = movePointer(s, { x: 1, y: 1 });
    const q = nextQuery(st);
    st = onAnswer(q.state, q.query!.id, 'objectsInTheWay');
    expect(confirm(st, 1)).toEqual([]);
    expect(confirm(green(startPlacement('zh.GLABarracks', 3)), 1)[0]).toMatchObject({ type: 'build', template: 'zh.GLABarracks' });
  });
});

describe('toggles and the bar', () => {
  const base: ButtonInfo = { slot: 1, command: 'zh.Command_SetDemoTrapProximityDetonation', action: 'switchWeapon', state: 'active', object: null, upgrade: null, cost: null, timeSec: null };
  it('a checkLike weapon switch is lit when its slot is the locked one, the primary slot\'s when nothing is locked', () => {
    expect(weaponSwitchLit('secondary', ['okForMultiSelect', 'checkLike'], 'secondary')).toBe(true);
    expect(weaponSwitchLit('secondary', ['checkLike'], 'tertiary')).toBe(false);
    expect(weaponSwitchLit('primary', ['checkLike'], null)).toBe(true);
    expect(weaponSwitchLit('secondary', ['checkLike'], null)).toBe(false);
    expect(weaponSwitchLit('secondary', ['okForMultiSelect'], 'secondary')).toBe(false); // not a toggle (Detonate)
    expect(weaponSwitchLit(null, ['checkLike'], null)).toBe(false);
  });
  it('the badges of the worker\'s fake / real swap and the Demo Trap modes', () => {
    expect(['Command_UpgradeGLAWorkerFakeCommandSet', 'Command_UpgradeGLAWorkerRealCommandSet', 'Command_SetDemoTrapProximityDetonation', 'Command_SetDemoTrapManualDetonation', 'Command_DetonateDemoTrap', 'Command_Stop'].map(toggleBadge))
      .toEqual(['FAKE', 'REAL', 'PROX', 'MAN', 'BOOM', null]);
  });
  it('clickFor knows the GLA buttons: a mode switch, a fire button with or without a target, the three enters and the Sneak Attack', () => {
    expect(clickFor({ action: 'switchWeapon', object: null, upgrade: null, weaponSlot: 'secondary' })).toEqual({ kind: 'switchWeapon', slot: 'secondary' });
    expect(clickFor({ action: 'fireWeapon', object: null, upgrade: null, weaponSlot: 'primary', options: [] })).toEqual({ kind: 'fireWeapon', slot: 'primary', target: { kind: 'none' } });
    expect(clickFor({ action: 'fireWeapon', object: null, upgrade: null, weaponSlot: 'secondary', options: ['needTargetEnemyObject'] })).toMatchObject({ kind: 'fireWeapon', target: { kind: 'target', enemy: true } });
    expect(clickFor({ action: 'hijackVehicle', object: null, upgrade: null, options: ['needTargetEnemyObject'] })).toMatchObject({ kind: 'enter', enter: 'hijack' });
    expect(clickFor({ action: 'convertToCarBomb', object: null, upgrade: null, options: ['needTargetNeutralObject', 'needTargetAllyObject'] })).toMatchObject({ kind: 'enter', enter: 'carBomb', target: { neutral: true, ally: true } });
    expect(clickFor({ action: 'sabotageBuilding', object: null, upgrade: null, options: [] })).toMatchObject({ kind: 'enter', enter: 'sabotage' });
    expect(clickFor({ action: 'specialPowerConstruct', object: 'zh.GLASneakAttackTunnelNetwork', upgrade: null, power: { power: 'zh.SuperweaponSneakAttack', options: [], radius: 0 } }))
      .toEqual({ kind: 'powerConstruct', power: 'zh.SuperweaponSneakAttack', object: 'zh.GLASneakAttackTunnelNetwork', shortcut: false });
    expect(clickFor({ action: 'specialPowerConstructFromShortcut', object: 'o', upgrade: null, power: { power: 'p', options: [], radius: 0 } })).toMatchObject({ kind: 'powerConstruct', shortcut: true });
    // a switch with no slot stays inert
    expect(clickFor({ action: 'switchWeapon', object: null, upgrade: null })).toEqual({ kind: 'none' });
  });
  it('the grid cell carries the lit state and the badge', () => {
    const book = new CameoBook({ images: { schema: 'gen.ui-images/0', atlases: [], images: [] }, cameos: { schema: 'gen.ui-cameos/0', cameos: [] }, strings: { schema: 'gen.strings/0', language: 'English', strings: [] } } as never);
    const cells = buildGrid([{ ...base, lit: true, weaponSlot: 'secondary', options: ['checkLike'] }, { ...base, slot: 2, command: 'zh.Command_SetDemoTrapManualDetonation', weaponSlot: 'tertiary' }], book);
    expect([cells[0]?.lit, cells[0]?.badge, cells[1]?.lit, cells[1]?.badge]).toEqual([true, 'PROX', false, 'MAN']);
    expect(cells[0]?.enabled).toBe(true);
  });
});

describe('the Combat Bike, the Battle Bus and salvage', () => {
  it('the bike\'s facts line and rider toast name the rider or the toppling empty bike', () => {
    expect([riderLine('Rebel'), riderLine(null), riderToast('Kell'), riderToast(null)]).toEqual(['Rider: Rebel', 'Empty: it topples', 'Rider: Kell', 'The bike is empty']);
  });
  it('a bus is in its second life only with an undead body and the secondLife condition', () => {
    expect([busState(true, true), busState(true, false), busState(false, true)]).toEqual(['secondLife', 'normal', 'normal']);
  });
  it('a salvage pickup says what it gave and flashes in a colour of its kind', () => {
    expect([salvageText('armor', 0), salvageText('weapon', 0), salvageText('level', 0), salvageText('money', 60)]).toEqual([
      'Salvage: armour plating', 'Salvage: weapon upgrade', 'Salvage: promoted', 'Salvage: +$60',
    ]);
    expect(new Set(Object.values(SALVAGE_FLASH)).size).toBe(4);
  });
});
