// A plan names a command button by its ruleset id (the importer resolves the names when it compiles the plan, gen.rules/6): the sim finds the id and guesses nothing from a name or a
// pack prefix (docs/plans/two-paths.md B6).
import { describe, expect, it } from 'vitest';
import type { AiPlayer } from '../../src/aiplayer/player';
import { buttonNamed } from '../../src/aiplayer/teamOrders';

const button = { id: 'pk.Command_Boost', action: 'specialPower', options: [] };
const ai = { w: { content: { commands: new Map([[button.id, button]]) } } } as unknown as AiPlayer;

describe('buttonNamed', () => {
  it('finds a button by its ruleset id', () => {
    expect(buttonNamed(ai, 'pk.Command_Boost')).toBe(button);
  });

  it('does not add a prefix to a bare name: whatever pack prefix the game uses, the name is not the id', () => {
    expect(buttonNamed(ai, 'Command_Boost')).toBeUndefined();
    expect(buttonNamed(ai, 'zh.Command_Boost')).toBeUndefined();
    expect(buttonNamed(ai, undefined)).toBeUndefined();
  });
});
