// The no-rush row is a countdown of a running match: it goes when the match ends and does not come back with the next facts from the sim.
import { describe, expect, it } from 'vitest';
import { App } from '../src/app';

type Fn = (this: unknown, ...args: unknown[]) => void;
const proto = App.prototype as unknown as { refreshPower: Fn; onGameOver: Fn };

function host() {
  const rows: (string | null)[] = [];
  const said: string[] = [];
  const quiet = () => {};
  const app = Object.assign(Object.create(App.prototype) as object, {
    client: { ui: { panel: { purchase: [] }, domination: null }, store: { tick: 30 * 60, players: Array.from({ length: 4 }, () => ({ publicTimers: [] })) } },
    skirmishLive: true, skirmishPlayers: [], noRushTicks: 30 * 60 * 8, noRushSeen: false, lastOutcome: null as string | null, endShown: false, overShown: false, ownDefeat: null,
    book: null, altSkins: null, planBadge: null, holdSeen: null, skinAudioOnly: true,
    relation: () => 'enemies', hud: { say: (t: string) => said.push(t) }, endScreen: { show: quiet },
    powerUi: { setNoRush: (t: string | null) => rows.push(t), setShortcuts: quiet, setPromotion: quiet, hidePromotion: quiet, setBadge: quiet, setDomination: quiet, setObjectives: quiet, setTimers: quiet },
  });
  return { app, rows, said };
}

describe('the no-rush timer and the end of the match', () => {
  it('comes down when the match ends, stays down, and is not announced as over', () => {
    const { app, rows, said } = host();
    proto.refreshPower.call(app);
    expect(rows).toEqual(['7:00']);
    proto.onGameOver.call(app, { tick: 30 * 60, winners: [0], over: true, stats: [] });
    expect(rows.at(-1)).toBeNull();
    proto.refreshPower.call(app);
    expect(rows).toEqual(['7:00', null, null]);
    expect(said).toEqual([]);
  });
});
