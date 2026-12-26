// The Ghost Army rule (aiplayer/doctrine/powers.ts `decoyPoint`, FI-7 R2, docs/components/ghost.md) and the enemy's threat picture of a ghost (doctrine/threat.ts). The AI is the real one
// (`AiPlayer` of Fray, player 3, or of Argent, player 1, for the perception test), driven one tick at a time as the controller drives it; the units and powers are the 2050 rules.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, PlayerIndex, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { DECOY_OFFSET } from '../../src/aiplayer/doctrine/powers';
import { GHOST_VALUE, takeThreatPicture } from '../../src/aiplayer/doctrine/threat';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

// The fixture's players: 1 Argent, 2 Kiln, 3 Fray. All three are enemies of one another.
const FRAY = 3;
const ARGENT = 1;
const POWER = 'u2050.Power_GhostArmy';
const HQ = { x: 1000, y: 1000 };

function game(me: PlayerIndex, faction: string, doctrine: boolean) {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(me, 'normal', withDoctrine(def({ faction }), doctrine ? ['powers'] : []));
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  const order = (c: Command): void => { w.world.enqueue(c, 'player'); };
  return { ...w, ai, issued, events, tick, order, rng };
}

type Game = ReturnType<typeof game>;
const pressed = (g: Game): Extract<Command, { type: 'specialPower' }>[] =>
  g.issued.filter((c): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER);
const rejected = (g: Game): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const powerReady = (g: Game): boolean => g.world.powers.viewOf(FRAY).some((v) => v.power === POWER && v.percent >= 1);

/**
 * Fray with its Hideout, the Ghost Army bought (level 1: the Fray science and rank 2 come from the skill points), and the power charged (3 minutes of game time). Argent's Command Hub
 * stands at HQ. Then `wave` Rattlers of the AI's own, at (400, 400), are ordered to attack-move on the Argent base: they are the wave the rule answers.
 */
function scene(wave: number) {
  const g = game(FRAY, 'u2050.FactionFray', true);
  g.make('u2050.Hideout', FRAY, 200, 200);
  g.make('u2050.CommandHub', ARGENT, HQ.x, HQ.y);
  const rattlers: ObjectId[] = [];
  for (let i = 0; i < wave; i++) rattlers.push(g.make('u2050.Rattler', FRAY, 400 + i, 400).id);
  g.order({ type: 'debug.addSkillPoints', player: FRAY, to: FRAY, amount: 4000 });
  g.tick(4);
  g.order({ type: 'purchaseScience', player: FRAY, science: 'u2050.Science_Card_Standard_R2_GhostArmy' }); // generals-fray F12: the Ghost Army is bought as Standard's rank 2 card
  g.tick(2);
  let waited = 0;
  while (!powerReady(g) && waited < 6000) { g.tick(1); waited++; }
  expect(powerReady(g), 'the Ghost Army power charges in its 3 minutes').toBe(true);
  g.order({ type: 'attackMove', player: FRAY, objects: rattlers, to: { x: HQ.x, y: HQ.y } });
  return { g, rattlers };
}

describe('the Ghost Army rule: the AI fires it when its wave is out', () => {
  it('fires at the point 600 from the enemy base on the side opposite the wave, and the sim accepts it', () => {
    const { g, rattlers } = scene(4);
    g.tick(30);
    const press = pressed(g);
    expect(press.length, 'the rule gives a press while the wave is out').toBeGreaterThanOrEqual(1);
    const c = press[0]!;
    // the wave's centre (the units are still on their way, so the direction is read from the centre at the time of the check)
    const pts = rattlers.map((id) => g.world.get(id)!.pos);
    const wave = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
    const toBase = { x: HQ.x - wave.x, y: HQ.y - wave.y };
    const len = Math.hypot(toBase.x, toBase.y);
    const pos = c.pos!;
    expect(Math.hypot(pos.x - HQ.x, pos.y - HQ.y)).toBeGreaterThan(DECOY_OFFSET - 0.01);
    expect(Math.hypot(pos.x - HQ.x, pos.y - HQ.y)).toBeLessThan(DECOY_OFFSET + 0.01);
    // on the far side: from the base, the point lies in the wave's direction of approach (from the wave towards the base)
    const cos = ((pos.x - HQ.x) * toBase.x + (pos.y - HQ.y) * toBase.y) / (DECOY_OFFSET * len);
    expect(cos).toBeGreaterThan(0.999);
    expect(rejected(g)).toEqual([]);
    g.tick(4);
    expect(g.events.some((e) => e.type === 'specialPowerFired')).toBe(true);
  });

  it('stays quiet with a wave too small to count (two units out attacking, under MIN_ENGAGED)', () => {
    const { g } = scene(2);
    g.tick(30);
    expect(pressed(g)).toEqual([]);
  });
});

describe('the enemy AI counts a ghost as a threat', () => {
  it('ten ghosts add 10 x GHOST_VALUE to the picture of the vehicles Argent fields against them, and nothing without ghosts', () => {
    const g = game(ARGENT, 'u2050.FactionArgent', false);
    g.make('u2050.CommandHub', ARGENT, HQ.x, HQ.y);
    const before = takeThreatPicture(g.ai);
    expect(before.vehicle).toBe(0);
    for (let i = 0; i < 10; i++) g.make('u2050.Ghost', FRAY, 400 + i, 400);
    g.tick(1);
    const pic = takeThreatPicture(g.ai);
    expect(pic.vehicle).toBe(10 * GHOST_VALUE);
    expect(pic.total).toBe(10 * GHOST_VALUE);
  });
});
