// The skirmish AI and fog of war (decision recorded in docs/components/skirmish-ai.md "Fog of war"). EA's computer player is omniscient:
//   - `AISkirmishPlayer::acquireEnemy` walks `ThePlayerList` and measures `getPlayerStructureBounds` (AISkirmishPlayer.cpp:485-541), no shroud test;
//   - `AIPlayer::isLocationSafe` filters by affiliation, alive, stealth, significance and kind, no fog filter (AIPlayer.cpp:1000-1036);
//   - `AIUpdateInterface::getNextMoveTarget` adds `AI::UNFOGGED` only when the owner is a human player (AIUpdate.cpp:4634-4641).
// So an enemy in the shroud is still found, hunted and counted as a threat. These tests put the enemy where the AI has never looked and
// check the AI acts as if it could see it; they fail if the controller ever filters what it reads through the vision service.
// The second block is the purity contract: reading vision through the controller view changes nothing, so the guarded run and the plain run agree.
import { describe, expect, it } from 'vitest';
import type { Controller, ControllerCtx, PlayerIndex } from '../../src/contracts';
import type { AiPlayer } from '../../src/aiplayer/player';
import { aiWorld } from './helpers';

const players = [
  { index: 1, faction: 'fx.AiUsa', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' as const }] },
  { index: 2, faction: 'fx.AiChina', color: 2, money: 5000, type: 'computer' as const, difficulty: 'normal' as const, relations: [{ with: 1, relation: 'enemies' as const }, { with: 3, relation: 'enemies' as const }] },
  { index: 3, faction: 'fx.AiUsa', color: 3, money: 0, relations: [{ with: 2, relation: 'enemies' as const }] },
];

function fogWorld() {
  const s = aiWorld({ players });
  s.create('fx.CommandCenter', 1, 150, 150);
  s.create('fx.ChinaCommandCenter', 2, 1050, 1050);
  s.create('fx.Dozer', 2, 1000, 1000);
  s.create('fx.Barracks', 3, 700, 700);
  s.create('fx.Ranger', 3, 710, 700);
  return s;
}

const cellOf = (s: ReturnType<typeof fogWorld>, x: number, y: number) => {
  const v = s.world.vision;
  const lo = s.world.map.extent.lo;
  return { cx: Math.floor((x - lo.x) / v.cellSize), cy: Math.floor((y - lo.y) / v.cellSize) };
};

describe('the skirmish AI ignores the shroud, as EA does', () => {
  it('hunts an enemy whose base it has never seen, and prefers the nearer one even though both are shrouded', () => {
    const s = fogWorld();
    s.step(3);
    const ai = s.controllers[0] as unknown as AiPlayer;
    for (const [x, y] of [[700, 700], [150, 150]] as const) {
      const { cx, cy } = cellOf(s, x, y);
      expect(s.world.vision.cell(2, cx, cy)).toBe('shrouded'); // the AI has never looked there
    }
    const barracks = s.world.objects().find((o) => o.owner === 3 && o.template.id === 'fx.Barracks');
    expect(barracks).toBeDefined();
    expect(s.world.vision.sightOf(2, barracks as never)).toBe('hidden');
    expect(ai.enemy.current()).toBe(3); // the barracks it cannot see is nearer than player 1's command center, and wins
  });

  it('counts an enemy unit standing in the shroud as a threat to a building spot', () => {
    const s = fogWorld();
    s.step(3);
    const ai = s.controllers[0] as unknown as AiPlayer;
    const ranger = s.world.objects().find((o) => o.owner === 3 && o.template.id === 'fx.Ranger');
    expect(ranger).toBeDefined();
    expect(s.world.vision.sightOf(2, ranger as never)).toBe('hidden');
    const cc = ai.tpl('fx.ChinaCommandCenter');
    expect(cc).toBeDefined();
    const spot = { x: (ranger as { pos: { x: number } }).pos.x, y: (ranger as { pos: { y: number } }).pos.y };
    expect(ai.base.isLocationSafe(spot, cc as never)).toBe(false); // the ranger is in the fog and still makes the spot unsafe
  });
});

/** A human-side probe: reads every vision query for every player, object and cell each tick, and never issues anything. */
function visionProbe(player: PlayerIndex): Controller {
  return {
    player,
    update(ctx: ControllerCtx): void {
      const v = ctx.world.vision;
      for (let p = 1; p < ctx.world.players.length; p++) {
        for (let cy = 0; cy < v.cellsY; cy++) for (let cx = 0; cx < v.cellsX; cx++) v.cell(p, cx, cy);
        for (const o of ctx.world.objects()) {
          v.isVisible(p, o);
          v.everSeen(p, o);
          v.sightOf(p, o);
        }
      }
    },
    writeHash(): void {},
  };
}

describe('reading vision through the controller view has no side effect', () => {
  const run = (probe: boolean, guard: boolean): { world: number; objects: number } => {
    const s = aiWorld({ players, guard });
    s.create('fx.CommandCenter', 1, 150, 150);
    s.create('fx.ChinaCommandCenter', 2, 1050, 1050);
    s.create('fx.Dozer', 2, 1000, 1000);
    s.create('fx.Barracks', 3, 700, 700);
    s.create('fx.Ranger', 3, 710, 700);
    // player 3 has no controller of its own, so the probe stands in for it
    if (probe) s.world.addController(visionProbe(3));
    s.step(400);
    return { world: s.world.hash(), objects: s.world.objects().length };
  };

  it('a world whose human side reads all of vision every tick is the same world, plain and behind the throwing proxy', () => {
    const plain = run(false, false);
    const probed = run(true, false);
    const guarded = run(true, true);
    expect(plain.objects).toBeGreaterThan(4);
    expect(probed.world).toBe(plain.world);
    expect(guarded.world).toBe(plain.world);
  });
});
