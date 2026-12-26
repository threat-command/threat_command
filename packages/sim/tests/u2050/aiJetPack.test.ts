// The skirmish AI's jet pack action (docs/plans/NOMAD_JETPACK_2026-11-08.md piece C): `skirmishFireJetPack <power> [maxDefence]` drops the Nomad on the least defended enemy gatherer,
// supply centre or power structure (never the base core), 60 short of it. The AI is the real one (`AiPlayer`), driven by hand as in aiBlackout.test.ts; the Nomad is the real unit.
import { describe, expect, it } from 'vitest';
import type { AiScriptDef, Command, ControllerCtx } from '../../src';
import { createReadonlyView, eventsForViewer } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { jetPackOf } from '../../src/jetPack';
import { def, scriptedRng } from '../aiplayer/harness';
import { u2050World } from '../fixtures/u2050';

const ME = 3; // Fray
const ENEMY = 1; // Argent
const POWER = 'u2050.Ability_NomadJetPack';
const step = (kind: string, ...args: unknown[]) => ({ kind, args: args as never });
const fire = (maxDefence = 400) => step('skirmishFireJetPack', POWER, maxDefence);

function game() {
  const w = u2050World(1);
  const ai = new AiPlayer(ME, 'normal', def({ faction: 'u2050.FactionFray' }));
  const view = createReadonlyView(w.world);
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  return {
    ...w, ai, issued,
    act(...actions: AiScriptDef['then']): Command[] {
      ai.ctx = ctx();
      (ai as unknown as { scan(): void }).scan();
      const before = issued.length;
      ai.rules.runActions(actions);
      return issued.slice(before);
    },
  };
}

/** A Nomad that has stood 2800 ticks (the jet pack is ready 90 s, 2700 ticks, after he is trained) at (200, 200). */
function nomadGame() {
  const g = game();
  const nomad = g.make('u2050.Nomad', ME, 200, 200);
  g.run(2800);
  return { g, nomad };
}

describe('skirmishFireJetPack', () => {
  it('launches the Nomad at an undefended gatherer, 60 short of it on his side, and he lands there', () => {
    const { g, nomad } = nomadGame();
    const hauler = g.make('u2050.Hauler', ENEMY, 1400, 200);
    expect(g.act(fire())).toEqual([{ type: 'specialPower', player: ME, objects: [nomad.id], power: POWER, pos: { x: 1340, y: 200 } }]);
    const events = g.run(2);
    expect(events.filter((e) => e.type === 'specialPowerFired')).toHaveLength(1);
    expect(jetPackOf(nomad)?.flying()).toBe(true);
    const landed: unknown[] = [];
    expect(g.until(() => { landed.push(...g.events.filter((e) => e.type === 'jetPackLanded')); return jetPackOf(nomad)?.flying() === false; }, 600)).toBe(true);
    landed.push(...g.events.filter((e) => e.type === 'jetPackLanded'));
    expect(new Set(landed).size).toBe(1); // one touchdown event, for this Nomad, where he stands
    expect(landed[0]).toMatchObject({ type: 'jetPackLanded', object: nomad.id, at: { x: nomad.pos.x, y: nomad.pos.y } });
    expect(Math.hypot(nomad.pos.x - 1340, nomad.pos.y - 200)).toBeLessThan(40);
    expect(nomad.layer).toBe('ground');
    expect(hauler.pos.x).toBe(1400);
  });

  it('tells the owner of the touchdown, and on the open map every opponent too', () => {
    const { g, nomad } = nomadGame();
    g.make('u2050.Hauler', ENEMY, 1400, 200);
    g.act(fire());
    expect(g.until(() => jetPackOf(nomad)?.flying() === false, 600)).toBe(true);
    const landed = g.events.filter((e) => e.type === 'jetPackLanded');
    expect(landed).toHaveLength(1);
    expect(eventsForViewer(g.world, ME, landed)).toEqual(landed);
    expect(eventsForViewer(g.world, ENEMY, landed)).toEqual(landed); // the Hauler stands 60 from the spot and sees him
    expect(eventsForViewer(g.world, 2, landed)).toEqual(landed); // the open map: every opponent sees the landing, whether or not it owns anything near
  });

  it('picks the least defended target: a power plant with no guns beats a gatherer beside a Blockhouse', () => {
    const { g, nomad } = nomadGame();
    g.make('u2050.Hauler', ENEMY, 900, 200);
    g.make('u2050.Blockhouse', ENEMY, 950, 200); // 750 of anti-ground weapons within 250: not below the 400 limit
    g.make('u2050.FusionPlant', ENEMY, 200, 1200);
    expect(g.act(fire())).toEqual([{ type: 'specialPower', player: ME, objects: [nomad.id], power: POWER, pos: { x: 200, y: 1140 } }]);
  });

  it('holds when every candidate is defended at or above the limit', () => {
    const { g } = nomadGame();
    g.make('u2050.Hauler', ENEMY, 900, 200);
    g.make('u2050.Blockhouse', ENEMY, 950, 200);
    expect(g.act(fire())).toEqual([]);
    expect(g.act(fire(751))).toHaveLength(1); // the same board, a higher limit (the Blockhouse costs 750)
  });

  it('does not count an anti-air-only gun as a defence', () => {
    const { g } = nomadGame();
    g.make('u2050.Hauler', ENEMY, 900, 200);
    for (let i = 0; i < 3; i++) g.make('u2050.Packet', ENEMY, 950 + i * 12, 200); // 3 x 175 of rockets that only hit aircraft
    expect(g.act(fire())).toHaveLength(1);
  });

  it('never aims at the base core, or at a structure that is not supply or power', () => {
    const { g } = nomadGame();
    g.make('u2050.CommandBunker', ENEMY, 900, 200);
    g.make('u2050.Blockhouse', ENEMY, 1200, 200);
    expect(g.act(fire())).toEqual([]);
  });

  it('holds before the jet pack is ready', () => {
    const g = game();
    g.make('u2050.Nomad', ME, 200, 200);
    g.make('u2050.Hauler', ENEMY, 1400, 200);
    g.run(2600);
    expect(g.act(fire())).toEqual([]);
  });

  it('holds at 60% health or less', () => {
    const { g, nomad } = nomadGame();
    g.make('u2050.Hauler', ENEMY, 1400, 200);
    const body = nomad.slots.body!;
    (body as { health: number }).health = body.maxHealth * 0.6;
    expect(g.act(fire())).toEqual([]);
    (body as { health: number }).health = body.maxHealth * 0.61;
    expect(g.act(fire())).toHaveLength(1);
  });

  it('holds while the Nomad is fighting', () => {
    const { g, nomad } = nomadGame();
    const near = g.make('u2050.Hauler', ENEMY, 300, 200); // inside his gun range: he is ordered onto it
    g.make('u2050.Hauler', ENEMY, 1400, 200);
    g.world.enqueue({ type: 'attackObject', player: ME, objects: [nomad.id], target: near.id });
    g.run(10);
    expect(g.act(fire())).toEqual([]);
  });

  it('fires once a tick, and a second launch waits for the 90 s recharge', () => {
    const { g, nomad } = nomadGame();
    g.make('u2050.Hauler', ENEMY, 1400, 200);
    expect(g.act(fire(), fire())).toHaveLength(1);
    g.run(400);
    expect(jetPackOf(nomad)?.flying()).toBe(false);
    expect(g.act(fire())).toEqual([]);
  });
});
