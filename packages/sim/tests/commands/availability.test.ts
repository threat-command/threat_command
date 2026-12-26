// Command availability (WP-A; plan 6.2, decision M5-D1; docs/components/command-availability.md): the verdict of every M5 button
// type, and the property that the control bar and the sim never disagree: over 240 random states of `fixture:base`, a button is
// `active` exactly when the matching command is accepted.
import { describe, expect, it } from 'vitest';
import type { BuildAssistant, CommandDef, DozerSlot, SimObject } from '../../src';
import { buttonStatus } from '../../src/commands';
import { aWorld } from '../fixtures/baseA';
import type { AWorld } from '../fixtures/baseA';

const at = (a: AWorld, template: string, x = 300, y = 300, owner = 1): SimObject => a.world.create(template, owner, { x, y, z: 0 }, 0);
const button = (a: AWorld, id: string): CommandDef => a.world.content.commands.get(id)!;
const status = (a: AWorld, obj: SimObject, id: string) => buttonStatus(a.world, obj, button(a, id));

describe('button states', () => {
  it('unitBuild: active, then cantAfford without the money, restricted for a missing prerequisite, a full queue and a limit, hidden when not buildable', () => {
    const a = aWorld({ money: 150 });
    const f = at(a, 'fx.TestFactory');
    expect(status(a, f, 'fx.CmdPlain')).toEqual({ state: 'active' });
    expect(status(a, f, 'fx.CmdPair')).toEqual({ state: 'active' });
    expect(status(a, f, 'fx.CmdHidden')).toEqual({ state: 'hidden', reason: 'notBuildable' });
    expect(status(a, f, 'fx.CmdAiOnly')).toEqual({ state: 'hidden', reason: 'notBuildable' });
    expect(status(a, f, 'fx.CmdGated')).toEqual({ state: 'restricted', reason: 'prerequisites' });
    expect(status(a, f, 'fx.CmdFree')).toEqual({ state: 'active' });
    a.world.services.economy.withdraw(1, 100, 'debug');
    expect(status(a, f, 'fx.CmdPlain')).toEqual({ state: 'cantAfford', reason: 'cannotAfford' });
    a.world.services.economy.deposit(1, 1000, 'debug');
    for (let i = 0; i < 3; i++) f.slots.production!.queueUnit('fx.Plain');
    expect(status(a, f, 'fx.CmdPlain')).toEqual({ state: 'restricted', reason: 'queueFull' });
  });

  it('unitBuild: a unit at its simultaneous limit is restricted maxSimultaneous', () => {
    const a = aWorld();
    const f = at(a, 'fx.TestFactory');
    at(a, 'fx.Limited', 500, 500);
    expect(status(a, f, 'fx.CmdLimited')).toEqual({ state: 'active' });
    at(a, 'fx.Limited', 700, 500);
    expect(status(a, f, 'fx.CmdLimited')).toEqual({ state: 'restricted', reason: 'maxSimultaneous' });
  });

  it('a notQueueable button is restricted while the queue is not empty', () => {
    const a = aWorld();
    const f = at(a, 'fx.TestFactory');
    expect(status(a, f, 'fx.CmdOnlyEmpty')).toEqual({ state: 'active' });
    f.slots.production!.queueUnit('fx.Plain');
    expect(status(a, f, 'fx.CmdOnlyEmpty')).toEqual({ state: 'restricted', reason: 'busy' });
  });

  it('playerUpgrade: active, queued while researched anywhere, restricted once owned, restricted without the science the button names', () => {
    const a = aWorld();
    const cc = at(a, 'fx.CommandCenter');
    const f = at(a, 'fx.TestFactory', 600, 300);
    expect(status(a, cc, 'fx.CmdSupplyLines')).toEqual({ state: 'active' });
    expect(status(a, f, 'fx.CmdSciUpgrade')).toEqual({ state: 'restricted', reason: 'prerequisites' });
    expect(cc.slots.production!.queueUpgrade('fx.UpgradeSupplyLines').ok).toBe(true);
    expect(status(a, cc, 'fx.CmdSupplyLines')).toEqual({ state: 'queued', reason: 'alreadyQueued' });
    a.world.services.economy.addPlayerUpgrade(1, 'fx.UpgradeSupplyLines');
    expect(status(a, cc, 'fx.CmdSupplyLines')).toEqual({ state: 'restricted', reason: 'alreadyOwned' });
  });

  it('objectUpgrade: restricted when the building has it, queued while it is in the queue, restricted when no module would take it', () => {
    const a = aWorld();
    const cc = at(a, 'fx.ChinaCommandCenter');
    expect(status(a, cc, 'fx.CmdUpgradeRadar')).toEqual({ state: 'active' });
    cc.slots.production!.queueUpgrade('fx.UpgradeRadar');
    expect(status(a, cc, 'fx.CmdUpgradeRadar')).toEqual({ state: 'queued', reason: 'alreadyQueued' });
    const usa = at(a, 'fx.CommandCenter', 600, 300); // grants its radar on creation
    expect(status(a, usa, 'fx.CmdUpgradeRadar')).toEqual({ state: 'restricted', reason: 'alreadyOwned' });
  });

  it('sell: active for a finished building, restricted under construction, hidden/restricted rules of a disabled building do not apply to it', () => {
    const a = aWorld();
    const b = at(a, 'fx.Barracks');
    expect(status(a, b, 'fx.CmdSell')).toEqual({ state: 'active' });
    a.world.setDisabled(b, 'emp', true);
    expect(status(a, b, 'fx.CmdSell')).toEqual({ state: 'active' }); // a disabled building can still be sold
    expect(status(a, b, 'fx.CmdTrainRanger')).toEqual({ state: 'restricted', reason: 'busy' });
    const site = a.world.create('fx.Barracks', 1, { x: 500, y: 300, z: 0 }, 0, { underConstruction: true });
    expect(status(a, site, 'fx.CmdSell')).toEqual({ state: 'restricted', reason: 'busy' });
  });

  it('a brown-out restricts the commands of a powered producer except those the button marks ignoresUnderpowered', () => {
    const a = aWorld();
    const f = at(a, 'fx.TestFactory');
    a.world.setDisabled(f, 'underpowered', true);
    expect(status(a, f, 'fx.CmdPlain')).toEqual({ state: 'restricted', reason: 'underpowered' });
    expect(status(a, f, 'fx.CmdRally')).toEqual({ state: 'active' });
  });

  it('scripted disable and unmanned hide every button', () => {
    const a = aWorld();
    const f = at(a, 'fx.TestFactory');
    a.world.setDisabled(f, 'unmanned', true);
    expect(status(a, f, 'fx.CmdPlain').state).toBe('hidden');
    a.world.setDisabled(f, 'unmanned', false);
    a.world.setDisabled(f, 'scriptDisabled', true);
    expect(status(a, f, 'fx.CmdPlain').state).toBe('hidden');
  });

  it('toggleOvercharge, setRallyPoint, evacuate and the cancel buttons follow the object they belong to', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    const f = at(a, 'fx.TestFactory', 600, 300);
    const host = at(a, 'fx.Host', 900, 300);
    expect(status(a, plant, 'fx.CmdOvercharge')).toEqual({ state: 'active' });
    expect(status(a, f, 'fx.CmdRally')).toEqual({ state: 'active' });
    expect(status(a, f, 'fx.CmdCancelUnit')).toEqual({ state: 'restricted', reason: 'invalidTarget' });
    f.slots.production!.queueUnit('fx.Plain');
    expect(status(a, f, 'fx.CmdCancelUnit')).toEqual({ state: 'active' });
    expect(status(a, host, 'fx.CmdEvacuate')).toEqual({ state: 'restricted', reason: 'invalidTarget' });
    expect(status(a, host, 'fx.CmdStop')).toEqual({ state: 'active' });
    expect(status(a, host, 'fx.CmdSpecial')).toEqual({ state: 'hidden', reason: 'noHandler' }); // special powers are Milestone 6
  });
});

// ---- the property ---------------------------------------------------------------------------------------------------------

/** mulberry32: a small seeded generator, so the 240 states are the same on every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface State {
  a: AWorld;
  producers: SimObject[];
  dozer: DozerSlot & { calls: string[]; busy: boolean };
  sold: number[];
}

function makeState(seed: number): State {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const chance = (p: number): boolean => r() < p;
  const sold: number[] = [];
  const assistant: BuildAssistant = {
    isLegalToBuild: () => 'ok', sell: (o) => (sold.push(o.id), true), cancelConstruction: () => true, footprint: () => [], step: () => {}, writeHash: () => {},
  };
  const a = aWorld({ money: pick([0, 50, 100, 150, 450, 900, 2500, 10000]), services: { buildAssistant: assistant } });
  const producers: SimObject[] = [];
  const make = (template: string, i: number): SimObject => {
    const o = at(a, template, 100 + 150 * i, 300);
    producers.push(o);
    return o;
  };
  const factory = make('fx.TestFactory', 0);
  const cc = make(pick(['fx.ChinaCommandCenter', 'fx.CommandCenter']), 1);
  if (chance(0.5)) make('fx.Host', 2);
  if (chance(0.5)) make('fx.PlantOC', 3);
  if (chance(0.5)) make('fx.Barracks', 4);
  if (chance(0.4)) make('fx.WarFactory', 5);
  const dozer = make('fx.Dozer', 6);
  const stub: State['dozer'] = {
    calls: [], busy: chance(0.3),
    construct: (t) => (stub.calls.push(`construct ${t}`), { ok: true, structure: 1 }),
    resume: () => true, repair: () => true, cancelTask: () => {}, task: () => (stub.busy ? 'build' : 'none'),
  };
  dozer.slots.dozer = stub;
  if (chance(0.5)) at(a, 'fx.PowerPlant', 100, 600);
  if (chance(0.3)) a.world.create('fx.SupplyCenter', 1, { x: 300, y: 600, z: 0 }, 0, { underConstruction: true }).constructionPercent = 40;
  else if (chance(0.5)) at(a, 'fx.SupplyCenter', 300, 600);
  if (chance(0.4)) a.world.services.economy.addScience(1, 'fx.SCIENCE_Rank2');
  if (chance(0.3)) a.world.services.economy.addPlayerUpgrade(1, 'fx.UpgradeSupplyLines');
  if (chance(0.3)) a.world.giveObjectUpgrade(cc, 'fx.UpgradeRadar');
  for (let i = 0; i < 4; i++) at(a, 'fx.Limited', 100 + 40 * i, 800);
  if (chance(0.3)) at(a, 'fx.LinkA', 100, 900);
  // a random queue on the producers that have one
  for (const p of producers) {
    const production = p.slots.production;
    if (production === undefined) continue;
    const n = pick([0, 0, 1, 2, 3]);
    for (let i = 0; i < n; i++) {
      if (chance(0.7)) production.queueUnit(pick(['fx.Plain', 'fx.Pair', 'fx.Limited', 'fx.Ranger', 'fx.Dozer', 'fx.Tank', 'fx.Gated']));
      else production.queueUpgrade(pick(['fx.UpgradeSupplyLines', 'fx.UpgradeRadar', 'fx.UpgSci', 'fx.UpgRiderGatling', 'fx.UpgRiderBunker']));
    }
  }
  // a random disabled flag
  if (chance(0.3)) a.world.setDisabled(pick(producers), pick(['emp', 'held', 'underpowered', 'subdued', 'unmanned', 'scriptDisabled'] as const), true);
  return { a, producers, dozer: stub, sold };
}

const ACTIONS = new Set(['unitBuild', 'dozerConstruct', 'playerUpgrade', 'objectUpgrade', 'sell', 'setRallyPoint', 'toggleOvercharge']);

/** The command for a button, and whether the world accepted it. */
function issue(s: State, obj: SimObject, cmd: CommandDef): boolean {
  const { a } = s;
  const before = obj.slots.production?.entries().length ?? 0;
  const eventsBefore = a.events.length;
  switch (cmd.action) {
    case 'unitBuild':
      a.world.enqueue({ type: 'train', player: 1, objects: [obj.id], template: cmd.object as string });
      break;
    case 'dozerConstruct':
      a.world.enqueue({ type: 'build', player: 1, objects: [obj.id], template: cmd.object as string, pos: { x: 500, y: 500 }, yaw: 0 });
      break;
    case 'playerUpgrade':
    case 'objectUpgrade':
      a.world.enqueue({ type: 'upgrade', player: 1, objects: [obj.id], upgrade: cmd.upgrade as string });
      break;
    case 'sell':
      a.world.enqueue({ type: 'sell', player: 1, objects: [obj.id] });
      break;
    case 'setRallyPoint':
      a.world.enqueue({ type: 'setRally', player: 1, objects: [obj.id], to: { x: 5, y: 5 } });
      break;
    default:
      a.world.enqueue({ type: 'toggleOvercharge', player: 1, objects: [obj.id] });
  }
  const callsBefore = s.dozer.calls.length;
  a.step(1);
  const rejectedNow = a.events.slice(eventsBefore).some((e) => e.type === 'commandRejected');
  if (rejectedNow) return false;
  switch (cmd.action) {
    case 'unitBuild':
    case 'playerUpgrade':
    case 'objectUpgrade':
      return (obj.slots.production?.entries().length ?? 0) === before + 1;
    case 'dozerConstruct':
      return s.dozer.calls.length === callsBefore + 1;
    case 'sell':
      return s.sold.includes(obj.id);
    default:
      return true;
  }
}

describe('property: availability equals acceptance', () => {
  it('over 240 random states a button is active exactly when its command is accepted, and the states cover every verdict', () => {
    const verdicts = new Map<string, number>();
    const reasonsSeen = new Set<string>();
    let checked = 0;
    for (let seed = 1; seed <= 240; seed++) {
      const probe = makeState(seed);
      const candidates: { obj: SimObject; cmd: CommandDef }[] = [];
      for (const p of probe.producers) {
        const set = p.commandSet === null ? undefined : probe.a.world.content.commandSets.get(p.commandSet);
        for (const { command } of set?.slots ?? []) {
          const cmd = probe.a.world.content.commands.get(command);
          if (cmd === undefined) continue;
          const st = buttonStatus(probe.a.world, p, cmd);
          if (!ACTIONS.has(cmd.action)) continue;
          verdicts.set(st.state, (verdicts.get(st.state) ?? 0) + 1);
          if (st.reason !== undefined) reasonsSeen.add(st.reason);
          candidates.push({ obj: p, cmd });
        }
      }
      const r = rng(seed * 7919);
      const chosen = candidates[Math.floor(r() * candidates.length)]!;
      // issue it in a fresh identical world, so the other buttons' commands do not disturb it
      const s = makeState(seed);
      const obj = s.producers[probe.producers.indexOf(chosen.obj)]!;
      const verdict = buttonStatus(s.a.world, obj, chosen.cmd);
      const accepted = issue(s, obj, chosen.cmd);
      expect(accepted, `seed ${seed}: ${obj.template.id} / ${chosen.cmd.id} is ${verdict.state}${verdict.reason === undefined ? '' : ` (${verdict.reason})`}`).toBe(verdict.state === 'active');
      checked++;
    }
    expect(checked).toBe(240);
    for (const state of ['active', 'restricted', 'hidden', 'cantAfford', 'queued']) expect(verdicts.get(state) ?? 0, state).toBeGreaterThan(10);
    expect(reasonsSeen.size).toBeGreaterThanOrEqual(8);
  });
});
