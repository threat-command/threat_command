// The campaign's screen side of four player reports (jk10yhm77589, 2ftp6wqy2p7h, 4rrr58xj20vy): what a won mission's card lists, a loss's own reason, a match's message
// left behind by the match, and the build tooltip over the promotion cards.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { MissionDoc } from '@threat-command/packs';
import type { MissionView, SimEvent } from '@threat-command/sim';
import { App } from '../../src/app';
import { campaignWords, missionOf } from '../../src/ui/theme2050/campaign/content';
import type { CampaignWords } from '../../src/ui/theme2050/campaign/content';
import type { MissionResultState } from '../../src/ui/theme2050/campaign/panel';
import { MissionRun } from '../../src/ui/theme2050/campaign/run';

let words: CampaignWords;
beforeAll(async () => { words = await campaignWords(); }, 30000);

type State = 'hidden' | 'active' | 'complete' | 'failed';
/** The result card of a mission that ended with these objective states, after these lines were said. */
function resultOfRun(id: string, states: Record<string, State>, ended: 'win' | 'lose', said: [number, string][] = []): MissionResultState {
  const results: MissionResultState[] = [];
  const run = new MissionRun({ view: { show: () => undefined, result: (s) => results.push(s), hide: () => undefined }, doc: missionOf(id) as MissionDoc, difficulty: 'easy', words, fresh: true, mark: () => undefined, save: () => undefined });
  for (const [tick, line] of said) run.event({ type: 'missionSay', tick, line } as SimEvent);
  const mission: MissionView = { id, ended, objectives: Object.entries(states).map(([o, state]) => ({ id: o, state })) };
  run.frame({ mission, tick: 9000, outcome: ended === 'win' ? 'victory' : 'defeat' });
  return results[results.length - 1] as MissionResultState;
}
const rows = (r: MissionResultState): Record<string, string> => Object.fromEntries(r.objectives.map((o) => [o.id, o.state]));

describe('the result card', () => {
  it('a won mission lists no main goal as to do (4.4: the relays went before the Hub)', () => {
    expect(rows(resultOfRun('blackout', { hub: 'complete', relays: 'active', post: 'active' }, 'win'))).toEqual({ hub: 'complete', relays: 'complete', post: 'active' });
  });

  it('a lost mission keeps them as they were', () => {
    expect(rows(resultOfRun('blackout', { hub: 'failed', relays: 'active', post: 'active' }, 'lose'))).toEqual({ hub: 'failed', relays: 'active', post: 'active' });
  });

  it('3.2 won at the third crossing leaves out the fourth, which nobody could break any more', () => {
    const won = resultOfRun('iron-tide', { break: 'complete', cross23: 'complete', cross56: 'complete', cross34: 'complete', cross45: 'active' }, 'win');
    expect(rows(won)).toEqual({ break: 'complete', cross23: 'complete', cross56: 'complete', cross34: 'complete' });
  });

  it('a loss with its own reason reads that card: the dead base in 4.1, the Hideout in 2.3; the grid fault keeps its own', () => {
    const boot = { boot: 'active', hollow: 'active' } as const;
    expect(resultOfRun('boot', boot, 'lose', [[30, 'intro'], [900, 'lost']]).title).toBe('Base lost');
    expect(resultOfRun('boot', boot, 'lose', [[900, 'noBuilder']]).title).toBe('Nothing left to build with');
    const grid = resultOfRun('boot', boot, 'lose', [[30, 'intro'], [900, 'fault']]);
    expect(grid.title).toBe('Grid fault');
    expect(grid.text).not.toContain('base was lost');
    expect(resultOfRun('burned-out', { leave: 'active', settle: 'failed' }, 'lose', [[900, 'noHideout']]).title).toBe('The Hideout is gone');
  });
});

describe('leaving a match', () => {
  it('takes its message down with it', () => {
    const said: string[] = [];
    const noop = (): void => undefined;
    const host = {
      skirmishLive: true, clearSelection: noop, clearBar: noop, endArtRetries: noop, audio: { stopLoops: noop, setAtmosphere: noop }, loopTracker: null, endTargeting: noop, powerUi: { reset: noop },
      controlBar: { root: {} }, hud: { say: (t: string) => void said.push(t), setSkirmishLayout: noop }, client: { pause: noop }, units: null, shroud: null, applyAtmosphere: noop, syncOptions: noop,
    };
    App.prototype.leaveGame.call(host as unknown as App);
    expect(said).toEqual(['']);
  });
});

describe('the build tooltip and the promotion cards', () => {
  it('the bar with a tooltip open stacks above the cards', () => {
    const css = (name: string): string => readFileSync(fileURLToPath(new URL(`../../src/ui/theme2050/${name}`, import.meta.url)), 'utf8');
    const z = (text: string, selector: string): number => Number(new RegExp(`${selector}[^{]*\\{[^}]*z-index:\\s*(\\d+)`).exec(text)?.[1]);
    expect(z(css('hud.css'), '\\.controlbar:has\\(> \\.cb-tip:not\\(\\[hidden\\]\\)\\)')).toBeGreaterThan(z(css('promotionCards.css'), '\\.pc-deck '));
  });
});
