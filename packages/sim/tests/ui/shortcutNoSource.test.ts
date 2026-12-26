// Kaiya's playtest of 2.1 (dev build e67e3d534): a Contagion tile sat on the shortcut bar of a Fray mission with "Superweapons: none" and no Hailstorm to build. A shortcut whose source
// structure can never be built by the player (a mission deny, "Superweapons: None") has no cell; one that merely has no source yet (prerequisites missing) still shows, restricted.
import { describe, expect, it } from 'vitest';
import { compileMission } from '@threat-command/packs/sim';
import { compileContent, createSim, flat, playerPanel, realParts, rulesetFromFiles } from '../../src';
import type { PlayerSetup } from '../../src';
import { loadU2050Files } from '../fixtures/u2050';
import { missionDoc } from '../mission/missionWorld';

const CONTAGION = 'u2050.Cmd_ShortcutContagion';
const players: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionFray', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0 },
];

function frayWorld(opts: { noSuperweapons?: boolean; deny?: string[] }) {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(300, 300, 0);
  const parts = realParts(map, content);
  const doc = missionDoc({
    players: [
      { slot: 1, kind: 'human', faction: 'u2050.FactionFray', general: 'g', start: 1, team: 1, ...(opts.deny === undefined ? {} : { deny: opts.deny }) },
      { slot: 2, kind: 'ai', faction: 'u2050.FactionKiln', general: 'g', start: 2, team: 2, level: { easy: 'easy', normal: 'normal', hard: 'hard' } },
    ],
  });
  const world = createSim({
    seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true,
    ...(opts.deny === undefined ? {} : { mission: compileMission(doc) }),
    ...(opts.noSuperweapons === true ? { noSuperweapons: true } : {}),
  });
  parts.bind?.(world);
  return world;
}
const contagion = (world: ReturnType<typeof frayWorld>) => playerPanel(world, 1).shortcuts.find((b) => b.command === CONTAGION);

describe('the Contagion shortcut when the Hailstorm cannot be built', () => {
  it('an open skirmish still shows it, restricted: nothing fires it yet', () => {
    expect(contagion(frayWorld({}))).toMatchObject({ state: 'restricted', reason: 'invalidTarget' });
  });
  it('"Superweapons: None" hides it', () => {
    expect(contagion(frayWorld({ noSuperweapons: true }))?.state).toBe('hidden');
  });
  it('a mission that denies the Hailstorm hides it', () => {
    expect(contagion(frayWorld({ deny: ['u2050.Hailstorm'] }))?.state).toBe('hidden');
  });
});

describe('the shortcut bar after the headquarters is lost', () => {
  const RECALL = 'u2050.Cmd_ShortcutRecall';
  const argent: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0 },
  ];
  function world(sciences: readonly string[]) {
    const content = compileContent(rulesetFromFiles(loadU2050Files()));
    const map = flat(300, 300, 0);
    const parts = realParts(map, content);
    const w = createSim({ seed: 1, content: parts.content ?? content, map, players: argent, factories: parts.factories, services: parts.services, debugCommands: true });
    parts.bind?.(w);
    for (const s of sciences) w.players[1]?.sciences.add(s);
    return w;
  }

  it('shows no tile for a card that was never taken (they read "Locked" and looked like lost rewards)', () => {
    const shown = playerPanel(world([]), 1).shortcuts.filter((b) => b.state !== 'hidden').map((b) => b.command);
    expect(shown).not.toContain(RECALL);
  });
  it('keeps a taken power on the bar, restricted, naming the Command Hub it needs', () => {
    const content = compileContent(rulesetFromFiles(loadU2050Files()));
    const science = content.specialPowers.get(content.commands.get(RECALL)!.specialPower!)!.requiredScience!;
    const recall = playerPanel(world([science]), 1).shortcuts.find((b) => b.command === RECALL);
    expect(recall).toMatchObject({ state: 'restricted', reason: 'invalidTarget', missing: [{ kind: 'objects', ids: ['u2050.CommandHub'] }] });
  });
});
