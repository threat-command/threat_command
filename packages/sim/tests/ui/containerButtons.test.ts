// The control bar of a container (solar.io, 2026-10-21: "only one evacuate button, and it should only highlight if it is carrying troops"). EA's command set for a transport has
// one exit button per seat plus Evacuate; the exit buttons all carry the evacuate icon in the data (`SSEvacButton`), so drawing every seat read as a row of Evacuate buttons.
// `ControlBar::doTransportInventoryUI` (ControlBarCommand.cpp:181-266) shows an exit button per PASSENGER with that passenger's image and hides the seats past the capacity;
// `getCommandAvailability` (:1385) restricts Evacuate while nobody is inside. The query answers both.
import { describe, expect, it } from 'vitest';
import type { OpenContainSlot, RulesetInput } from '../../src';
import { commandButtons } from '../../src';
import { baseCRuleset, makeCWorld } from '../fixtures/baseC';

/** The C ruleset's Truck (3 seats) with a command set like EA's `AmericaTransportCommandSet`: three exit seats and Evacuate. */
const withTruckSet = (): RulesetInput => {
  const r = baseCRuleset();
  const cmd = (id: string, action: string): never => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [] }) as never;
  return {
    ...r,
    commands: [...(r.commands ?? []), cmd('fx.CmdSeatExit', 'exitContainer'), cmd('fx.CmdEvac', 'evacuate')],
    commandSets: [...(r.commandSets ?? []), { id: 'fx.TruckSet', slots: [1, 2, 3, 4].map((slot) => ({ slot, command: 'fx.CmdSeatExit' })).concat([{ slot: 9, command: 'fx.CmdEvac' }]) }],
    objects: (r.objects ?? []).map((o) => (o.id === 'fx.C.Truck' ? { ...o, commandSet: 'fx.TruckSet' } : o)),
  } as RulesetInput;
};

const buttons = (w: ReturnType<typeof makeCWorld>, truck: number) => commandButtons(w.world, 1, [truck]).filter((b) => b.state !== 'hidden');

describe('the command buttons of a container', () => {
  it('an empty transport offers one Evacuate, restricted, and no exit seat', () => {
    const w = makeCWorld({ ruleset: withTruckSet() });
    const truck = w.make('fx.C.Truck');
    const all = commandButtons(w.world, 1, [truck.id]);
    expect(all.filter((b) => b.action === 'evacuate')).toHaveLength(1);
    expect(all.find((b) => b.action === 'evacuate')?.state).toBe('restricted');
    expect(all.filter((b) => b.action === 'exitContainer' && b.state !== 'hidden')).toEqual([]);
  });

  it('each passenger gets one exit button carrying that passenger, Evacuate turns active, and seats past the capacity stay hidden', () => {
    const w = makeCWorld({ ruleset: withTruckSet() });
    const truck = w.make('fx.C.Truck');
    const a = w.make('fx.C.Rider');
    const b = w.make('fx.C.Veteran');
    const slot = truck.slots.contain as OpenContainSlot;
    slot.add(a);
    slot.add(b);
    const shown = buttons(w, truck.id);
    const exits = shown.filter((x) => x.action === 'exitContainer');
    expect(exits.map((x) => [x.slot, x.passenger, x.passengerTemplate, x.state])).toEqual([[1, a.id, 'fx.C.Rider', 'active'], [2, b.id, 'fx.C.Veteran', 'active']]);
    expect(shown.filter((x) => x.action === 'evacuate').map((x) => x.state)).toEqual(['active']);
    // the 3-seat truck never shows its 4th seat, even when full
    slot.add(w.make('fx.C.Rider'));
    expect(buttons(w, truck.id).filter((x) => x.action === 'exitContainer')).toHaveLength(3);
    expect(commandButtons(w.world, 1, [truck.id]).find((x) => x.slot === 4)?.state).toBe('hidden');
  });
});
