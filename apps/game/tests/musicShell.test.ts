// The shell's reach into the music (the integration gaps found in the gate run): the director used to look for `window.__game.uiHost.onShellEvent`, which exists only in the dev server and
// is there the QA report function, so no shell hook ever reached it; and nothing played the loading and score screen tracks of `Music.ini`. Both now go through `ui/shellBus.ts`.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MusicV0 } from '@threat-command/packs';
import { setLookDataSource } from '@threat-command/client/look/lookData';
import { MusicSubsystem } from '../src/audio/music';
import { shellBus } from '../src/ui/shellBus';
import { bootGate } from '../src/boot/bootGate';

const doc = (): MusicV0 => ({
  schema: 'gen.music/0',
  tracks: [],
  programs: [{
    id: 'shell',
    groups: [{ name: 'g', active: true, scripts: [
      { name: 'Opening', active: true, oneShot: true, conditions: [], actions: [{ kind: 'setTrack', track: 'Game_USA_11', fadeOut: true, fadeIn: true }], actionsIfFalse: [] },
      { name: 'Skirmish opened', active: true, oneShot: false, conditions: [[{ kind: 'event', name: 'ShellSkirmishOpened' }]], actions: [{ kind: 'setTrack', track: 'Game_USA_10', fadeOut: true, fadeIn: true }], actionsIfFalse: [] },
    ] }],
  } as never, {
    id: 'skirmish.usa',
    groups: [{ name: 'g', active: true, scripts: [{ name: 'First', active: true, oneShot: true, conditions: [], actions: [{ kind: 'setTrack', track: 'Game_USA_01', fadeOut: false, fadeIn: false }], actionsIfFalse: [] }] }],
  } as never, {
    id: 'skirmish.gla',
    groups: [{ name: 'g', active: true, scripts: [{ name: 'First', active: true, oneShot: true, conditions: [], actions: [{ kind: 'setTrack', track: 'Game_GLA_01', fadeOut: false, fadeIn: false }], actionsIfFalse: [] }] }],
  } as never, {
    id: 'skirmish.china',
    groups: [{ name: 'g', active: true, scripts: [{ name: 'First', active: true, oneShot: true, conditions: [], actions: [{ kind: 'setTrack', track: 'Game_CHI_01', fadeOut: false, fadeIn: false }], actionsIfFalse: [] }] }],
  } as never],
  screens: [{ side: 'America', loadTrack: 'Load_USA', scoreTrack: 'Score_USA' }, { side: 'China', loadTrack: 'Load_China', scoreTrack: 'Score_China' }, { side: 'GLA', loadTrack: 'Load_GLA', scoreTrack: 'Score_GLA' }],
});

let played: string[];
let stopped: number;
let sub: MusicSubsystem;

const frame = (dt = 0.1): never => ({ dt, nowMs: 0, tick: 0, alpha: 0, eventsOfTick: [], viewer: 1, map: null, snapshot: { tick: 0, cur: new Map(), prev: new Map(), kindsOf: () => [] } } as never);
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(async () => {
  played = [];
  stopped = 0;
  setLookDataSource({ skinDoc: async (d) => (d === 'music' ? doc() : null), skinFile: async () => null, mapLook: async () => null });
  const music = { play: (t: string) => { played.push(t); }, stop: () => { stopped++; }, onEnded: () => undefined, trackSource: null };
  sub = new MusicSubsystem({ audio: { music } } as never);
  sub.update(frame());
  await settle();
  sub.update(frame()); // the director starts the shell program
  for (let i = 0; i < 10; i++) sub.update(frame(0.1));
});
afterEach(() => { sub.dispose(); setLookDataSource(null); });

describe('the shell reaches the music', () => {
  it('a shell hook on the bus is the director\'s event: opening the skirmish menu switches to Game_USA_10', () => {
    expect(played).toContain('Game_USA_11');
    shellBus.emit({ kind: 'hook', name: 'ShellSkirmishOpened' });
    for (let i = 0; i < 10; i++) sub.update(frame(0.1));
    expect(played.at(-1)).toBe('Game_USA_10');
  });

  it('the loading and score screens play the track of the local player\'s side', () => {
    const run = (): void => { for (let i = 0; i < 6; i++) sub.update(frame(0.1)); };
    shellBus.emit({ kind: 'screen', screen: 'loading', side: 'china' });
    run();
    expect(played.at(-1)).toBe('Load_China');
    shellBus.emit({ kind: 'screen', screen: 'score', side: 'gla' });
    run();
    expect(played.at(-1)).toBe('Score_GLA');
    shellBus.emit({ kind: 'screen', screen: 'loading', side: 'usa' });
    run();
    expect(played.at(-1)).toBe('Load_USA');
  });

  it('a screen that comes up with the skirmish menu closing keeps its track: the director\'s hook for the closing menu runs first, the screen\'s track after it', () => {
    shellBus.emit({ kind: 'hook', name: 'ShellSkirmishOpened' });
    shellBus.emit({ kind: 'screen', screen: 'loading', side: 'usa' });
    for (let i = 0; i < 10; i++) sub.update(frame(0.1));
    expect(played.slice(-2)).toEqual(['Game_USA_10', 'Load_USA']);
  });

  it('back from a game, the shell program takes over from the game music (the menu after the score screen has its music again)', () => {
    const own = new Map([[1, { id: 1, owner: 1, template: 'zh.AmericaCommandCenter', dead: false }]]);
    const withObjects = { ...(frame() as object), snapshot: { tick: 5, cur: own, prev: own, kindsOf: () => [] }, tick: 5 } as never;
    sub.mapChanged({ id: 'zh.x', timeOfDay: 'afternoon', shadowColor: null, snowy: false, width: 100, height: 100 } as never);
    for (let i = 0; i < 4; i++) sub.update(withObjects);
    expect(played).toContain('Game_USA_01'); // the game program is running
    const before = played.length;
    shellBus.emit({ kind: 'hook', name: 'ShellSkirmishEnteredFromGame' });
    for (let i = 0; i < 12; i++) sub.update(frame(0.1));
    expect(played.slice(before)).toContain('Game_USA_11');
  });

  it('the faction is the side the setup chose, not the templates of the objects the store still holds from the game before', () => {
    const stale = new Map([[1, { id: 1, owner: 1, template: 'zh.ChinaCommandCenter', dead: false }]]);
    const staleFrame = { ...(frame() as object), snapshot: { tick: 3000, cur: stale, prev: stale, kindsOf: () => [] }, tick: 3000 } as never;
    shellBus.emit({ kind: 'screen', screen: 'loading', side: 'gla' });
    sub.mapChanged({ id: 'zh.x', timeOfDay: 'afternoon', shadowColor: null, snowy: false, width: 100, height: 100 } as never);
    for (let i = 0; i < 4; i++) sub.update(staleFrame);
    expect(played).toContain('Game_GLA_01');
    expect(played).not.toContain('Game_CHI_01');
  });

  it('a tick that goes backwards is a new game: the program starts over', () => {
    const own = new Map([[1, { id: 1, owner: 1, template: 'zh.AmericaCommandCenter', dead: false }]]);
    const at = (tick: number): never => ({ ...(frame() as object), snapshot: { tick, cur: own, prev: own, kindsOf: () => [] }, tick } as never);
    sub.mapChanged({ id: 'zh.x', timeOfDay: 'afternoon', shadowColor: null, snowy: false, width: 100, height: 100 } as never);
    for (let i = 0; i < 4; i++) sub.update(at(50));
    const first = played.filter((x) => x === 'Game_USA_01').length;
    for (let i = 0; i < 4; i++) sub.update(at(3));
    expect(played.filter((x) => x === 'Game_USA_01').length).toBe(first + 1);
  });

  it('the game starting stops the load music', () => {
    const before = stopped;
    sub.mapChanged({ id: 'zh.x', timeOfDay: 'afternoon', shadowColor: null, snowy: false, width: 100, height: 100 } as never);
    expect(stopped).toBe(before + 1);
  });
});

// "The music is playing, but nothing on screen": the shell program used to start as soon as the data was open, which on a cold load is many seconds before the menu is drawn.
// The page's boot splash holds the music (boot/bootGate.ts) until a real screen is up.
describe('the shell music waits for the screen', () => {
  afterEach(() => { bootGate.holdForTest(false); });

  it('plays nothing while the boot splash is held, and starts the shell program on the first frame after a screen is shown', async () => {
    bootGate.holdForTest(true);
    const heard: string[] = [];
    const music = { play: (t: string) => { heard.push(t); }, stop: () => undefined, onEnded: () => undefined, trackSource: null };
    const held = new MusicSubsystem({ audio: { music } } as never);
    try {
      held.update(frame());
      await settle(); // the music document is read on the first frame; without a hold the shell program starts on the next one
      for (let i = 0; i < 40; i++) held.update(frame(0.1));
      expect(heard).toEqual([]);
      expect(bootGate.held).toBe(true);
      bootGate.shellVisible();
      expect(bootGate.held).toBe(false);
      for (let i = 0; i < 10; i++) held.update(frame(0.1));
      expect(heard).toContain('Game_USA_11');
    } finally { held.dispose(); }
  });
});
