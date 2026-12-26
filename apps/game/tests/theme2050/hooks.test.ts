// WP-4F: the theme hooks in the HTML UI's own views. The App keeps calling StartScreen.show, EndScreen.show and ControlBar.setUi; with a theme set, the main menu and the score screen
// are the theme's (the App's own screens stay hidden), and the bar prints each button's name, the selection's role line and the tooltip's facts. Also two of the shell's own
// screens that act through their buttons: the score screen's ways out, and the options' interface size.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';
import { bookDocs } from '../../src/ui/theme2050/book';

let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => { dom = installFakeDom(); });
afterEach(() => dom.restore());

describe('the start screen hook', () => {
  it('hands show and hide to the theme and keeps its own screen hidden', async () => {
    const { StartScreen } = await import('../../src/ui/startScreen');
    const calls: string[] = [];
    const s = new StartScreen(dom.body as never, { onSkirmish: () => {}, onOpenFolder: () => {} });
    s.themed = { show: (note) => calls.push(`show:${note}`), hide: () => calls.push('hide') };
    s.show('Game data: none', false);
    expect(calls).toEqual(['show:Game data: none']);
    expect((s.root as unknown as FakeElement).hidden).toBe(true);
    s.hide();
    expect(calls).toEqual(['show:Game data: none', 'hide']);
  });

  it('without a theme it shows itself, as before', async () => {
    const { StartScreen } = await import('../../src/ui/startScreen');
    const s = new StartScreen(dom.body as never, { onSkirmish: () => {}, onOpenFolder: () => {} });
    s.show('Open your Zero Hour folder to play.', true);
    expect((s.root as unknown as FakeElement).hidden).toBe(false);
  });
});

describe('the end screen hook', () => {
  it('hands the outcome, the time and the rows to the theme and draws nothing itself', async () => {
    const { EndScreen } = await import('../../src/ui/endScreen');
    const got: unknown[] = [];
    const e = new EndScreen(dom.body as never, { onWatch: () => {}, onSetup: () => {} });
    e.themed = { show: (o, t, rows) => got.push([o, t, rows.length]), hide: () => got.push('hide') };
    const stats = { unitsBuilt: 3, unitsLost: 1, unitsKilled: 2, structuresBuilt: 2, structuresLost: 0, structuresKilled: 1, moneyEarned: 900 };
    e.show('victory', 900, [{ player: 1, name: 'Argent', color: '#2f6de0', stats, winner: true, you: true }]);
    expect(got).toEqual([['victory', 900, 1]]);
    expect((e.root as unknown as FakeElement).hidden).toBe(true);
    expect((e.root as unknown as FakeElement).all('en-title')[0]?.textContent).toBe('');
  });
});

describe('the control bar hooks', () => {
  const book = (): CameoBook => new CameoBook(bookDocs(
    { commands: [{ id: 'u2050.Cmd_TrainSabre', action: 'unitBuild', object: 'u2050.Sabre', upgrade: null }], objects: [{ id: 'u2050.Sabre', label: 'Sabre' }], upgrades: [] },
    { schema: 'gen.strings/0', language: 'en', strings: [{ key: 'u2050.cmd_trainsabre.label', value: 'Sabre' }, { key: 'u2050.sabre.role', value: 'Main battle tank' }] },
    { 'u2050.Sabre': 'argent/sabre' },
  ));
  const images = { canvas: () => new (dom.body.constructor as new (t: string) => FakeElement)('canvas') };
  const ui = {
    inspect: [{ health: 900, maxHealth: 900, construction: 100, boxes: 0, passengers: [], rally: null, disabled: [] }],
    buttons: [{ slot: 1, command: 'u2050.Cmd_TrainSabre', action: 'unitBuild', state: 'active', object: 'u2050.Sabre', upgrade: null, cost: 900, timeSec: 10 }],
    queues: [], selection: [7],
  };

  it('prints each button\'s name on its tile and the role under a single selection\'s name, only when the theme asks', async () => {
    const { ControlBar } = await import('../../src/ui/controlBar');
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {} });
    bar.setArt(book(), images as never, (r) => r);
    bar.setUi(ui as never, { count: 1, template: 'u2050.Sabre', name: 'Sabre', breakdown: [['Sabre', 1]] });
    const root = bar.root as unknown as FakeElement;
    expect(root.all('cb-btn-name')).toEqual([]);
    expect(root.all('cb-role')).toEqual([]);
    bar.showNames = true;
    bar.subtitleOf = (t) => (t === 'u2050.Sabre' ? 'Main battle tank' : null);
    bar.setUi(ui as never, { count: 1, template: 'u2050.Sabre', name: 'Sabre', breakdown: [['Sabre', 1]] });
    expect(root.all('cb-btn-name').map((e) => e.textContent)).toEqual(['Sabre']);
    expect(root.all('cb-role').map((e) => e.textContent)).toEqual(['Main battle tank']);
  });

  it('an airfield prints its aircraft count and who waits for a pad (2050 ten-aircraft rule)', async () => {
    const { ControlBar } = await import('../../src/ui/controlBar');
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {} });
    bar.setArt(book(), images as never, (r) => r);
    const airfield = {
      ...ui,
      inspect: [{ health: 900, maxHealth: 900, construction: 100, boxes: 0, passengers: [], rally: null, disabled: [], parking: { assigned: 10, capacity: 10, pads: 4, occupied: 4, waitingService: 2, waitingPark: 4 } }],
    };
    bar.setUi(airfield as never, { count: 1, template: 'u2050.FlightDeck', name: 'Flight Deck', breakdown: [['Flight Deck', 1]] });
    const root = bar.root as unknown as FakeElement;
    const lines = root.all('cb-line').map((e) => e.textContent);
    expect(lines).toContain('Aircraft 10 / 10 · pads 4 / 4');
    expect(lines).toContain('Waiting for a pad: 6 (2 for service)');

    const old = { ...ui, inspect: [{ ...ui.inspect[0], parking: { assigned: 6, capacity: null, pads: 4, occupied: 4, waitingService: 0, waitingPark: 2 } }] };
    bar.setUi(old as never, { count: 1, template: 'u2050.Airstrip', name: 'Airstrip', breakdown: [['Airstrip', 1]] });
    const plain = root.all('cb-line').map((e) => e.textContent);
    expect(plain).toContain('Aircraft 6 · pads 4 / 4');
    expect(plain).toContain('Waiting for a pad: 2');
  });

  it('a selected waiting aircraft prints its class and place in its field\'s line', async () => {
    const { ControlBar } = await import('../../src/ui/controlBar');
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {} });
    bar.setArt(book(), images as never, (r) => r);
    const root = bar.root as unknown as FakeElement;
    const select = (waiting?: { state: 'service' | 'park'; position: number; total: number }): string[] => {
      const inspect = waiting === undefined ? ui.inspect[0] : { ...ui.inspect[0], waiting };
      bar.setUi({ ...ui, inspect: [inspect] } as never, { count: 1, template: 'u2050.Shade', name: 'Shade', breakdown: [['Shade', 1]] });
      return root.all('cb-line').map((e) => e.textContent);
    };
    expect(select({ state: 'service', position: 2, total: 6 })).toContain('Waiting for repair or rearm · 2 of 6 in line');
    expect(select({ state: 'park', position: 1, total: 3 })).toContain('Waiting for a pad · 1 of 3 in line');
    expect(select()).not.toContain('Waiting for a pad · 1 of 3 in line'); // a parked aircraft has no line status
  });

  it('adds the role and what a button is strong and weak against to its tooltip, only when the theme gives them', async () => {
    const { ControlBar } = await import('../../src/ui/controlBar');
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {} });
    bar.setArt(book(), images as never, (r) => r);
    const root = bar.root as unknown as FakeElement;
    const hover = (): void => { for (const fn of root.all('cb-btn')[0]?.listeners.get('mouseenter') ?? []) fn({}); };
    bar.setUi(ui as never, { count: 1, template: 'u2050.Sabre', name: 'Sabre', breakdown: [['Sabre', 1]] });
    hover();
    expect(root.all('cb-tip-label').map((e) => e.textContent)).toEqual(['Sabre']);
    expect(root.all('cb-tip-role')).toEqual([]);
    expect(root.all('cb-tip-dl')).toEqual([]);
    bar.tipFacts = (c) => (c.command === 'u2050.Cmd_TrainSabre' ? { role: 'Main battle tank', strong: 'Tanks', weak: null } : null);
    bar.setUi(ui as never, { count: 1, template: 'u2050.Sabre', name: 'Sabre', breakdown: [['Sabre', 1]] });
    hover();
    expect(root.all('cb-tip-role').map((e) => e.textContent)).toEqual(['Main battle tank']);
    // a missing line is left out, not printed empty
    expect(root.all('cb-tip-dl').map((e) => e.textContent)).toEqual(['Strong vsTanks']);
  });

  it('names what a locked button is missing in its tooltip, and lists only the unmet ones', async () => {
    const { ControlBar } = await import('../../src/ui/controlBar');
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {} });
    const names: Record<string, string> = { 'u2050.Science_Vigil': 'Vigil', 'u2050.OpsCenter': 'Ops Center' };
    bar.setArt(book(), images as never, (r) => names[r] ?? r);
    const root = bar.root as unknown as FakeElement;
    const hover = (): void => { for (const fn of root.all('cb-btn')[0]?.listeners.get('mouseenter') ?? []) fn({}); };
    const locked = (missing: unknown): unknown => ({ ...ui, buttons: [{ ...ui.buttons[0], state: 'restricted', reason: 'prerequisites', missing }] });
    const sel = { count: 1, template: 'u2050.Sabre', name: 'Sabre', breakdown: [['Sabre', 1]] as [string, number][] };
    bar.setUi(locked([{ kind: 'science', id: 'u2050.Science_Vigil', rank: 1 }, { kind: 'objects', ids: ['u2050.OpsCenter'] }]) as never, sel);
    hover();
    expect(root.all('cb-tip-why').map((e) => e.textContent)).toEqual(['Requires Vigil promotion (Rank 1) · Ops Center']);
    bar.setUi(locked([{ kind: 'science', id: 'u2050.Science_Vigil', rank: 1 }]) as never, sel);
    hover();
    expect(root.all('cb-tip-why').map((e) => e.textContent)).toEqual(['Requires Vigil promotion (Rank 1)']);
    bar.setUi(locked(undefined) as never, sel);
    hover();
    expect(root.all('cb-tip-why').map((e) => e.textContent)).toEqual(['A required building or upgrade is missing']);
  });

  it('draws no role line for a group (only one unit has one role)', async () => {
    const { ControlBar } = await import('../../src/ui/controlBar');
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {} });
    bar.setArt(book(), images as never, (r) => r);
    bar.subtitleOf = () => 'Main battle tank';
    bar.setUi(ui as never, { count: 3, template: 'u2050.Sabre', name: 'Sabre', breakdown: [['Sabre', 3]] });
    expect((bar.root as unknown as FakeElement).all('cb-role')).toEqual([]);
  });

  it('Kiln: the heat block under the health, its tier dividers, the overheat with the cool-down mark, Coolant, and the group\'s overheat count', async () => {
    const { ControlBar } = await import('../../src/ui/controlBar');
    const { heatReadout } = await import('@threat-command/client/ui/heatModel');
    const kiln = { tiers: [0.25, 0.5, 0.75], bonus: [10, 20, 30], resume: 0.5, burn: 10, coolantFactor: 0.5 };
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {} });
    bar.setArt(book(), images as never, (r) => r);
    bar.setUi(ui as never, { count: 1, template: 'u2050.Sabre', name: 'Ram', breakdown: [['Ram', 1]] });
    const root = bar.root as unknown as FakeElement;
    const block = (): FakeElement => root.all('cb-heat')[0] as FakeElement;
    const text = (cls: string): string | null => (root.all(cls)[0] as FakeElement).textContent;
    // nothing until a heat unit is selected
    expect(block().hidden).toBe(true);

    bar.setHeat(heatReadout({ fill: 0.64, over: false }, kiln, { coolant: false }), null);
    expect(block().hidden).toBe(false);
    expect(block().dataset.tone).toBe('hot');
    expect([text('cb-heat-label'), text('cb-heat-value'), text('cb-heat-note')]).toEqual(['Heat', '64%', '+20% damage']);
    expect((root.all('cb-heat-fill')[0] as FakeElement).style.width).toBe('64%');
    expect(root.all('cb-heat-tick').map((t) => t.style.left)).toEqual(['25%', '50%', '75%']);
    expect((root.all('cb-heat-resume')[0] as FakeElement).hidden).toBe(true);
    expect((root.all('cb-heat-tag')[0] as FakeElement).hidden).toBe(true);

    bar.setHeat(heatReadout({ fill: 0.9, over: true }, kiln, { coolant: true }), null);
    expect(block().dataset.tone).toBe('over');
    expect([text('cb-heat-value'), text('cb-heat-note')]).toEqual(['Overheated', 'Burning until 50%']);
    const resume = root.all('cb-heat-resume')[0] as FakeElement;
    expect([resume.hidden, resume.style.left]).toEqual([false, '50%']);
    expect((root.all('cb-heat-tag')[0] as FakeElement).hidden).toBe(false);
    expect(text('cb-heat-tag')).toBe('Coolant');

    // a group: no block, one line counting the overheated
    bar.setHeat(null, '2 of 5 overheated');
    expect(block().hidden).toBe(true);
    const group = root.all('cb-heat-group')[0] as FakeElement;
    expect([group.hidden, group.textContent]).toEqual([false, '2 of 5 overheated']);
    bar.setHeat(null, null);
    expect(group.hidden).toBe(true);
  });

  it('Argent: the Mesh line under the selection, lit when the Mesh reaches it', async () => {
    const { ControlBar } = await import('../../src/ui/controlBar');
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {} });
    bar.setArt(book(), images as never, (r) => r);
    const root = bar.root as unknown as FakeElement;
    bar.setUi(ui as never, { count: 1, template: 'u2050.Sabre', name: 'Sabre', breakdown: [['Sabre', 1]] });
    expect(root.all('cb-mesh')).toEqual([]);
    bar.setUi(ui as never, { count: 1, template: 'u2050.Sabre', name: 'Sabre', breakdown: [['Sabre', 1]], mesh: { text: 'In the Mesh: +25% range', on: true } });
    expect(root.all('cb-mesh').map((e) => [e.textContent, e.className.includes(' on')])).toEqual([['In the Mesh: +25% range', true]]);
    bar.setUi(ui as never, { count: 1, template: 'u2050.Sabre', name: 'Sabre', breakdown: [['Sabre', 1]], mesh: { text: 'Outside the Mesh', on: false } });
    expect(root.all('cb-mesh').map((e) => [e.textContent, e.className.includes(' on')])).toEqual([['Outside the Mesh', false]]);
  });
});

describe('the shell\'s own screens', () => {
  const act = (root: FakeElement, name: string): void => { const b = root.querySelector(`[data-act="${name}"]`); expect(b).not.toBeNull(); b?.fire('click'); };

  it('the score screen goes back to the setup, plays again, or goes to the main menu', async () => {
    const { ScoreScreen } = await import('../../src/ui/theme2050/screens/score');
    const log: string[] = [];
    const s = new ScoreScreen({ menu: () => log.push('menu'), setup: () => log.push('setup'), again: () => log.push('again'), watch: () => log.push('watch') });
    const root = s.el as unknown as FakeElement;
    act(root, 'score-setup');
    act(root, 'score-again');
    act(root, 'score-menu');
    expect(log).toEqual(['setup', 'again', 'menu']);
  });

  it('options keep the interface size until Accept: Cancel drops it, Defaults puts back 100%', async () => {
    const { OptionsScreen } = await import('../../src/ui/theme2050/screens/options');
    let size = 1;
    const sizes: number[] = [];
    const ports = {
      audio: { setVolume: () => {}, getVolume: () => 0.5 },
      look: { setLod: () => {}, getLod: () => ({ id: 'high' }) },
      camera: { getWasd: () => false, setWasd: () => {} },
      options: { get: () => ({ scroll: 50, gamma: 50, retaliation: true, doubleClickGuard: false, res: '' }), apply: () => {}, setResolution: () => {} },
    };
    const o = new OptionsScreen(ports as never, { get: () => size, set: (v) => { size = v; sizes.push(v); } });
    const root = o.el as unknown as FakeElement;
    const pick = (v: string): void => { root.querySelectorAll('[data-opt="uiscale"]').find((b) => b.attrs.get('data-value') === v)?.fire('click'); };
    o.open(false, () => {});
    pick('1.3');
    act(root, 'options-cancel');
    expect(sizes).toEqual([]);
    o.open(false, () => {});
    pick('1.15');
    act(root, 'options-accept');
    expect(sizes).toEqual([1.15]);
    o.open(false, () => {});
    act(root, 'options-defaults');
    act(root, 'options-accept');
    expect(sizes).toEqual([1.15, 1]);
  });
});

describe('the options screen\'s Mods row (docs/plans/mod-app.md 5.2)', () => {
  const ports = (mods: unknown) => ({
    audio: { setVolume: () => {}, getVolume: () => 0.5 },
    look: { setLod: () => {}, getLod: () => ({ id: 'high' }) },
    camera: { getWasd: () => false, setWasd: () => {} },
    options: { get: () => ({ scroll: 50, gamma: 50, retaliation: true, doubleClickGuard: false, res: '' }), apply: () => {}, setResolution: () => {} },
    mods,
  });
  const status = { game: '2050', off: false, mod: null as string | null, changes: 0, restartNeeded: false, problem: null as string | null };

  it('Mod Units opens the mod app at once (before Accept), and the status line follows the mod, including a refused live change', async () => {
    const { OptionsScreen } = await import('../../src/ui/theme2050/screens/options');
    let opened = 0;
    let now = { ...status };
    let notify: () => void = () => {};
    const o = new OptionsScreen(ports({ open: () => { opened++; }, label: () => 'x', status: () => now, onChange: (l: () => void) => { notify = l; return () => {}; } }) as never, { get: () => 1, set: () => {} });
    const root = o.el as unknown as FakeElement;
    const line = () => root.all('sh-options__mods-status')[0]!.textContent;
    o.open(false, () => {});
    expect(line()).toBe('Playing Vanilla 2050');
    expect(root.querySelector('[data-act="options-mods"]')!.textContent).toBe('Mod Units');
    root.querySelector('[data-act="options-mods"]')!.fire('click');
    expect(opened).toBe(1);
    expect(o.isOpen).toBe(true); // it does not close the screen or wait for Accept
    now = { ...status, mod: 'Cheap Bisons', changes: 2 };
    notify();
    expect(line()).toBe('Mod: Cheap Bisons · 2 changes');
    now = { ...now, restartNeeded: true };
    notify();
    expect(line()).toBe('Mod: Cheap Bisons · 2 changes · restart needed');
  });

  it('a build with no mods port shows the row with no status and a button that does nothing', async () => {
    const { OptionsScreen } = await import('../../src/ui/theme2050/screens/options');
    const o = new OptionsScreen(ports(undefined) as never, { get: () => 1, set: () => {} });
    const root = o.el as unknown as FakeElement;
    o.open(false, () => {});
    expect(root.all('sh-options__mods-status')[0]!.textContent).toBe('');
    expect(() => root.querySelector('[data-act="options-mods"]')!.fire('click')).not.toThrow();
  });
});

describe('the in-game bar\'s economy plate (solar.io, 2026-10-21: "The green power bar is above the hud too")', () => {
  /** The HTML control bar's plates as the 2050 bar has them: radar (with the power column), selection, commands. */
  const barOf = (): FakeElement => {
    const make = (tag: string, cls: string, ...kids: FakeElement[]): FakeElement => { const e = document.createElement(tag) as unknown as FakeElement; e.className = cls; e.append(...kids); return e; };
    return make('footer', 'controlbar', make('div', 'cb-left', make('div', 'cb-power'), make('div', 'cb-radar')), make('div', 'cb-mid'), make('div', 'cb-right'));
  };
  const hooks = { inGame: () => true, escape: () => false, openMenu: () => {}, blocksKeys: () => false, groups: () => [], recallGroup: () => {}, groupArt: () => null };
  const g = globalThis as unknown as { window?: unknown };
  let before: unknown;
  beforeEach(() => { before = g.window; g.window = { addEventListener: () => {}, removeEventListener: () => {} }; });
  afterEach(() => { g.window = before; });

  it('puts the cash and the power in the bar, between the selection and the commands, and nothing over the battlefield', async () => {
    const { Hud2050View } = await import('../../src/ui/theme2050/hud');
    const bar = barOf();
    const field = document.createElement('div') as unknown as FakeElement;
    const view = new Hud2050View(bar as never, field as never, () => false, hooks);
    expect(bar.children.map((c) => c.className)).toEqual(['cb-left', 'cb-mid', 'sh-econ', 'cb-right']);
    expect(view.readouts).toBe(bar.children[2]);
    expect(field.all('sh-econ')).toEqual([]);
    expect(field.all('sh-ro')).toEqual([]);
  });

  it('shows the power once: the column beside the radar goes', async () => {
    const { Hud2050View } = await import('../../src/ui/theme2050/hud');
    const bar = barOf();
    new Hud2050View(bar as never, document.createElement('div') as never, () => false, hooks);
    expect(bar.querySelector('.cb-power')?.hidden).toBe(true);
    expect(bar.all('sh-ro__bar')).toHaveLength(1);
  });

  it('a bar without a command plate still gets the plate, at its end', async () => {
    const { mountEconomy } = await import('../../src/ui/theme2050/hud');
    const bar = document.createElement('footer') as unknown as FakeElement;
    const plate = document.createElement('div') as unknown as FakeElement;
    mountEconomy(bar as never, plate as never);
    expect(bar.children).toEqual([plate]);
  });
});
