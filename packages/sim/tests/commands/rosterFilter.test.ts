// The roster filter (Milestone 6 decision M6-D4, docs/components/roster-filter.md): one verdict for the control bar, the command handlers and the
// computer player. A unit, structure or upgrade outside the roster is `notInRoster` (its button `hidden`); with no roster nothing changes.
import { describe, expect, it } from 'vitest';
import type { Controller, SimEvent } from '../../src';
import { commandButtons, inRoster } from '../../src';
import { skirmishRoster, skirmishWorld } from '../fixtures/skirmishWorld';

const rejections = (events: readonly SimEvent[]) => events.filter((e): e is Extract<SimEvent, { type: 'commandRejected' }> => e.type === 'commandRejected').map((e) => [e.player, e.commandType, e.reason]);
const queued = (events: readonly SimEvent[]) => events.filter((e) => e.type === 'productionQueued').map((e) => (e as unknown as { ref: string }).ref);

/** A base for each player: command centre, war factory, barracks. `fx.Tank` is outside the fixture roster; `fx.HeavyTank` and `fx.Ranger` are inside. */
function bases(opts: Parameters<typeof skirmishWorld>[0] = {}) {
  const s = skirmishWorld(opts);
  const mine = { cc: s.create('fx.CommandCenter', 1, 150, 150), wf: s.create('fx.WarFactory', 1, 250, 150), barracks: s.create('fx.Barracks', 1, 150, 250), dozer: s.create('fx.Dozer', 1, 200, 200) };
  const theirs = { cc: s.create('fx.ChinaCommandCenter', 2, 1050, 1050), wf: s.create('fx.WarFactory', 2, 950, 1050), barracks: s.create('fx.ChinaBarracks', 2, 1050, 950) };
  s.step(); // flush creation events
  return { s, mine, theirs };
}

describe('inRoster', () => {
  it('is true for everything without a roster, and for exactly the listed ids with one', () => {
    const none = bases().s.world;
    expect(inRoster(none.content, 'object', 'fx.Tank')).toBe(true);
    const some = bases({ roster: skirmishRoster }).s.world;
    expect(inRoster(some.content, 'object', 'fx.Tank')).toBe(false);
    expect(inRoster(some.content, 'object', 'fx.HeavyTank')).toBe(true);
    expect(inRoster(some.content, 'upgrade', 'fx.UpgradeRadar')).toBe(false);
    expect(inRoster(some.content, 'upgrade', 'fx.UpgradeSupplyLines')).toBe(true);
    expect(inRoster(some.content, 'upgrade', 'fx.HeavyTank')).toBe(false); // objects and upgrades are separate lists
  });
});

describe('a human player', () => {
  it('cannot train a unit outside the roster (notInRoster), can train one inside it, and the filter changes nothing without a roster', () => {
    const { s, mine } = bases({ roster: skirmishRoster });
    s.world.enqueue({ type: 'train', player: 1, objects: [mine.wf.id], template: 'fx.Tank' });
    s.world.enqueue({ type: 'train', player: 1, objects: [mine.wf.id], template: 'fx.HeavyTank' });
    const r = s.world.step();
    expect(rejections(r.events)).toEqual([[1, 'train', 'notInRoster']]);
    expect(queued(r.events)).toEqual(['fx.HeavyTank']);

    const open = bases();
    open.s.world.enqueue({ type: 'train', player: 1, objects: [open.mine.wf.id], template: 'fx.Tank' });
    const free = open.s.world.step();
    expect(rejections(free.events)).toEqual([]);
    expect(queued(free.events)).toEqual(['fx.Tank']);
  });

  it('cannot research an upgrade outside the roster', () => {
    const { s, mine } = bases({ roster: skirmishRoster });
    s.world.enqueue({ type: 'upgrade', player: 1, objects: [mine.cc.id], upgrade: 'fx.UpgradeSupplyLines' });
    s.world.enqueue({ type: 'upgrade', player: 1, objects: [mine.cc.id], upgrade: 'fx.UpgradeRadar' });
    const r = s.world.step();
    expect(rejections(r.events)).toEqual([[1, 'upgrade', 'notInRoster']]);
  });

  it('cannot place a structure outside the roster', () => {
    const roster = { objects: skirmishRoster.objects.filter((id) => id !== 'fx.Barracks'), upgrades: skirmishRoster.upgrades };
    const { s, mine } = bases({ roster });
    s.world.enqueue({ type: 'build', player: 1, objects: [mine.dozer.id], template: 'fx.Barracks', pos: { x: 400, y: 200 }, yaw: 0 });
    expect(rejections(s.world.step().events)).toEqual([[1, 'build', 'notInRoster']]);
  });

  it('sees the button of an outside unit hidden with the reason, and the buttons inside the roster as before', () => {
    const { s, mine } = bases({ roster: skirmishRoster });
    const buttons = commandButtons(s.world, 1, [mine.wf.id]);
    const tank = buttons.find((b) => b.command === 'fx.CmdTrainTank');
    const heavy = buttons.find((b) => b.command === 'fx.CmdTrainHeavyTank');
    expect(tank).toMatchObject({ state: 'hidden', reason: 'notInRoster' });
    expect(heavy).toMatchObject({ state: 'active' });
    const radar = commandButtons(s.world, 1, [mine.cc.id]).find((b) => b.command === 'fx.CmdUpgradeRadar');
    expect(radar).toMatchObject({ state: 'hidden', reason: 'notInRoster' });
  });
});

describe('a computer player goes through the same filter (mutation 3: skipped for the AI)', () => {
  /** A controller that tries to build what the roster forbids and what it allows, once. */
  const greedy = (player: number): Controller => ({
    player,
    update(ctx) {
      if (ctx.tick !== 3) return;
      const wf = ctx.world.objects().find((o) => o.owner === player && o.template.id === 'fx.WarFactory');
      if (wf === undefined) return;
      const verdicts = ['fx.Tank', 'fx.HeavyTank'].map((id) => ctx.world.queries.canMakeUnit(wf, ctx.world.content.template(id)!));
      // the AI asks the shared verdict first, and issues the command either way, as a script would
      ctx.emit({ type: 'aiCounter', player, name: `_VERDICT_${verdicts.map((v) => v ?? 'ok').join('_')}`, value: 1 });
      ctx.issue({ type: 'train', player, objects: [wf.id], template: 'fx.Tank' });
      ctx.issue({ type: 'train', player, objects: [wf.id], template: 'fx.HeavyTank' });
    },
    writeHash: () => undefined,
  });

  it('is refused an outside unit with notInRoster, its queries say so, and its inside unit is queued', () => {
    const { s } = bases({ roster: skirmishRoster, controller: greedy });
    const events: SimEvent[] = [];
    for (let i = 0; i < 2; i++) events.push(...s.world.step().events);
    expect(rejections(events)).toEqual([[2, 'train', 'notInRoster']]);
    expect(queued(events)).toEqual(['fx.HeavyTank']);
    expect(events.filter((e) => e.type === 'aiCounter').map((e) => (e as { name: string }).name)).toEqual(['_VERDICT_notInRoster_ok']);
  });

  it('the fixture roster leaves out fx.Tank and keeps fx.HeavyTank', () => {
    expect(skirmishRoster.objects).not.toContain('fx.Tank');
    expect(skirmishRoster.objects).toContain('fx.HeavyTank');
  });
});
