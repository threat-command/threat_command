// The M5 command handlers (WP-A; plan 5.5, 6.2; docs/components/commands.md). Every rejection reason a handler can raise has a
// test; the slot-owned reasons (`illegalLocation`, `full`) are checked as pass-through from stand-in slots of WP-B and WP-C.
import { describe, expect, it } from 'vitest';
import type { BuildAssistant, CommandRejectReason, ContainSlot, DockSlot, DozerSlot, SimObject } from '../../src';
import { aWorld } from '../fixtures/baseA';
import type { AWorld } from '../fixtures/baseA';

const at = (a: AWorld, template: string, x = 300, y = 300, owner = 1): SimObject => a.world.create(template, owner, { x, y, z: 0 }, 0);
const reasons = (a: AWorld): CommandRejectReason[] => a.ofType('commandRejected').map((e) => e.reason);
const train = (a: AWorld, producer: SimObject, template: string, count?: number): void =>
  a.world.enqueue({ type: 'train', player: producer.owner, objects: [producer.id], template, ...(count === undefined ? {} : { count }) });
const money = (a: AWorld, p = 1): number => a.world.players[p]?.money ?? NaN;

function fakeDozer(over: Partial<DozerSlot> = {}): DozerSlot & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    construct: (t, p) => (calls.push(`construct ${t} ${p.x},${p.y}`), { ok: true, structure: 99 }),
    resume: (s) => (calls.push(`resume ${s}`), true),
    repair: (t) => (calls.push(`repair ${t}`), true),
    cancelTask: () => void calls.push('cancelTask'),
    task: () => 'none',
    ...over,
  };
}

describe('train', () => {
  it('queues `count` entries, withdrawing each at queue time; the first unaffordable one is rejected cannotAfford and ends the command', () => {
    const a = aWorld({ money: 3000 });
    const factory = at(a, 'fx.WarFactory');
    at(a, 'fx.SupplyCenter', 600, 300); // the tank's prerequisite chain: a completed war factory
    train(a, factory, 'fx.Tank', 4);
    a.step(1);
    expect(factory.slots.production?.entries()).toHaveLength(3);
    expect(money(a)).toBe(3000 - 2400);
    expect(reasons(a)).toEqual(['cannotAfford']);
  });

  it('rejects notInCommandSet for a template the producer\'s command set has no button for (mutation 8)', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.NotInSet');
    a.step(1);
    expect(reasons(a)).toEqual(['notInCommandSet']);
    expect(factory.slots.production?.entries()).toEqual([]);
    expect(money(a)).toBe(10000);
  });

  it('rejects notBuildable for a template whose buildable status is no, or aiOnly for a human player', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.Hidden');
    train(a, factory, 'fx.AiOnly');
    a.step(1);
    expect(reasons(a)).toEqual(['notBuildable', 'notBuildable']);
  });

  it('an aiOnly template is allowed for a computer player', () => {
    const a = aWorld({ players: [{ index: 1, faction: 'fx.FactionUsa', color: 1, money: 1000, type: 'computer' }] });
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.AiOnly');
    a.step(1);
    expect(reasons(a)).toEqual([]);
    expect(factory.slots.production?.entries()).toHaveLength(1);
  });

  it('rejects prerequisites for a science or a building the player lacks, and accepts once both are there', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.Gated');
    a.step(1);
    expect(reasons(a)).toEqual(['prerequisites']);
    a.world.services.economy.addScience(1, 'fx.SCIENCE_Rank2');
    train(a, factory, 'fx.Gated');
    a.step(1);
    expect(reasons(a)).toEqual(['prerequisites', 'prerequisites']); // the science alone is not enough: the plant is missing
    at(a, 'fx.PowerPlant', 600, 300);
    train(a, factory, 'fx.Gated');
    a.step(1);
    expect(reasons(a)).toHaveLength(2);
    expect(factory.slots.production?.entries()).toHaveLength(1);
  });

  it('a prerequisite building counts only when it is complete (mutation 7)', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    a.world.services.economy.addScience(1, 'fx.SCIENCE_Rank2');
    const plant = a.world.create('fx.PowerPlant', 1, { x: 600, y: 300, z: 0 }, 0, { underConstruction: true });
    plant.constructionPercent = 50;
    train(a, factory, 'fx.Gated');
    a.step(1);
    expect(reasons(a)).toEqual(['prerequisites']);
    a.world.completeConstruction(plant, null);
    train(a, factory, 'fx.Gated');
    a.step(1);
    expect(reasons(a)).toEqual(['prerequisites']);
    expect(factory.slots.production?.entries()).toHaveLength(1);
  });

  it('ignorePrerequisites skips the prerequisite list', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.Free');
    a.step(1);
    expect(reasons(a)).toEqual([]);
    expect(factory.slots.production?.entries()).toHaveLength(1);
  });

  it('rejects queueFull when the producer\'s queue holds MaxQueueEntries', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.Plain', 4);
    a.step(1);
    expect(factory.slots.production?.entries()).toHaveLength(3);
    expect(reasons(a)).toEqual(['queueFull']);
  });

  it('rejects maxSimultaneous when existing plus queued objects of the type reach its limit; a link key shares the limit among existing objects', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    at(a, 'fx.Limited', 500, 500); // one exists
    train(a, factory, 'fx.Limited', 2);
    a.step(1);
    expect(factory.slots.production?.entries()).toHaveLength(1); // one more fits, then 1 existing + 1 queued = 2
    expect(reasons(a)).toEqual(['maxSimultaneous']);
    at(a, 'fx.LinkA', 700, 500); // limit 1, key fx.Link
    train(a, factory, 'fx.LinkB'); // a different type with the same key: the existing LinkA fills the shared limit
    train(a, factory, 'fx.LinkA');
    a.step(1);
    expect(reasons(a)).toEqual(['maxSimultaneous', 'maxSimultaneous', 'maxSimultaneous']);
  });

  it('rejects busy for a producer that is disabled, underpowered for one disabled only by a brown-out', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    a.world.setDisabled(factory, 'emp', true);
    train(a, factory, 'fx.Plain');
    a.step(1);
    a.world.setDisabled(factory, 'emp', false);
    a.world.setDisabled(factory, 'underpowered', true);
    train(a, factory, 'fx.Plain');
    a.step(1);
    expect(reasons(a)).toEqual(['busy', 'underpowered']);
  });

  it('a producer of another player is the kernel\'s notOwner rejection, not ours', () => {
    const a = aWorld();
    const theirs = at(a, 'fx.TestFactory', 300, 300, 2);
    a.world.enqueue({ type: 'train', player: 1, objects: [theirs.id], template: 'fx.Plain' });
    a.step(1);
    expect(reasons(a)).toEqual(['notOwner']);
    expect(theirs.slots.production?.entries()).toEqual([]);
  });
});

describe('upgrade', () => {
  it('rejects alreadyOwned for an object upgrade the building has and alreadyQueued for one in its queue', () => {
    const a = aWorld();
    const cc = at(a, 'fx.ChinaCommandCenter');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgradeRadar' });
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgradeRadar' });
    a.step(1);
    expect(reasons(a)).toEqual(['alreadyQueued']);
    a.world.giveObjectUpgrade(cc, 'fx.UpgradeRadar');
    a.world.enqueue({ type: 'cancel', player: 1, objects: [cc.id], entry: 1 });
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgradeRadar' });
    a.step(1);
    expect(reasons(a)).toEqual(['alreadyQueued', 'alreadyOwned']);
  });

  it('rejects alreadyOwned for a player upgrade the player has, alreadyQueued while any producer researches it', () => {
    const a = aWorld();
    const one = at(a, 'fx.CommandCenter');
    const two = at(a, 'fx.CommandCenter', 600, 300);
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [one.id], upgrade: 'fx.UpgradeSupplyLines' });
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [two.id], upgrade: 'fx.UpgradeSupplyLines' });
    a.step(1);
    expect(reasons(a)).toEqual(['alreadyQueued']);
    a.world.services.economy.addPlayerUpgrade(1, 'fx.UpgradeSupplyLines');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [two.id], upgrade: 'fx.UpgradeSupplyLines' });
    a.step(1);
    expect(reasons(a)).toEqual(['alreadyQueued', 'alreadyOwned']);
  });

  it('rejects cannotAfford, prerequisites (a science the button names) and notInCommandSet', () => {
    const a = aWorld({ money: 100 });
    const cc = at(a, 'fx.ChinaCommandCenter');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgradeRadar' }); // 500 > 100
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgArmor' }); // no button
    a.step(1);
    a.world.services.economy.deposit(1, 10000, 'debug');
    const factory = at(a, 'fx.TestFactory');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [factory.id], upgrade: 'fx.UpgSci' });
    a.step(1);
    expect(reasons(a)).toEqual(['cannotAfford', 'notInCommandSet', 'prerequisites']);
    a.world.services.economy.addScience(1, 'fx.SCIENCE_Rank2');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [factory.id], upgrade: 'fx.UpgSci' });
    a.step(1);
    expect(reasons(a)).toHaveLength(3);
    expect(factory.slots.production?.entries()).toHaveLength(1);
  });

  it('a conflicting upgrade is refused alreadyOwned once the other is owned (mutation 10)', () => {
    const a = aWorld();
    const host = at(a, 'fx.Host');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [host.id], upgrade: 'fx.UpgRiderGatling' });
    a.step(1 + 300);
    expect(host.upgrades.has('fx.UpgRiderGatling')).toBe(true);
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [host.id], upgrade: 'fx.UpgRiderBunker' });
    a.step(1);
    expect(reasons(a)).toEqual(['alreadyOwned']);
  });

  it('rejects queueFull when the building\'s queue is full', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    train(a, factory, 'fx.Plain', 3);
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [factory.id], upgrade: 'fx.UpgSci' });
    a.step(1);
    expect(reasons(a)).toEqual(['queueFull']);
  });
});

describe('build', () => {
  it('hands the dozer slot the template, position and yaw once the button, prerequisites, money and a free dozer agree', () => {
    const a = aWorld();
    const dozer = at(a, 'fx.Dozer');
    const slot = fakeDozer();
    dozer.slots.dozer = slot;
    a.world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: 'fx.PowerPlant', pos: { x: 500, y: 400 }, yaw: 0 });
    a.step(1);
    expect(slot.calls).toEqual(['construct fx.PowerPlant 500,400']);
    expect(reasons(a)).toEqual([]);
  });

  it('rejects busy while the dozer builds, cannotAfford, prerequisites and notInCommandSet', () => {
    const a = aWorld({ money: 700 });
    const dozer = at(a, 'fx.Dozer');
    dozer.slots.dozer = fakeDozer({ task: () => 'build' });
    const cmd = (template: string) => a.world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template, pos: { x: 500, y: 400 }, yaw: 0 });
    cmd('fx.PowerPlant');
    a.step(1);
    dozer.slots.dozer = fakeDozer();
    cmd('fx.PowerPlant'); // 800 > 700
    cmd('fx.WarFactory'); // needs a completed supply center, and 2000 money
    cmd('fx.Tank'); // no button
    a.step(1);
    expect(reasons(a)).toEqual(['busy', 'cannotAfford', 'prerequisites', 'notInCommandSet']);
  });

  it('a structure under construction does not satisfy a prerequisite: the war factory waits for a finished supply center (mutation 7)', () => {
    const a = aWorld({ money: 5000 });
    const dozer = at(a, 'fx.Dozer');
    dozer.slots.dozer = fakeDozer();
    const center = a.world.create('fx.SupplyCenter', 1, { x: 700, y: 300, z: 0 }, 0, { underConstruction: true });
    center.constructionPercent = 50;
    const place = () => a.world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: 'fx.WarFactory', pos: { x: 500, y: 400 }, yaw: 0 });
    place();
    a.step(1);
    expect(reasons(a)).toEqual(['prerequisites']);
    a.world.completeConstruction(center, null);
    place();
    a.step(1);
    expect(reasons(a)).toEqual(['prerequisites']);
    expect((dozer.slots.dozer as ReturnType<typeof fakeDozer>).calls).toEqual(['construct fx.WarFactory 500,400']);
  });

  it('passes the dozer slot\'s own refusal through (illegalLocation, full)', () => {
    const a = aWorld();
    const dozer = at(a, 'fx.Dozer');
    for (const reason of ['illegalLocation', 'full'] as const) {
      dozer.slots.dozer = fakeDozer({ construct: () => ({ ok: false, reason }) });
      a.world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: 'fx.PowerPlant', pos: { x: 500, y: 400 }, yaw: 0 });
      a.step(1);
    }
    expect(reasons(a)).toEqual(['illegalLocation', 'full']);
  });

  it('rejects notInCommandSet for an object whose set has no construct button and invalidTarget for a unit with the button but no dozer controller', () => {
    const a = aWorld();
    const factory = at(a, 'fx.TestFactory');
    const dozer = at(a, 'fx.Dozer', 600, 300);
    delete dozer.slots.dozer; // the button is there but the unit has no dozer controller
    a.world.enqueue({ type: 'build', player: 1, objects: [factory.id], template: 'fx.PowerPlant', pos: { x: 500, y: 400 }, yaw: 0 });
    a.world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: 'fx.PowerPlant', pos: { x: 500, y: 400 }, yaw: 0 });
    a.step(1);
    expect(reasons(a)).toEqual(['notInCommandSet', 'invalidTarget']);
  });
});

describe('sell, cancel, rally and the slot-owned commands', () => {
  const assistant = (calls: string[], result = true): BuildAssistant => ({
    isLegalToBuild: () => 'ok', sell: (o) => (calls.push(`sell ${o.id}`), result), cancelConstruction: (o) => (calls.push(`cancelConstruction ${o.id}`), result),
    footprint: () => [], step: () => {}, writeHash: () => {},
  });

  it('sell asks the build assistant for a finished building whose set has a sell button', () => {
    const calls: string[] = [];
    const a = aWorld({ services: { buildAssistant: assistant(calls) } });
    const barracks = at(a, 'fx.Barracks');
    a.world.enqueue({ type: 'sell', player: 1, objects: [barracks.id] });
    a.step(1);
    expect(calls).toEqual([`sell ${barracks.id}`]);
  });

  it('sell is refused for a building under construction (busy), without a sell button (notInCommandSet) or when the assistant refuses (busy)', () => {
    const calls: string[] = [];
    const a = aWorld({ services: { buildAssistant: assistant(calls, false) } });
    const site = a.world.create('fx.Barracks', 1, { x: 300, y: 300, z: 0 }, 0, { underConstruction: true });
    const dozer = at(a, 'fx.Dozer', 500, 300);
    const barracks = at(a, 'fx.Barracks', 700, 300);
    a.world.enqueue({ type: 'sell', player: 1, objects: [site.id] });
    a.world.enqueue({ type: 'sell', player: 1, objects: [dozer.id] });
    a.world.enqueue({ type: 'sell', player: 1, objects: [barracks.id] });
    a.step(1);
    expect(reasons(a)).toEqual(['busy', 'notInCommandSet', 'busy']);
    expect(calls).toEqual([`sell ${barracks.id}`]);
  });

  it('cancelBuild asks the assistant for a structure under construction and rejects a finished one', () => {
    const calls: string[] = [];
    const a = aWorld({ services: { buildAssistant: assistant(calls) } });
    const site = a.world.create('fx.Barracks', 1, { x: 300, y: 300, z: 0 }, 0, { underConstruction: true });
    const done = at(a, 'fx.Barracks', 700, 300);
    a.world.enqueue({ type: 'cancelBuild', player: 1, objects: [site.id, done.id] });
    a.step(1);
    expect(calls).toEqual([`cancelConstruction ${site.id}`]);
    expect(reasons(a)).toEqual(['invalidTarget']);
  });

  it('resumeBuild goes to a dozer for an unfinished structure nobody builds, else busy or invalidTarget', () => {
    const a = aWorld();
    const dozer = at(a, 'fx.Dozer');
    const slot = fakeDozer();
    dozer.slots.dozer = slot;
    const site = a.world.create('fx.Barracks', 1, { x: 300, y: 300, z: 0 }, 0, { underConstruction: true });
    const done = at(a, 'fx.Barracks', 700, 300);
    a.world.enqueue({ type: 'resumeBuild', player: 1, objects: [dozer.id], target: site.id });
    a.world.enqueue({ type: 'resumeBuild', player: 1, objects: [dozer.id], target: done.id });
    a.step(1);
    slot.resume = (s) => (slot.calls.push(`refused ${s}`), false); // another dozer is on it: the controller (WP-B) says no, the handler reports busy
    a.world.enqueue({ type: 'resumeBuild', player: 1, objects: [dozer.id], target: site.id });
    a.step(1);
    expect(slot.calls).toEqual([`resume ${site.id}`, `refused ${site.id}`]);
    expect(reasons(a)).toEqual(['invalidTarget', 'busy']);
  });

  it('repair goes to a dozer for a damaged finished structure of the player; a healthy or foreign one is invalidTarget', () => {
    const a = aWorld();
    const dozer = at(a, 'fx.Dozer');
    const slot = fakeDozer();
    dozer.slots.dozer = slot;
    const damaged = at(a, 'fx.Barracks', 500, 300);
    damaged.slots.body!.changeHealth(-100);
    const healthy = at(a, 'fx.Barracks', 700, 300);
    const foreign = at(a, 'fx.Barracks', 900, 300, 2);
    foreign.slots.body!.changeHealth(-100);
    for (const t of [damaged, healthy, foreign]) a.world.enqueue({ type: 'repair', player: 1, objects: [dozer.id], target: t.id });
    a.step(1);
    expect(slot.calls).toEqual([`repair ${damaged.id}`]);
    expect(reasons(a)).toEqual(['invalidTarget', 'invalidTarget']);
  });

  it('dock (WP-B\'s handler, bound after this module) and enter hand the target to the unit\'s AI when the target has a dock or a container, else invalidTarget', () => {
    const a = aWorld();
    const unit = at(a, 'fx.Tank');
    unit.slots.body!.changeHealth(-10); // a damaged ally may dock at a repair dock
    const calls: string[] = [];
    Object.assign(unit.slots.ai!, { dock: (t: number, src: string) => calls.push(`dock ${t} ${src}`), enter: (t: number, src: string) => calls.push(`enter ${t} ${src}`) });
    const docker = at(a, 'fx.SupplyCenter', 500, 300);
    docker.slots.dock = { kind: 'repair' } as unknown as DockSlot;
    const box = at(a, 'fx.Chinook', 700, 300);
    box.slots.contain = { used: () => 0, hasObjectsWaiting: () => false } as unknown as ContainSlot;
    const plain = at(a, 'fx.Barracks', 900, 300);
    a.world.enqueue({ type: 'dock', player: 1, objects: [unit.id], target: docker.id });
    a.world.enqueue({ type: 'dock', player: 1, objects: [unit.id], target: plain.id });
    a.world.enqueue({ type: 'enter', player: 1, objects: [unit.id], target: box.id });
    a.world.enqueue({ type: 'enter', player: 1, objects: [unit.id], target: plain.id });
    a.step(1);
    expect(calls).toEqual([`dock ${docker.id} player`, `enter ${box.id} player`]);
    expect(reasons(a)).toEqual(['invalidTarget', 'invalidTarget']);
  });

  it('evacuate empties a container with passengers and rejects an empty one; exit removes one named passenger', () => {
    const a = aWorld();
    const carrier = at(a, 'fx.Chinook');
    const rider = at(a, 'fx.Tank', 500, 300);
    const log: string[] = [];
    let used = 0;
    carrier.slots.contain = {
      used: () => used, hasObjectsWaiting: () => false, evacuate: () => void log.push('evacuate'), remove: (o: SimObject) => void log.push(`remove ${o.id}`),
    } as unknown as ContainSlot;
    a.world.enqueue({ type: 'evacuate', player: 1, objects: [carrier.id] });
    a.step(1);
    expect(reasons(a)).toEqual(['invalidTarget']);
    used = 2;
    rider.containedBy = carrier.id;
    a.world.enqueue({ type: 'evacuate', player: 1, objects: [carrier.id] });
    a.world.enqueue({ type: 'exit', player: 1, objects: [carrier.id], passenger: rider.id });
    a.step(1);
    expect(log).toEqual(['evacuate', `remove ${rider.id}`]);
    a.world.enqueue({ type: 'exit', player: 1, objects: [carrier.id], passenger: at(a, 'fx.Tank', 700, 300).id });
    a.step(1);
    expect(reasons(a)).toEqual(['invalidTarget', 'invalidTarget']);
  });

  it('toggleOvercharge toggles an object with the module and rejects invalidTarget for one without', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    const plain = at(a, 'fx.Barracks', 700, 300);
    a.world.enqueue({ type: 'toggleOvercharge', player: 1, objects: [plant.id] });
    a.world.enqueue({ type: 'toggleOvercharge', player: 1, objects: [plain.id] });
    a.step(1);
    expect(a.world.players[1]?.energyProduction).toBe(10 + 5);
    expect(reasons(a)).toEqual(['invalidTarget']);
    a.world.enqueue({ type: 'toggleOvercharge', player: 1, objects: [plant.id] });
    a.step(1);
    expect(a.world.players[1]?.energyProduction).toBe(10);
  });
});
