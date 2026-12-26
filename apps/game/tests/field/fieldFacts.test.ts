// FI-5f UI: the field-order facts the sim worker tells the bar (apps/game/src/sim/fieldFacts.ts), on the real 2050 rules and the real sim. The point of these facts is that the bar
// says what the sim will do: "No room" exactly where `releaseWreck` is refused with illegalLocation, "Too far" exactly where `fitKit` is refused with invalidTarget. So each
// verdict is checked against the sim's own answer to the command. Fray is player 3; the numbers (Weld Rig 80 scrap, fit range 150) are the content's, written out by hand.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '@threat-command/sim';
import { fieldButtons, SET_DOWN_SLOT, TOW_SLOT, towTags } from '@threat-command/client/ui/fieldOrders';
import { fieldFactsOf, towMarksOf, towVerdict } from '../../src/sim/fieldFacts';
import { u2050World } from '../../../../packages/sim/tests/fixtures/u2050';
import type { U2050World } from '../../../../packages/sim/tests/fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const DEFENSIVE = 'u2050.Upgrade_GeneralGhostCell'; // F11: the wreck-tow gate is the Ghost Cell general (it was Defensive mode)

const wrecks = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
const towedBy = (w: SimObject): number => (w.components.find((c) => c.type === 'wreck') as unknown as { towedBy: number }).towedBy;
const rejected = (events: SimEvent[], type: string): string[] =>
  events.flatMap((e) => (e.type === 'commandRejected' && (e as { commandType: string }).commandType === type ? [(e as { reason: string }).reason] : []));
const nameOf = (id: string): string => ({ 'u2050.ChopShop': 'Chop Shop', 'u2050.WarRig': 'War Rig', 'u2050.Tinker': 'Tinker' } as Record<string, string>)[id] ?? id;

/** A Fray Tinker beside a fresh wreck (a Kiln Ram killed at 620, 500). */
function tinkerAndWreck(grant: boolean): { g: U2050World; tinker: SimObject; wreck: SimObject } {
  const g = u2050World(1);
  const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
  g.make('u2050.Ram', KILN, 620, 500).slots.body?.kill();
  g.run(2);
  if (grant) g.world.players[FRAY]?.upgrades.add(DEFENSIVE);
  return { g, tinker, wreck: wrecks(g)[0] as SimObject };
}

describe('the tow facts', () => {
  it('a Tinker without the Ghost Cell general has the facts but not the grant, and the bar shows no Tow button', () => {
    const { g, tinker } = tinkerAndWreck(false);
    const f = fieldFactsOf(g.world, FRAY, [tinker.id]);
    expect(f?.tow).toEqual({ tinkers: [tinker.id], granted: false, mode: DEFENSIVE, towing: [], blocked: [] });
    expect(fieldButtons(f, 'u2050', new Set(), nameOf)).toEqual([]);
  });

  it('the cursor\'s verdict is the sim\'s: a free wreck is null; no grant, a full hitch or a wreck already in tow are refused in WreckTow.order\'s words', () => {
    const { g, tinker, wreck } = tinkerAndWreck(false);
    expect(towVerdict(g.world, tinker, wreck)).toBe('prerequisites');
    g.world.players[FRAY]?.upgrades.add(DEFENSIVE);
    expect(towVerdict(g.world, tinker, wreck)).toBeNull();
    expect(towVerdict(g.world, tinker, tinker)).toBe('invalidTarget'); // not a wreck
    const other = g.make('u2050.Tinker', FRAY, 560, 560);
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tinker.id], target: wreck.id });
    g.run(120);
    expect(towedBy(wreck)).toBe(tinker.id);
    expect(towVerdict(g.world, tinker, wreck)).toBe('busy');
    expect(towVerdict(g.world, other, wreck)).toBe('invalidTarget'); // already in tow
    // and the sim answers the same: the second Tinker's order for the towed wreck is refused invalidTarget
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [other.id], target: wreck.id });
    expect(rejected(g.run(2), 'towWreck')).toEqual(['invalidTarget']);
  });

  it('a wreck in tow over open ground is clear: Set down is lit and the tag reads "In tow"; the sim sets it down', () => {
    const { g, tinker, wreck } = tinkerAndWreck(true);
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tinker.id], target: wreck.id });
    g.run(120);
    const f = fieldFactsOf(g.world, FRAY, [tinker.id]);
    expect(f?.tow).toMatchObject({ towing: [tinker.id], blocked: [] });
    expect(towMarksOf(g.world, FRAY)).toEqual([{ tinker: tinker.id, wreck: wreck.id, clear: true }]);
    expect(towTags(towMarksOf(g.world, FRAY))).toMatchObject([{ building: wreck.id, kind: 'mine', label: 'In tow' }]);
    const buttons = fieldButtons(f, 'u2050', new Set(), nameOf);
    expect(buttons.map((b) => [b.slot, b.command, b.state, b.lit ?? false, b.warn ?? false])).toEqual([
      [TOW_SLOT, 'u2050.Cmd_TowWreck', 'restricted', false, false],
      [SET_DOWN_SLOT, 'u2050.Cmd_SetDownWreck', 'active', true, false],
    ]);
    g.world.enqueue({ type: 'releaseWreck', player: FRAY, objects: [tinker.id] });
    expect(rejected(g.run(5), 'releaseWreck')).toEqual([]);
    expect(towedBy(wreck)).toBe(0);
    expect(towMarksOf(g.world, FRAY)).toEqual([]);
  });

  it('a wreck hanging over something is blocked: Set down warns NO ROOM and the tag turns "No room", exactly where the sim refuses illegalLocation', () => {
    const { g, tinker, wreck } = tinkerAndWreck(true);
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tinker.id], target: wreck.id });
    g.run(120);
    expect(towedBy(wreck)).toBe(tinker.id);
    // an Argent Sabre parked under the hanging wreck
    g.make('u2050.Sabre', ARGENT, wreck.pos.x, wreck.pos.y);
    const f = fieldFactsOf(g.world, FRAY, [tinker.id]);
    expect(f?.tow?.blocked).toEqual([tinker.id]);
    expect(towMarksOf(g.world, FRAY)).toEqual([{ tinker: tinker.id, wreck: wreck.id, clear: false }]);
    expect(towTags(towMarksOf(g.world, FRAY))).toMatchObject([{ kind: 'marked', label: 'No room' }]);
    const down = fieldButtons(f, 'u2050', new Set(), nameOf).find((b) => b.slot === SET_DOWN_SLOT);
    expect(down).toMatchObject({ state: 'active', warn: true, badge: 'NO ROOM', why: 'No room here: something is in the way. Move to open ground to set it down.' });
    expect(down?.lit).toBeUndefined();
    g.world.enqueue({ type: 'releaseWreck', player: FRAY, objects: [tinker.id] });
    expect(rejected(g.run(2), 'releaseWreck')).toEqual(['illegalLocation']);
    expect(towedBy(wreck)).toBe(tinker.id);
  });
});

describe('the kit facts', () => {
  it('a Rattler away from any Chop Shop, War Rig or Tinker has its refits out of reach (TOO FAR) and the sim refuses the fit; beside a Chop Shop it is in reach and fits', () => {
    const g = u2050World(1);
    const rattler = g.make('u2050.Rattler', FRAY, 400, 400);
    (g.world.players[FRAY] as { scrap?: number }).scrap = 100;
    const f = fieldFactsOf(g.world, FRAY, [rattler.id]);
    expect(f).toMatchObject({ scrap: 100, tow: null, fitAt: ['u2050.ChopShop', 'u2050.WarRig', 'u2050.Tinker'], fitRange: 150 });
    expect(f?.kits.map((k) => [k.kit, k.price, k.takers, k.fitted, k.inReach])).toEqual([
      ['u2050.Upgrade_FlakPod', 100, [rattler.id], [], []],
      ['u2050.Upgrade_WeldRig', 80, [rattler.id], [], []],
    ]);
    const weld = fieldButtons(f, 'u2050', new Set(), nameOf).find((b) => b.upgrade === 'u2050.Upgrade_WeldRig');
    expect(weld).toMatchObject({ command: 'u2050.Cmd_UpgradeWeldRig', state: 'active', warn: true, badge: 'TOO FAR', costText: '80 scrap', why: 'Too far from your Chop Shop, War Rig or Tinker. Kits are fitted within 150 of one.' });
    g.world.enqueue({ type: 'fitKit', player: FRAY, objects: [rattler.id], kit: 'u2050.Upgrade_WeldRig' });
    expect(rejected(g.run(2), 'fitKit')).toEqual(['invalidTarget']);
    g.make('u2050.ChopShop', FRAY, 400, 520); // 120 away
    const near = fieldFactsOf(g.world, FRAY, [rattler.id]);
    expect(near?.kits.map((k) => k.inReach)).toEqual([[rattler.id], [rattler.id]]);
    expect(fieldButtons(near, 'u2050', new Set(), nameOf).find((b) => b.upgrade === 'u2050.Upgrade_WeldRig')).toMatchObject({ state: 'active', costText: '80 scrap' });
    g.world.enqueue({ type: 'fitKit', player: FRAY, objects: [rattler.id], kit: 'u2050.Upgrade_WeldRig' });
    expect(rejected(g.run(2), 'fitKit')).toEqual([]);
    const after = fieldFactsOf(g.world, FRAY, [rattler.id]);
    expect(after?.scrap).toBe(20);
    expect(after?.kits.find((k) => k.kit === 'u2050.Upgrade_WeldRig')?.fitted).toEqual([rattler.id]);
    expect(fieldButtons(after, 'u2050', new Set(), nameOf).map((b) => [b.upgrade, b.state])).toEqual([
      ['u2050.Upgrade_FlakPod', 'cantAfford'],
      ['u2050.Upgrade_WeldRig', 'restricted'],
    ]);
  });
});

describe('no field facts where nothing tows or takes kits', () => {
  it('another faction\'s units, an enemy\'s Tinker and an empty selection give undefined (the ui message is unchanged)', () => {
    const g = u2050World(1);
    const argent = g.make('u2050.Sabre', ARGENT, 300, 300);
    const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
    const kiln = g.make('u2050.Ram', KILN, 200, 200);
    expect(fieldFactsOf(g.world, ARGENT, [argent.id, tinker.id])).toBeUndefined();
    expect(fieldFactsOf(g.world, KILN, [kiln.id])).toBeUndefined();
    expect(fieldFactsOf(g.world, FRAY, [])).toBeUndefined();
    expect(towMarksOf(g.world, ARGENT)).toEqual([]);
  });
});
