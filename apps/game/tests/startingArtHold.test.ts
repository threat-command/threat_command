// A start in progress keeps the load screen until the art of what it hands over is in: with the art downloading as the person plays, the base and the army stood as
// stand-in boxes for about 40 s (the sim was resumed as soon as the opening had been played).
import { describe, expect, it } from 'vitest';
import { App } from '../src/app';
import { LOAD_START, onMessage } from '../src/ui/theme2050/loadModel';

const proto = App.prototype as unknown as {
  playOpening(this: unknown, setup: unknown, opening: unknown, progress: (t: string) => void): Promise<void>;
  requestSkin(this: unknown, t: string): Promise<unknown>;
  loadSkins(this: unknown, t: readonly string[]): Promise<void>;
  holdForStartingArt: unknown; fetchSkin: unknown;
};

const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function gate(): { promise: Promise<void>; open: () => void } {
  let open = (): void => undefined;
  const promise = new Promise<void>((r) => { open = r; });
  return { promise, open };
}

describe('a start in progress and the art of what it hands over', () => {
  it('does not resume the match until that art is downloaded and built', async () => {
    const download = gate();
    const build = gate();
    const steps: string[] = [];
    const lines: string[] = [];
    const objects = [{ owner: 1, template: 'x.Hub', disguise: null }, { owner: 1, template: 'x.Tank', disguise: null }, { owner: 2, template: 'x.Foe', disguise: null }, { owner: 0, template: 'x.Tree', disguise: null }];
    const app = Object.assign(Object.create(App.prototype) as object, {
      data: { isOpen: false }, skinEpoch: 1, gameStart: null,
      altSkins: {
        alias: { 'x.Hub': 'hub', 'x.Tank': 'tank', 'x.Foe': 'foe', 'x.Tree': 'tree' },
        preload: async (ids: string[], on: (f: number) => void) => { steps.push(`download ${ids.join(',')}`); on(0.5); await download.promise; },
      },
      client: { restored: Promise.resolve({ ok: true, tick: 9000 }), store: { cur: new Map(objects.map((o, i) => [i, o])) }, resume: () => steps.push('resume') },
      saves: { gameStarted: () => undefined },
      hud: { say: () => undefined },
      requestSkin: async (t: string) => { await build.promise; steps.push(`built ${t}`); return null; },
    });
    const done = proto.playOpening.call(app, {}, { seed: 1, ticks: 9000, stage: 5 }, (t) => lines.push(t));
    await settle();
    expect(steps).toEqual(['download hub,tank']);
    expect(lines).toContain('Loading your forces: 50%');
    // the load screen shows it, in place of the finished opening's words
    const opened = onMessage(LOAD_START, 'Playing the opening 9000/9000');
    expect(onMessage(opened, lines.at(-1) as string).text).toBe('Loading your forces: 50%');
    download.open();
    await settle();
    expect(steps).toEqual(['download hub,tank']);
    build.open();
    await done;
    expect(steps).toEqual(['download hub,tank', 'built x.Hub', 'built x.Tank', 'resume']);
  });

  it('waits for art another caller already asked for', async () => {
    const build = gate();
    const app = Object.assign(Object.create(App.prototype) as object, {
      skinEpoch: 1, skinRequested: new Set<string>(), skinTemplates: new Map(), skinLoading: new Map(),
      fetchSkin: async () => { await build.promise; return null; },
    });
    void proto.requestSkin.call(app, 'x.Tank'); // the frame loop, on the first snapshot
    let waited = false;
    const hold = proto.loadSkins.call(app, ['x.Tank']).then(() => { waited = true; });
    await settle();
    expect(waited).toBe(false);
    build.open();
    await hold;
    expect(waited).toBe(true);
  });
});
