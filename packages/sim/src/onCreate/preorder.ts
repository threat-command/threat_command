// Owner: WP-C (Milestone 6b). `onCreate.preorder` (EA `PreorderCreate`, PreorderCreate.cpp:64-74): when the object is finished it shows the pre-order bonus art (the `preOrder` model condition)
// if its player pre-ordered the game, and clears it otherwise. Presentation only: the condition is not hashed gameplay state beyond the condition bits every object carries. The sim has no
// install registry to read the flag from, so the player's `preorder` flag defaults to false (the stock skin) and `setPreorder` is how a host (the skirmish setup, a test) turns it on.
// Spec: docs/components/preorder.md.

import type { Component, ComponentFactory, Ctx, HashWriter, PlayerIndex, World } from '../contracts';
import { setCondition } from '../core/status';
import { moduleKey } from '../combat/slots';

type PreorderPlayer = { preorder?: boolean };

/** Marks a player as having pre-ordered (EA `Player::didPlayerPreorder`). Objects finished afterwards show the bonus art. */
export function setPreorder(world: World, player: PlayerIndex, on: boolean): void {
  const p = world.players[player] as unknown as PreorderPlayer | undefined;
  if (p !== undefined) p.preorder = on;
}

export function didPlayerPreorder(world: World, player: PlayerIndex): boolean {
  return (world.players[player] as unknown as PreorderPlayer | undefined)?.preorder === true;
}

export const preorderFactory: ComponentFactory = {
  type: 'onCreate.preorder',
  phase: 'normal',
  status: 'ported',
  create(obj, _config, ctx): Component {
    return {
      type: 'onCreate.preorder',
      key: moduleKey(obj, ctx, 'onCreate.preorder'),
      onBuildComplete(c: Ctx): void {
        setCondition(c.self.conditions, 'preOrder', didPlayerPreorder(c.world, c.self.owner));
      },
      writeHash(_h: HashWriter): void {},
    };
  },
};

export const preorderFactories: readonly ComponentFactory[] = [preorderFactory];
