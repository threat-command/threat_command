// The forward retreat (aiplayer/doctrine/caravan.ts, ai-roster D2; the Hideout escape's rule for a structure that packs only while it came from an unpack). The real Kiln AI (player 2) is
// driven one tick at a time. A Hive unpacks into a Drill Yard at the front; when the Yard is hurt below 35% with 2000 of enemy value within 600 it packs back into the Hive, drives 800 to the
// own structure with the least enemy value near it, and unpacks there. A Yard that is not hurt, or one that never was a Hive, stays.
import { describe, expect, it } from 'vitest';
import type { AiEventInput, Command, ControllerCtx, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { CARAVAN_TICKS } from '../../src/aiplayer/doctrine/caravan';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRONT = { x: 1000, y: 1200 };
const UNPACK = 'u2050.Ability_HiveUnpack';
const PACK = 'u2050.Ability_DrillYardPack';
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

function game(player = KILN, faction = 'u2050.FactionKiln') {
  const w = u2050World(1, undefined, 2400);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(player, 'normal', withDoctrine(def({ faction }), ['abilities']));
  const issued: Command[] = [];
  const emitted: AiEventInput[] = [];
  let events: SimEvent[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: (e) => { emitted.push(e); }, events });
  ai.ctx = ctx();
  ai.w = view;
  const me = w.world.players[player];
  if (me === undefined) throw new Error('no AI player');
  me.type = 'computer';
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events = w.run(1);
      ai.update(ctx());
    }
  };
  const mine = (template: string): SimObject[] => w.world.objects().filter((o) => o.owner === player && o.template.id === template);
  return { ...w, ai, issued, emitted, tick, mine, rule: (name: string) => emitted.filter((e) => e.type === 'aiRule' && e.rule === name) };
}

/** A Hive at the front, unpacked into a Drill Yard (hurt to `share`), an own Command Bunker 850 west, and three enemy Rams 350 east of the Yard. */
function front(share: number) {
  const g = game();
  const hive = g.make('u2050.Hive', KILN, FRONT.x, FRONT.y);
  g.make('u2050.CommandBunker', KILN, 150, 1200);
  g.make('u2050.CommandHub', ARGENT, 2200, 300);
  g.world.enqueue({ type: 'specialPower', player: KILN, objects: [hive.id], power: UNPACK } as never);
  g.run(185);
  const yard = g.mine('u2050.DrillYard')[0]!;
  yard.slots.body!.health = yard.slots.body!.maxHealth * share;
  for (const y of [1150, 1200, 1250]) g.make('u2050.Ram', ARGENT, FRONT.x + 350, y);
  g.make('u2050.Levy', ARGENT, FRONT.x + 350 + 30, 1200); // 3 Rams are 1,890 since Kiln costs 10% less: 2,070 with the Levy
  return { g, yard };
}

describe('forward retreat: a hurt Drill Yard that came from a Hive packs and goes home with it', () => {
  it('at 30% under siege it packs, drives 800 to the own Command Bunker, and unpacks there as a Drill Yard', () => {
    const { g, yard } = front(0.3);
    const hold = (): void => { for (const y of g.mine('u2050.DrillYard')) y.slots.body!.health = Math.min(y.slots.body!.health, y.slots.body!.maxHealth * 0.3); };
    let pressed = false;
    for (let i = 0; i < 200 && !pressed; i++) {
      hold();
      g.tick(1);
      pressed = g.issued.some((c) => c.type === 'specialPower' && c.power === PACK);
    }
    expect(pressed, 'the rule presses the Drill Yard pack').toBe(true);
    expect(g.issued.find((c) => c.type === 'specialPower' && c.power === PACK)).toMatchObject({ objects: [yard.id], player: KILN });
    for (let i = 0; i < CARAVAN_TICKS + 700 && g.rule('forwardRetreat').length === 0; i++) g.tick(1);
    expect(g.rule('forwardRetreat'), 'the unpack ends the mission and emits forwardRetreat').toHaveLength(1);
    const yards = g.mine('u2050.DrillYard');
    expect(yards, 'one Drill Yard stands: the Hive unpacked back into it').toHaveLength(1);
    expect(dist(yards[0]!.pos, { x: 150, y: 1200 }), 'it stands beside the own Command Bunker').toBeLessThan(250);
    expect(dist(yards[0]!.pos, FRONT), 'it moved about 800').toBeGreaterThan(650);
    expect(g.mine('u2050.Hive'), 'no Hive is left packed on the field').toEqual([]);
    expect(g.events.filter((e) => e.type === 'commandRejected')).toEqual([]);
  });

  it('at 60% health it stays: no pack is pressed', () => {
    const { g } = front(0.6);
    g.tick(300);
    expect(g.issued.some((c) => c.type === 'specialPower' && c.power === PACK)).toBe(false);
    expect(g.mine('u2050.DrillYard')).toHaveLength(1);
  });

  it('a Drill Yard that never was a Hive has no pack to press and stays, hurt as it is', () => {
    const g = game();
    const yard = g.make('u2050.DrillYard', KILN, FRONT.x, FRONT.y);
    g.make('u2050.CommandBunker', KILN, 150, 1200);
    g.make('u2050.CommandHub', ARGENT, 2200, 300);
    yard.slots.body!.health = yard.slots.body!.maxHealth * 0.3;
    for (const y of [1150, 1200, 1250]) g.make('u2050.Ram', ARGENT, FRONT.x + 350, y);
    g.make('u2050.Levy', ARGENT, FRONT.x + 350 + 30, 1200); // 3 Rams are 1,890 since Kiln costs 10% less: 2,070 with the Levy
    g.tick(300);
    expect(g.issued.some((c) => c.type === 'specialPower' && c.power === PACK)).toBe(false);
  });
});

describe('forward retreat has its own lock: it does not hold back the headquarters escape', () => {
  it('a Fray Camp that retreated does not stop a hurt Hideout packing inside the 180 s that follow', () => {
    const FRAY = 3;
    const g = game(FRAY, 'u2050.FactionFray');
    const HIDEOUT_PACK = 'u2050.Ability_HideoutPack';
    const CAMP_PACK = 'u2050.Ability_CampPack';
    const pressed = (power: string): boolean => g.issued.some((c) => c.type === 'specialPower' && c.power === power);
    const ark = g.make('u2050.Ark', FRAY, FRONT.x, FRONT.y);
    const hideout = g.make('u2050.Hideout', FRAY, 300, 300);
    g.make('u2050.CommandBunker', KILN, 2200, 300);
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [ark.id], power: 'u2050.Ability_ArkUnpack' } as never);
    g.run(185);
    const camp = g.mine('u2050.Camp')[0]!;
    camp.slots.body!.health = camp.slots.body!.maxHealth * 0.3;
    for (const y of [1150, 1200, 1250]) g.make('u2050.Ram', KILN, FRONT.x + 350, y);
    g.make('u2050.Levy', KILN, FRONT.x + 350 + 30, 1200); // 3 Rams are 1,890 since Kiln costs 10% less: 2,070 with the Levy
    for (let i = 0; i < 200 && !pressed(CAMP_PACK); i++) g.tick(1);
    expect(pressed(CAMP_PACK), 'the Camp retreats first').toBe(true);
    expect(pressed(HIDEOUT_PACK), 'the Hideout is not hurt yet').toBe(false);
    // now the Hideout is under siege, well inside the 180 s of the Camp's lock
    hideout.slots.body!.maxHealth = 10000;
    hideout.slots.body!.health = 3000;
    for (const y of [250, 300, 350]) g.make('u2050.Ram', KILN, 650, y);
    g.make('u2050.Levy', KILN, 680, 300); // 2,070 with the Levy, over the 2,000
    const start = g.world.tick;
    for (let i = 0; i < 300 && !pressed(HIDEOUT_PACK); i++) g.tick(1);
    expect(pressed(HIDEOUT_PACK), 'the Hideout escapes at once').toBe(true);
    expect(g.world.tick - start, 'inside the Camp\'s 180 s').toBeLessThan(180 * 30);
  });
});
