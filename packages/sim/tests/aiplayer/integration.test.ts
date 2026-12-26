// The AI player end to end on the fixture plans: purity (a controller behind the throwing proxy plays the same game), the launch cadence of a wave, the composition of the first
// team, the enemy it picks, and the debug view. Unit tests of the parts are in the sibling files; the scenario files are in scenarios.test.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { aiDebug } from '../../src/aiplayer/debug';
import type { AiPlayer } from '../../src/aiplayer/player';
import { skirmishParts, skirmishRuleset } from '../fixtures/skirmishEngine';
import { aiWorld } from './helpers';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const content = compileContent(skirmishRuleset());
const load = (n: string): ScenarioV2 => parseScenario(readFileSync(join(root, `${n}.json`), 'utf8')).scenario as ScenarioV2;

describe('controller purity (controllers read through a throwing view)', () => {
  it.each(['m6-a-ai-opening-n', 'm6-a-ai-waves-n', 'm6-a-ai-difficulty', 'm6-ai-usa-china-normal'])('%s: the guarded run is the same game as the plain run', (n) => {
    const sc = load(n);
    const plain = runScenario(sc, { content, parts: skirmishParts });
    const guarded = runScenario(sc, { content, parts: skirmishParts, guardControllers: true });
    expect(guarded.ok).toBe(true);
    expect(guarded.finalHash).toBe(plain.finalHash);
    expect(guarded.controllerHashes).toEqual(plain.controllerHashes);
    expect(guarded.hashes.values.length).toBeGreaterThan(0);
  });

  it('the controllers do not consume the world RNG: with controllers off the same commands leave the same world', () => {
    const live = load('m6-a-ai-waves-n');
    const a = runScenario(live, { content, parts: skirmishParts });
    expect(a.controllerHashes.some((h) => h !== '00000000')).toBe(true);
    const off = runScenario(live, { content, parts: skirmishParts, controllers: 'off' });
    expect(off.controllerHashes.every((h) => h === '00000000')).toBe(true);
  });
});

function chinaGame(difficulty: 'easy' | 'normal' | 'hard', ticks: number) {
  const s = aiWorld({
    players: [
      { index: 1, faction: 'fx.AiUsa', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'fx.AiChina', color: 2, money: 10000, type: 'computer', difficulty },
    ],
  });
  s.create('fx.CommandCenter', 1, 150, 150);
  s.create('fx.ChinaCommandCenter', 2, 1050, 1050);
  s.create('fx.Dozer', 2, 1000, 1000);
  s.create('fx.Dozer', 2, 1012, 1000);
  s.create('fx.SupplyDock', 0, 880, 1000);
  s.step(ticks);
  return s;
}

describe('attack waves', () => {
  it('a Normal AI launches a wave exactly every 270 ticks once the first has gone', () => {
    const s = chinaGame('normal', 2200);
    const ups = s.of('aiFlag', { player: 2, name: '_LAUNCH_ATTACK', value: true }).map((e) => e.tick);
    expect(ups.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < ups.length; i++) expect((ups[i] as number) - (ups[i - 1] as number)).toBe(270);
  });

  it('a Hard AI launches every 90 ticks, an Easy one every 630', () => {
    const hard = chinaGame('hard', 700).of('aiFlag', { player: 2, name: '_LAUNCH_ATTACK', value: true }).map((e) => e.tick);
    expect(hard.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < hard.length; i++) expect((hard[i] as number) - (hard[i - 1] as number)).toBe(90);
    const easy = chinaGame('easy', 4500).of('aiFlag', { player: 2, name: '_LAUNCH_ATTACK', value: true }).map((e) => e.tick);
    expect(easy.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < easy.length; i++) expect((easy[i] as number) - (easy[i - 1] as number)).toBe(630);
  });

  it('the first team to go active is a "Wave Infantry" of its minimum size (2 Red Guards), made only of its own units', () => {
    const s = chinaGame('hard', 1600);
    const first = s.of('aiTeamActivated', { player: 2 })[0];
    expect(first?.team).toContain('Wave Infantry');
    const ai = s.controllers[0] as unknown as AiPlayer;
    const inst = ai.teams.instances.find((i) => i.id === first?.instance);
    const members = (inst?.members ?? []).map((id) => s.world.get(id)).filter((o) => o !== undefined);
    expect(members.length).toBeGreaterThanOrEqual(2);
    expect(members.length).toBeLessThanOrEqual(3);
    expect(members.every((o) => o?.template.id === 'fx.RedGuard' && o.owner === 2)).toBe(true);
  });
});

describe('the enemy it hunts', () => {
  it('with two enemies it picks the one whose structures lie nearest its base, and re-acquires only every five seconds', () => {
    const s = aiWorld({
      players: [
        { index: 1, faction: 'fx.AiUsa', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
        { index: 2, faction: 'fx.AiChina', color: 2, money: 5000, type: 'computer', difficulty: 'normal', relations: [{ with: 1, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
        { index: 3, faction: 'fx.AiUsa', color: 3, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
      ],
    });
    s.create('fx.CommandCenter', 1, 150, 150);
    s.create('fx.Barracks', 1, 170, 150);
    s.create('fx.ChinaCommandCenter', 2, 1050, 1050);
    s.create('fx.Dozer', 2, 1000, 1000);
    s.create('fx.Barracks', 3, 700, 700);
    s.create('fx.Ranger', 3, 710, 700);
    s.create('fx.Dozer', 3, 720, 700);
    const ai = s.controllers[0] as unknown as AiPlayer;
    s.step(3);
    expect(ai.enemy.current()).toBe(3); // acquired at the first look: player 3's structure is the nearer
    // player 3 loses everything: five seconds later the AI turns to player 1
    for (const o of [...s.world.objects()]) if (o.owner === 3) s.world.kill(o.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e6, weapon: null }, killer: null });
    s.step(200);
    expect(ai.enemy.current()).toBe(1);
  });
});

describe('the debug view', () => {
  it('shows the counters, flags, wave number and queued teams of a computer player, and nothing for a human', () => {
    const s = chinaGame('hard', 700);
    const view = aiDebug(s.world, 2);
    expect(view?.difficulty).toBe('hard');
    expect(view?.counters.find((c) => c.name === '_ESCALATION')?.value).toBeGreaterThanOrEqual(2);
    const launches = s.of('aiFlag', { player: 2, name: '_LAUNCH_ATTACK', value: true }).length;
    expect(view?.wave).toBe(launches);
    expect(view?.wave).toBeGreaterThanOrEqual(5);
    expect(view?.unsupportedKinds).toEqual([]);
    expect(aiDebug(s.world, 1)).toBeNull();
  });

  it('names the structure it will build next', () => {
    const s = chinaGame('normal', 0);
    let first: string | null = null;
    for (let t = 0; t < 300 && first === null; t++) {
      s.step();
      first = aiDebug(s.world, 2)?.nextBuild ?? null;
    }
    expect(first).toBe('fx.ChinaPowerPlant'); // the power plant comes first
  });
});
