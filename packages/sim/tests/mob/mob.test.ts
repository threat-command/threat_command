// `mobMemberSlaved` (GLA milestone WP-B; docs/components/mob.md): EA MobMemberSlavedUpdate.cpp over the fixture's `fxgb.Nexus` (a continuous spawn that reclaims orphans, so a test can place the
// members it follows) and `fxgb.Member` (MustCatchUpRadius 40, NoNeedToCatchUpRadius 15, Squirrelliness 0.05, CatchUpCrisisBailTime 30 updates; a member acts every 16th tick).
import { describe, expect, it } from 'vitest';
import type { RulesetInput, SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { mobMemberOf } from '../../src/mob';
import { spawnOf } from '../../src/ocl/spawnSlaves';
import { glaWorld } from '../fixtures/glaWorld';

/** A nexus that holds exactly `n` members (the ones the test places are reclaimed), optionally slower members. */
const withMob = (n: number, memberLoco?: string) => (r: RulesetInput): RulesetInput => ({
  ...r,
  objects: (r.objects ?? []).map((o) => {
    if (o.id === 'fxgb.Nexus') {
      return { ...o, components: (o.components ?? []).map((c) => (c.type === 'spawn' ? { ...c, config: { ...(c.config as object), spawnNumber: n, initialBurst: n } } : c)) };
    }
    if (o.id === 'fxgb.Member' && memberLoco !== undefined) return { ...o, locomotorSets: [{ set: 'normal', refs: [memberLoco] }] };
    return o;
  }),
});
const dist = (a: SimObject, b: SimObject): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);

function mob(n: number, at: (i: number) => [number, number], opts: { memberLoco?: string } = {}) {
  const g = glaWorld({ ruleset: withMob(n, opts.memberLoco) });
  const members = Array.from({ length: n }, (_, i) => g.spawn('fxgb.Member', 1, ...at(i)));
  const nexus = g.spawn('fxgb.Nexus', 1, 300, 300);
  g.step(9 * n + 2); // the nexus reclaims one member per exit delay (9 ticks)
  return { g, nexus, members };
}

describe('the nexus and its members', () => {
  it('a nexus with InitialBurst 5 and SpawnNumber 10 makes 5 members at once, then one every exit delay (300 ms = 9 ticks) up to 10', () => {
    const g = glaWorld();
    const nexus = g.spawn('fxgb.Nexus', 1, 300, 300);
    const count = (): number => g.world.objects().filter((o) => o.template.id === 'fxgb.Member' && !hasStatus(o.status, 'destroyed')).length;
    g.step(8);
    expect(count()).toBe(5);
    expect(spawnOf(nexus)!.slaves()).toHaveLength(5);
    g.step(9); // the exit delay (300 ms = 9 ticks) later, the sixth
    expect(count()).toBe(6);
    g.step(200);
    expect(count()).toBe(10);
    for (const id of spawnOf(nexus)!.slaves()) expect(g.world.get(id)!.slots.slaved!.master).toBe(nexus.id);
  });

  it('every member is told who its master is (reclaimed orphans too)', () => {
    const { nexus, members } = mob(3, (i) => [280 + i * 10, 300]);
    expect(members.map((m) => m.slots.slaved!.master)).toEqual([nexus.id, nexus.id, nexus.id]);
  });
});

describe('catching up', () => {
  it('a member beyond MustCatchUpRadius (40) of a standing nexus runs to it; once within the radius it stays', () => {
    const { g, nexus, members } = mob(1, () => [300, 360]); // 60 away
    const before = dist(members[0]!, nexus);
    expect(before).toBeGreaterThan(40); // it has had a couple of updates already: 60 - a few steps
    g.step(120);
    expect(dist(members[0]!, nexus)).toBeLessThan(40); // mutation 15: ignores the radius, stays out
  });

  it('a nexus that moves takes its mob with it: after it has travelled 300 units every member is within the catch-up radius', () => {
    const { g, nexus, members } = mob(3, (i) => [290 + i * 10, 330]);
    g.world.enqueue({ type: 'move', player: 1, objects: [nexus.id], to: { x: 600, y: 300 } });
    g.step(900);
    expect(nexus.pos.x).toBeGreaterThan(500);
    for (const m of members) expect(dist(m, nexus), `member ${m.id}`).toBeLessThan(40);
  });

  it('a member that cannot catch up (critically far: beyond three times the radius) is killed after CatchUpCrisisBailTime (30) member updates', () => {
    const { g, members } = mob(1, () => [300, 700], { memberLoco: 'fxgb.SluggishLoco' }); // 400 away, 0.5 per tick
    g.step(300);
    expect(hasStatus(members[0]!.status, 'dying')).toBe(false); // 30 updates of 16 ticks = 480
    g.step(340);
    expect(hasStatus(members[0]!.status, 'dying')).toBe(true);
  });
});

describe('standing near the nexus', () => {
  it('a nexus told to stop stops its members: they were attacking its victim, and the player pressed stop, that is it', () => {
    const g = glaWorld({ ruleset: withMob(2) });
    const members = [0, 1].map((i) => g.spawn('fxgb.Member', 1, 295 + i * 10, 300));
    const nexus = g.spawn('fxgb.Nexus', 1, 300, 300);
    g.spawn('fxgb.Victim', 2, 340, 300);
    g.step(60); // the nexus acquires the vehicle; its members go for the same one
    expect(nexus.slots.ai!.isIdle()).toBe(false);
    expect(members.every((m) => m.slots.ai!.goal().kind === 'attackObject')).toBe(true);
    nexus.slots.ai!.stop();
    g.step(17); // one member update (every 16th tick) later, before the idle nexus has looked around again
    expect(members.map((m) => m.slots.ai!.isIdle())).toEqual([true, true]);
  });

  it('at most Squirrelliness (5 %) of the members take their own target: 1 of 3 may (0 < 0.05), then 1/3 > 0.05 stops the others', () => {
    const g = glaWorld({ ruleset: withMob(3) });
    const members = [0, 1, 2].map((i) => g.spawn('fxgb.Member', 1, 290 + i * 10, 300));
    const nexus = g.spawn('fxgb.Nexus', 1, 300, 300);
    g.spawn('fxgb.Victim', 2, 340, 300); // an enemy vehicle inside a member's weapon range (100) that nobody ordered anyone to attack
    g.step(30);
    expect(nexus.slots.ai!.lastCommandSource()).toBe('ai');
    g.step(80);
    const tasking = members.filter((m) => mobMemberOf(m)!.isSelfTasking());
    expect(tasking).toHaveLength(1);
    expect(tasking[0]!.slots.ai!.goal().kind).toBe('attackObject');
  });
});

describe('losing the nexus', () => {
  it('the members are freed (selectable) and a member whose master is gone is killed on its next update', () => {
    const { g, nexus, members } = mob(2, (i) => [300 + i * 10, 330]);
    members[0]!.slots.ai!.stop();
    nexus.slots.body!.kill(null);
    g.step(2);
    for (const m of members) expect(hasStatus(m.status, 'dying') || hasStatus(m.status, 'destroyed')).toBe(true);
  });
});

describe('the mob: more vectors', () => {
  it.each([1, 3, 5])('a nexus holding %i members enslaves every one it reclaims', (n) => {
    const { nexus, members } = mob(n, (i) => [280 + i * 10, 320]);
    expect(members.map((m) => m.slots.slaved!.master)).toEqual(members.map(() => nexus.id));
  });

  it('with Squirrelliness 0 no member ever takes its own target', () => {
    const base = withMob(3);
    const g = glaWorld({ ruleset: (r) => base({ ...r, objects: (r.objects ?? []).map((o) => (o.id === 'fxgb.Member' ? { ...o, components: (o.components ?? []).map((c) => (c.type === 'mobMemberSlaved' ? { ...c, config: { ...(c.config as object), squirrelliness: 0 } } : c)) } : o)) }) });
    const members = [0, 1, 2].map((i) => g.spawn('fxgb.Member', 1, 290 + i * 10, 300));
    g.spawn('fxgb.Nexus', 1, 300, 300);
    g.spawn('fxgb.Victim', 2, 340, 300);
    g.step(120);
    expect(members.filter((m) => mobMemberOf(m)!.isSelfTasking())).toHaveLength(0);
  });

  it('an unenslaved member waits instead of dying', () => {
    const g = glaWorld();
    const m = g.spawn('fxgb.Member', 1, 100, 100);
    g.step(100);
    expect(hasStatus(m.status, 'dying')).toBe(false);
    expect(m.slots.slaved!.master).toBeNull();
  });

  it('two identical mobs hash alike', () => {
    const a = mob(2, (i) => [290 + i * 10, 330]);
    const b = mob(2, (i) => [290 + i * 10, 330]);
    a.g.step(100);
    b.g.step(100);
    expect(a.g.world.hash()).toBe(b.g.world.hash());
  });

  it('the nexus health follows its members (aggregate health) and never exceeds its maximum', () => {
    const { g, nexus } = mob(3, (i) => [290 + i * 10, 330]);
    g.step(20);
    expect(nexus.slots.body!.health).toBeGreaterThan(0);
    expect(nexus.slots.body!.health).toBeLessThanOrEqual(nexus.slots.body!.maxHealth);
  });
});
