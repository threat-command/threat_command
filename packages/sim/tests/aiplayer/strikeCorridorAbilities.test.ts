// The Strike Corridor as an attack (aiplayer/doctrine/strikeCorridor.ts, A1a). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the controller drives it; the
// content is the 2050 rules. A held card and a ready Command Hub, and the rule looks for the line through the most enemy structure value; every press must be one the sim accepts (no
// `commandRejected`). Also: a computer player takes the plan of the general it owns.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, SimEvent } from '../../src';
import { aiPlanKey, createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { STRIKE_AFTER_TICKS, STRIKE_LENGTH } from '../../src/aiplayer/doctrine/strikeCorridor';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const POWER = 'u2050.Power_StrikeCorridor';
const CARD = 'u2050.Science_StrikeCorridor';
const HUB = { x: 100, y: 800 };

function game(opts: { card?: boolean; enemyStructures?: readonly (readonly [string, number, number])[] } = {}) {
  const w = u2050World(5, undefined, 150);
  const view = createReadonlyView(w.world);
  const hub = w.make('u2050.CommandHub', ME, HUB.x, HUB.y);
  if (opts.card !== false) w.world.services.economy.addScience(ME, CARD);
  for (const [template, x, y] of opts.enemyStructures ?? []) w.make(template, FOE, x, y);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: 'u2050.Sabre', min: 1, max: 1 }] })] }), ['abilities']));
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
  return { ...w, hub, ai, view, issued, events, tick };
}
const press = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER;
/** Five Kiln structures in a row 100 apart, worth far more than the rule's threshold. */
const ROW: readonly (readonly [string, number, number])[] = [['u2050.ForgeWorks', 400, 400], ['u2050.ForgeWorks', 500, 400], ['u2050.ForgeWorks', 600, 400], ['u2050.ForgeWorks', 700, 400], ['u2050.ForgeWorks', 800, 400]];

describe('the Strike Corridor attack', () => {
  it('a held card and a row of enemy structures: after the escalation wait the line is drawn through the row, and the sim accepts it', () => {
    const g = game({ enemyStructures: ROW });
    g.tick(STRIKE_AFTER_TICKS + 40);
    const order = g.issued.find(press)!;
    expect(order, 'the rule presses Strike Corridor').toBeDefined();
    expect(order.objects).toEqual([g.hub.id]);
    const len = Math.hypot(order.to!.x - order.pos!.x, order.to!.y - order.pos!.y);
    expect(len, 'the full length of the rule').toBeCloseTo(STRIKE_LENGTH, 6);
    // the strip around the line covers at least three of the five structures
    const dx = (order.to!.x - order.pos!.x) / len;
    const dy = (order.to!.y - order.pos!.y) / len;
    const covered = ROW.filter(([, x, y]) => {
      const along = (x - order.pos!.x) * dx + (y - order.pos!.y) * dy;
      const across = (x - order.pos!.x) * -dy + (y - order.pos!.y) * dx;
      return along >= -55 && along <= len + 55 && Math.abs(across) <= 55;
    });
    expect(covered.length, 'structures under the strip').toBeGreaterThanOrEqual(3);
    g.tick(60);
    expect(g.events.filter((e) => e.type === 'commandRejected'), 'every press the AI makes is one the sim accepts').toEqual([]);
    expect([...g.world.objects()].filter((o) => o.template.id === 'u2050.StrikeCorridorStriker').length, 'the three aircraft are in the air').toBe(3);
  });

  it('the same layout without the card: nothing is pressed', () => {
    const g = game({ card: false, enemyStructures: ROW });
    g.tick(STRIKE_AFTER_TICKS + 40);
    expect(g.issued.filter(press)).toEqual([]);
  });

  it('before the escalation wait nothing is pressed, and one lone cheap structure is not worth a line', () => {
    const early = game({ enemyStructures: ROW });
    early.tick(STRIKE_AFTER_TICKS - 60);
    expect(early.issued.filter(press)).toEqual([]);
    const lone = game({ enemyStructures: [['u2050.ForgeWorks', 600, 400]] });
    lone.tick(STRIKE_AFTER_TICKS + 40);
    expect(lone.issued.filter(press), 'one structure is under the threshold').toEqual([]);
  });

  it('the power reloads for five minutes: it is pressed once, not again at once', () => {
    const g = game({ enemyStructures: ROW });
    g.tick(STRIKE_AFTER_TICKS + 400);
    expect(g.issued.filter(press).length).toBe(1);
  });
});

describe('the plan of the general', () => {
  it('aiPlanKey is the faction alone for Standard and faction|upgrade for a general', () => {
    expect(aiPlanKey('u2050.FactionArgent')).toBe('u2050.FactionArgent');
    expect(aiPlanKey('u2050.FactionArgent', 'u2050.Upgrade_GeneralSkyward')).toBe('u2050.FactionArgent|u2050.Upgrade_GeneralSkyward');
  });
  it('the compiled content holds Argent\'s Standard plan and one plan per general under their keys', () => {
    const g = game();
    const keys = [...g.world.content.skirmishAi.keys()].filter((k) => k.startsWith('u2050.FactionArgent')).sort();
    expect(keys).toEqual(['u2050.FactionArgent', 'u2050.FactionArgent|u2050.Upgrade_GeneralHardlight', 'u2050.FactionArgent|u2050.Upgrade_GeneralNetrunner', 'u2050.FactionArgent|u2050.Upgrade_GeneralSkyward']);
    const sky = g.world.content.skirmishAi.get('u2050.FactionArgent|u2050.Upgrade_GeneralSkyward')!;
    expect(sky.general).toBe('u2050.Upgrade_GeneralSkyward');
    expect(sky.teams.some((t) => t.units.some((u) => u.template === 'u2050.Talon'))).toBe(true);
    expect(g.world.content.skirmishAi.get('u2050.FactionArgent')!.teams.some((t) => t.units.some((u) => u.template === 'u2050.Talon'))).toBe(false);
  });
});
