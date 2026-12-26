// One Firewall button, two steps (docs/plans/hacking-roster.md B8): each 2050 headquarters sells step I on its base bar; owning step I swaps in a bar that sells step II in the same slot
// (`upgrade.commandSet`), so step II is in no bar and the sim refuses it until then. The swap follows a captured headquarters to its new owner and survives a Fray Hideout packing and unpacking.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;

interface Hq { template: string; owner: number; step1: string; step2: string; cmd1: string; cmd2: string }
const HQS: Hq[] = [
  { template: 'u2050.CommandHub', owner: ARGENT, step1: 'u2050.Upgrade_MeshFirewallI', step2: 'u2050.Upgrade_MeshFirewallII', cmd1: 'u2050.Cmd_UpgradeMeshFirewallI', cmd2: 'u2050.Cmd_UpgradeMeshFirewallII' },
  { template: 'u2050.CommandBunker', owner: KILN, step1: 'u2050.Upgrade_AirGapI', step2: 'u2050.Upgrade_AirGapII', cmd1: 'u2050.Cmd_UpgradeAirGapI', cmd2: 'u2050.Cmd_UpgradeAirGapII' },
  { template: 'u2050.Hideout', owner: FRAY, step1: 'u2050.Upgrade_ScramblerI', step2: 'u2050.Upgrade_ScramblerII', cmd1: 'u2050.Cmd_UpgradeScramblerI', cmd2: 'u2050.Cmd_UpgradeScramblerII' },
];
const NULL_DIRECTIVE: Hq = { template: 'u2050.Core', owner: 1, step1: 'u2050.Upgrade_FirewallI', step2: 'u2050.Upgrade_FirewallII', cmd1: 'u2050.Cmd_UpgradeFirewallI', cmd2: 'u2050.Cmd_UpgradeFirewallII' };

/** The commands on the object's current bar, by slot. */
const bar = (w: U2050World, o: SimObject): Map<number, string> => {
  const set = w.world.content.commandSets.get(o.commandSet ?? '');
  expect(set, `${o.template.id} has a command set`).toBeDefined();
  return new Map((set?.slots ?? []).map((s) => [s.slot, s.command]));
};
const firewallButtons = (w: U2050World, o: SimObject, hq: Hq): [number, string][] => [...bar(w, o)].filter(([, c]) => c === hq.cmd1 || c === hq.cmd2);

function checkOneButton(w: U2050World, hq: Hq): void {
  const o = w.make(hq.template, hq.owner, 800, 800);
  w.run(2);
  const before = firewallButtons(w, o, hq);
  expect(before, 'base bar: step I only').toHaveLength(1);
  expect(before[0]?.[1]).toBe(hq.cmd1);
  const slot = before[0]?.[0] as number;
  // step II is in no bar yet, so the sim refuses a sent command to buy it
  const money = w.world.players[hq.owner]?.money;
  w.world.enqueue({ type: 'upgrade', player: hq.owner, objects: [o.id], upgrade: hq.step2 } as never);
  w.run(2);
  expect(w.events.filter((e) => e.type === 'commandRejected').map((e) => (e as { reason: string }).reason)).toContain('notInCommandSet');
  expect(w.world.players[hq.owner]?.money).toBe(money);
  expect(w.world.players[hq.owner]?.upgrades.has(hq.step2)).toBe(false);
  // owning step I: the same slot sells step II
  w.world.services.economy.addPlayerUpgrade(hq.owner, hq.step1);
  const after = firewallButtons(w, o, hq);
  expect(after, 'swapped bar: still one Firewall button').toHaveLength(1);
  expect(after[0]).toEqual([slot, hq.cmd2]);
}

describe('one Firewall button per headquarters', () => {
  for (const hq of HQS) {
    it(`${hq.template}: step I, then the same slot sells step II; step II cannot be bought first`, () => {
      checkOneButton(u2050World(5), hq);
    });
  }
  it('u2050.Core (Null Directive): step I, then the same slot sells step II', () => {
    const players: PlayerSetup[] = [
      { index: 1, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'u2050.FactionArgent', color: 2, money: 100000 },
    ];
    checkOneButton(u2050World(5, undefined, 300, undefined, players), NULL_DIRECTIVE);
  });
});

describe('the swap follows the headquarters', () => {
  it('a captured Command Bunker shows its new owner\'s step, and goes back to step I when the new owner lacks it', () => {
    const w = u2050World(5);
    const hq = HQS[1] as Hq;
    const o = w.make(hq.template, KILN, 800, 800);
    w.run(2);
    w.world.services.economy.addPlayerUpgrade(KILN, hq.step1);
    expect(firewallButtons(w, o, hq)[0]?.[1]).toBe(hq.cmd2);
    w.world.changeOwner(o, FRAY, 'capture'); // Fray holds no Air Gap step
    expect(firewallButtons(w, o, hq)[0]?.[1], 'the new owner has not bought step I').toBe(hq.cmd1);
    w.world.services.economy.addPlayerUpgrade(FRAY, hq.step1);
    w.world.changeOwner(o, KILN, 'capture');
    expect(firewallButtons(w, o, hq)[0]?.[1], 'back with an owner that holds step I').toBe(hq.cmd2);
    w.world.changeOwner(o, ARGENT, 'capture'); // Argent holds neither
    expect(firewallButtons(w, o, hq)[0]?.[1]).toBe(hq.cmd1);
  });

  it('a Fray Hideout packed and unpacked after step I still shows step II', () => {
    const w = u2050World(5);
    const hq = HQS[2] as Hq;
    const hideout = w.make(hq.template, FRAY, 800, 800);
    w.run(2);
    w.world.services.economy.addPlayerUpgrade(FRAY, hq.step1);
    w.world.enqueue({ type: 'specialPower', player: FRAY, objects: [hideout.id], power: 'u2050.Ability_HideoutPack' } as never);
    w.run(200);
    const caravan = [...w.world.objects()].find((o) => o.template.id === 'u2050.Caravan' && o.owner === FRAY) as SimObject;
    expect(caravan, 'the Hideout became a Caravan').toBeDefined();
    w.world.enqueue({ type: 'specialPower', player: FRAY, objects: [caravan.id], power: 'u2050.Ability_CaravanUnpack' } as never);
    w.run(200);
    const again = [...w.world.objects()].find((o) => o.template.id === 'u2050.Hideout' && o.owner === FRAY) as SimObject;
    expect(again, 'the Caravan unpacked into a Hideout').toBeDefined();
    expect(firewallButtons(w, again, hq).map(([, c]) => c)).toEqual([hq.cmd2]);
  });
});
