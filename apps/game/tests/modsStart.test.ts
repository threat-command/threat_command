// The game half of the mod app (docs/plans/mod-app.md WP-D, AC3, AC5, AC7): the start stack through the page's sim host on the committed 2050 pack, the pack-mismatch refusal,
// what `readMods` makes of each saved state, the save channel (shown, never applied to a running game), the refuse dialog and the options screens' words. Expected values are hard-coded literals.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OverlayV1 } from '@threat-command/packs';
import { compile, decodeFolder } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { emptyModState } from '../../../packages/client/src/mods/modState';
import type { ModState } from '../../../packages/client/src/mods/modState';
import type { ModStore } from '../../../packages/client/src/mods/store';
import { U2050_PACK, blank, stateWith, withPatches } from '../../../packages/client/tests/mods/helpers';
import { bundledRulesFiles, nativeRulesSource } from '../src/games/native2050';
import { nativeSlots } from '../src/games/nativeSlots';
import { UrlMapPackSource } from '../src/games/placeholder2050';
import { layoutForShell } from '../src/ui/wnd/loader';
import { MODS_CHANNEL, firstIssues, isModded, isOverlayRefusal, listenForMods, modsOff, modsSavedNotice, readMods, refuseText, showRefuseDialog, statusOf } from '../src/modsRuntime';
import { modsLabel, modsLine, noMods } from '../src/modsStatus';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';
import { OPTIONS_LAYOUT_PATCH } from '@threat-command/client/ui/shellModel';
import { FakeElement, installFakeDom } from './theme2050/fakeDom';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const game = contentSetOf(JSON.parse(readFileSync(join(ROOT, 'content/games/2050.json'), 'utf8')) as Record<string, unknown>);
const rosterFile = JSON.parse(readFileSync(join(ROOT, 'content/rosters/u2050-skirmish.json'), 'utf8')) as { objects: string[]; upgrades: string[] };

const diskFetch = async (url: string) => {
  const path = url.replace(/\?.*$/, '').replace(/^\/@fs/, '');
  try {
    const buf = await (await import('node:fs/promises')).readFile(path.startsWith(ROOT) ? path : join(ROOT, path.replace(/^\//, '')));
    return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  } catch { return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }; }
};

const BISON_COST = (o: Partial<{ money: number }>): OverlayV1['patches'] => [{ op: 'set', kind: 'objects', entry: 'u2050.Bison', path: 'cost.money', value: o.money ?? 1000 }];

/** A store holding `state` (or throwing / unavailable), the way `readMods` meets it. */
function fakeStore(state: ModState | null, o: { available?: boolean; throws?: string } = {}): ModStore {
  return {
    kind: 'browser',
    available: async () => o.available ?? true,
    load: async () => { if (o.throws !== undefined) throw new Error(o.throws); return state; },
    save: async () => { throw new Error('the game never saves'); },
  };
}

describe('readMods: what a game starts with (3.6)', () => {
  it('no saved mods, a Vanilla state, and a store this browser cannot open are the empty stack', async () => {
    const empty = { ok: true, stack: [], label: null, changes: 0 };
    expect(await readMods(fakeStore(null), '2050', U2050_PACK)).toMatchObject(empty);
    expect(await readMods(fakeStore({ ...emptyModState('2050'), rev: 3 }), '2050', U2050_PACK)).toMatchObject({ ...empty, rev: 3 });
    expect(await readMods(fakeStore(stateWith(blank(U2050_PACK)), { available: false }), '2050', U2050_PACK)).toMatchObject(empty);
  });

  it('the active profile is the stack of one overlay, with its label and its patch count', async () => {
    const mod = { ...withPatches([...BISON_COST({}), { op: 'set', kind: 'objects', entry: 'u2050.Bison', path: 'vision.range', value: 250 }], U2050_PACK, 'cheap-bisons'), label: 'Cheap Bisons' };
    const state = stateWith(mod, '2050');
    state.rev = 5;
        const r = await readMods(fakeStore(state), '2050', U2050_PACK);
    expect(r).toEqual({ ok: true, stack: [mod], label: 'Cheap Bisons', changes: 2, rev: 5 });
  });

  it('a profile made for the other game is refused with the reason (AC7), an active that names no profile and an unreadable store too', async () => {
    const zh = { ...withPatches([], 'zh-rules', 'zh-mod'), label: 'ZH mod' };
    const wrongGame = await readMods(fakeStore(stateWith(zh, '2050')), '2050', U2050_PACK);
    expect(wrongGame).toMatchObject({ ok: false, label: 'ZH mod', message: 'the mod "ZH mod" is made for zh-rules, this game plays u2050-rules' });
    const missing = { ...stateWith(blank(U2050_PACK), '2050'), active: 'gone' };
    expect(await readMods(fakeStore(missing), '2050', U2050_PACK)).toMatchObject({ ok: false, label: 'gone', message: 'the active mod "gone" is not among the saved profiles' });
    expect(await readMods(fakeStore(null, { throws: 'the mods saved in this browser for 2050 cannot be read: bad json' }), '2050', U2050_PACK))
      .toMatchObject({ ok: false, label: null, message: 'the mods saved in this browser for 2050 cannot be read: bad json' });
  });

  it('?mods=off is read from the query and nothing else', () => {
    expect(modsOff('?game=2050&mods=off')).toBe(true);
    expect(modsOff('?mods=on')).toBe(false);
    expect(modsOff('?game=2050')).toBe(false);
    expect(modsOff('')).toBe(false);
  });
});

describe('a game started with the mod, through the page\'s sim host (AC3, AC5, AC7)', () => {
  let input: Awaited<ReturnType<typeof compile>>;
  beforeAll(async () => {
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    input = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
  });

  /** The setup `beginRulesSkirmishOn` sends (seed 64, the roster of the manifest), with `extra` (overlays, rulesPack) as `App.withMods` adds them. */
  async function start(extra: Partial<Extract<SimSetup, { kind: 'rules' }>>, ticks = 0) {
    const files = await nativeRulesSource(game.label, game.layout, new UrlMapPackSource(bundledRulesFiles(), diskFetch)).buildRules();
    const messages: FromSim[] = [];
    const host = new SimHost({ now: () => 0 }, (m) => { messages.push(m); });
    const slots = nativeSlots(2, 'u2050.FactionArgent', 'u2050.FactionKiln');
    const setup: SimSetup = {
      kind: 'rules', seed: 64, files, spawns: [], map: input.mapInput(), roster: { objects: rosterFile.objects, upgrades: rosterFile.upgrades },
      skirmish: {
        faction: slots[0]!.faction, start: 1, opponent: { kind: 'none' }, startingCash: 10000, autopilot: 'normal',
        slots: slots.map((s) => (s.human ? { kind: 'human' as const, difficulty: null, faction: s.faction, color: s.color, start: s.start } : { kind: 'ai' as const, difficulty: 'normal' as const, faction: s.faction, color: s.color, start: s.start })),
      },
      ...extra,
    };
    host.handle({ t: 'init', setup });
    for (let i = 0; i < ticks; i++) host.stepOnce();
    const ready = messages.find((m): m is Extract<FromSim, { t: 'ready' }> => m.t === 'ready');
    const error = messages.find((m): m is Extract<FromSim, { t: 'error' }> => m.t === 'error');
    return { host, ready, error, hash: host.currentWorld?.hash() ?? null, cost: host.currentWorld?.content.template('u2050.Bison')?.cost.money ?? null };
  }

  it('an active mod (Bison cost 1000) is in the compiled content; stock is 1035; the stack of readMods is what the start takes (AC3)', async () => {
    const read = await readMods(fakeStore(stateWith({ ...withPatches(BISON_COST({}), U2050_PACK, 'cheap-bisons'), label: 'Cheap Bisons' }, '2050')), '2050', U2050_PACK);
    if (!read.ok) throw new Error(read.message);
    const stock = await start({ rulesPack: U2050_PACK });
    const modded = await start({ rulesPack: U2050_PACK, overlays: read.stack });
    expect(stock.cost).toBe(1035);
    expect(modded.cost).toBe(1000);
    expect(modded.ready?.contentHash).not.toBe(stock.ready?.contentHash);
    expect(modded.error).toBeUndefined();
  }, 60_000);

  it('solar.io Q4: a mod edit saved while a game runs leaves that game alone (cost and world hash unchanged, the notice says next game) and the next start plays it', async () => {
    let saved = stateWith({ ...withPatches(BISON_COST({ money: 1000 }), U2050_PACK, 'cheap-bisons'), label: 'Cheap Bisons' }, '2050');
    const store: ModStore = { kind: 'browser', available: async () => true, load: async () => saved, save: async () => { throw new Error('the game never saves'); } };
    const first = await readMods(store, '2050', U2050_PACK);
    if (!first.ok) throw new Error(first.message);
    const running = await start({ rulesPack: U2050_PACK, overlays: first.stack }, 5);
    expect(running.cost).toBe(1000);
    // the mod app saves a new cost and posts on the channel: the game hears it, re-reads, and tells the player
    saved = stateWith({ ...withPatches(BISON_COST({ money: 900 }), U2050_PACK, 'cheap-bisons'), label: 'Cheap Bisons' }, '2050');
    const second = await readMods(store, '2050', U2050_PACK);
    if (!second.ok) throw new Error(second.message);
    expect(modsSavedNotice(second, first.stack)).toBe('Mod saved. It applies from the next game.');
    for (let i = 0; i < 5; i++) running.host.stepOnce();
    expect(running.host.currentWorld?.content.template('u2050.Bison')?.cost.money).toBe(1000);
    // a fresh run with the first mod, stepped as far as the running one, has the very world hash: the edit changed nothing
    const control = await start({ rulesPack: U2050_PACK, overlays: first.stack }, 10);
    expect(running.host.currentWorld?.hash()).toBe(control.hash);
    // the next game start reads the saved mod
    const next = await start({ rulesPack: U2050_PACK, overlays: second.stack });
    expect(next.cost).toBe(900);
  }, 120_000);

  it('an empty mod (Reset all) and Vanilla start the very world a game with no overlays starts: same content hash, same world hash at tick 300 (AC5)', async () => {
    const plain = await start({ rulesPack: U2050_PACK }, 300);
    const vanilla = await start({ rulesPack: U2050_PACK, overlays: [] }, 300);
    const emptyRead = await readMods(fakeStore(stateWith(blank(U2050_PACK, 'emptied'), '2050')), '2050', U2050_PACK);
    if (!emptyRead.ok) throw new Error(emptyRead.message);
    expect(emptyRead.changes).toBe(0);
    expect(emptyRead.stack).toHaveLength(1);
    const emptied = await start({ rulesPack: U2050_PACK, overlays: emptyRead.stack }, 300);
    expect(plain.hash).not.toBeNull();
    expect(vanilla.ready?.contentHash).toBe(plain.ready?.contentHash);
    expect(emptied.ready?.contentHash).toBe(plain.ready?.contentHash);
    expect(vanilla.hash).toBe(plain.hash);
    expect(emptied.hash).toBe(plain.hash);
    expect(emptied.cost).toBe(1035);
  }, 120_000);

  it('an overlay made for Zero Hour is refused on the 2050 pack with pack-mismatch, and the game does not start (AC7)', async () => {
    const zh = withPatches([], 'zh-rules', 'zh-mod');
    const r = await start({ rulesPack: U2050_PACK, overlays: [zh] });
    expect(r.ready).toBeUndefined();
    expect(r.error?.message).toMatch(/^the overlays do not apply:/);
    expect(r.error?.message).toContain('pack-mismatch');
    expect(r.error?.message).toContain('the overlay is made for zh-rules, this game plays u2050-rules');
  }, 60_000);

  it('and a game that names no pack checks nothing (the tuning panel\'s restart, scenarios)', async () => {
    const r = await start({ overlays: [withPatches([], 'zh-rules', 'zh-mod')] });
    expect(r.error).toBeUndefined();
    expect(r.ready).toBeDefined();
  }, 60_000);

  it('the dialog\'s text comes from the first issues of the sim\'s refusal', () => {
    expect(isOverlayRefusal(new Error('the overlays do not apply:\nerror unknown-entry u2050.Gone: nothing\nerror unknown-field x'))).toBe(true);
    expect(isOverlayRefusal(new Error('something else'))).toBe(false);
    expect(firstIssues('the overlays do not apply:\nA\nB\nC\nD')).toBe('A; B; and 2 more');
    expect(firstIssues('the overlays do not apply:\nonly one')).toBe('only one');
    expect(refuseText('Cheap Bisons', 'A; B')).toBe('Your mod "Cheap Bisons" no longer applies: A; B');
    expect(refuseText(null, 'x')).toBe('Your mod no longer applies: x');
  });
});

describe('the save channel (3.6)', () => {
  const fakeChannel = () => {
    const ch = { onmessage: null as ((e: { data: unknown }) => void) | null, closed: false, close() { this.closed = true; } };
    return { ch, post: (data: unknown) => ch.onmessage?.({ data }) };
  };

  it('hears only this game\'s saves and only newer revisions, and stops when told', () => {
    const { ch, post } = fakeChannel();
    const heard: number[] = [];
    const stop = listenForMods('2050', (rev) => heard.push(rev), () => ch);
    post({ game: '2050', rev: 4 });
    post({ game: 'zh', rev: 5 });
    post({ game: '2050', rev: 4 });
    post({ game: '2050', rev: 3 });
    post({ game: '2050', rev: 'x' });
    post(null);
    post({ game: '2050', rev: 6 });
    expect(heard).toEqual([4, 6]);
    stop();
    expect(ch.closed).toBe(true);
    post({ game: '2050', rev: 9 });
    expect(heard).toEqual([4, 6]);
  });

  it('the channel is named gen.mods and a browser without BroadcastChannel just does nothing', () => {
    expect(MODS_CHANNEL).toBe('gen.mods');
    expect(listenForMods('zh', () => { throw new Error('never'); }, () => null)()).toBeUndefined();
  });

  it('the notice after a save while a game runs: nothing when the saved mod is what the game plays, the next-game text when it differs, the reason when it is broken', () => {
    const mod = withPatches(BISON_COST({}), U2050_PACK, 'cheap-bisons');
    const ok = (stack: OverlayV1[]) => ({ ok: true as const, stack, label: 'Cheap Bisons', changes: 1, rev: 2 });
    expect(modsSavedNotice(ok([mod]), [mod])).toBeNull();
    expect(modsSavedNotice(ok([withPatches(BISON_COST({ money: 900 }), U2050_PACK, 'cheap-bisons')]), [mod])).toBe('Mod saved. It applies from the next game.');
    expect(modsSavedNotice({ ok: false, label: 'Old', message: 'gone', rev: 3 }, [mod])).toBe('Mod saved, but it does not apply: gone');
  });
});

describe('what the options screens say', () => {
  it('Zero Hour\'s tooltip: Vanilla, the mod with its change count, off, and a problem', () => {
    const base = noMods('Zero Hour');
    expect(modsLabel(base)).toBe('Vanilla');
    expect(modsLabel({ ...base, mod: 'Cheap tanks', changes: 12 })).toBe('Mod: Cheap tanks, 12 changes');
    expect(modsLabel({ ...base, mod: 'Cheap tanks', changes: 1, restartNeeded: true })).toBe('Mod: Cheap tanks, 1 change, restart needed');
    expect(modsLabel({ ...base, off: true })).toBe('Mods are off (?mods=off)');
    expect(modsLabel({ ...base, mod: 'x', problem: 'it is made for zh-rules' })).toBe('Mod problem: it is made for zh-rules');
  });

  it('2050\'s status line', () => {
    const base = noMods('2050');
    expect(modsLine(base)).toBe('Playing Vanilla 2050');
    expect(modsLine({ ...base, mod: 'Cheap Bisons', changes: 2 })).toBe('Mod: Cheap Bisons · 2 changes');
    expect(modsLine({ ...base, mod: 'Cheap Bisons', changes: 2, restartNeeded: true })).toBe('Mod: Cheap Bisons · 2 changes · restart needed');
    expect(modsLine({ ...base, off: true })).toBe('Mods are off for this page (?mods=off)');
  });

  it('statusOf follows the last read: none reads as Vanilla, ?mods=off wins, a refused read carries its reason, the restart flag shows only on a mod', () => {
    expect(statusOf(null, '2050', false, false)).toEqual(noMods('2050'));
    const ok = { ok: true as const, stack: [], label: 'Cheap Bisons', changes: 2, rev: 1 };
    expect(statusOf(ok, '2050', false, true)).toEqual({ game: '2050', off: false, mod: 'Cheap Bisons', changes: 2, restartNeeded: true, problem: null });
    expect(statusOf(ok, '2050', true, true)).toEqual({ game: '2050', off: true, mod: null, changes: 0, restartNeeded: false, problem: null });
    expect(statusOf({ ok: false, label: 'Old', message: 'gone', rev: 1 }, '2050', false, true)).toEqual({ game: '2050', off: false, mod: 'Old', changes: 0, restartNeeded: false, problem: 'gone' });
  });
});

describe('the refuse dialog (3.6): Start Vanilla or Open mod app', () => {
  it('shows the text, resolves with the button pressed and removes itself', async () => {
    const dom = installFakeDom();
    try {
      for (const [act, want] of [['mods-vanilla', 'vanilla'], ['mods-open', 'open']] as const) {
        const parent = document.createElement('div') as unknown as FakeElement;
        const choice = showRefuseDialog(parent as unknown as HTMLElement, { label: 'Cheap Bisons', message: 'unknown-entry u2050.Gone' });
        expect(parent.children).toHaveLength(1);
        expect(parent.textContent).toContain('Your mod "Cheap Bisons" no longer applies: unknown-entry u2050.Gone');
        expect(parent.children[0]!.attrs.get('role')).toBe('alertdialog');
        const buttons = parent.querySelectorAll('button');
        expect(buttons.map((b) => b.dataset.act)).toEqual(['mods-open', 'mods-vanilla']);
        expect(buttons.map((b) => b.textContent)).toEqual(['Open mod app', 'Start Vanilla']);
        buttons.find((b) => b.dataset.act === act)!.fire('click');
        expect(await choice).toBe(want);
        expect(parent.children).toHaveLength(0);
      }
    } finally { dom.restore(); }
  });
});

describe('the options menu layout, as the shell loads it (MOD-D3)', () => {
  it('applies the window patch to a copy: the skin document the data port caches keeps its hidden button', () => {
    const w = (name: string, status: string[], rect: [number, number, number, number]) => ({ name, parent: null, role: null, gadget: 'pushButton', mouseTrack: false, status, rect, label: null, tooltip: null, tooltipDelayMs: null, font: null, textColors: null, draw: { enabled: [], disabled: [], hilite: [] }, data: null, headerTemplate: null });
    const doc = { schema: 'gen.ui-layout/0', id: 'optionsmenu', creationRes: [800, 600], windows: [w('OptionsMenu.wnd:ButtonKeyboardOptions', ['enabled', 'hidden', 'image'], [747, 127, 176, 40])] } as never;
    const shown = layoutForShell('optionsmenu', doc) as { windows: { status: string[]; rect: number[] }[] };
    expect(shown.windows[0]!.status).toEqual(['enabled', 'image']);
    expect(shown.windows[0]!.rect).toEqual([312, 444, 159, 32]);
    expect((doc as { windows: { status: string[] }[] }).windows[0]!.status).toEqual(['enabled', 'hidden', 'image']);
    expect(layoutForShell('mainmenu', doc)).toBe(doc);
    expect(Object.keys(OPTIONS_LAYOUT_PATCH)).toHaveLength(1);
  });
});

describe('isModded', () => {
  const patched = { patches: [{}] } as unknown as OverlayV1;
  const empty = { patches: [] } as unknown as OverlayV1;
  it('is a start stack with a patch, or a logged live change with one; a mod with no changes is not', () => {
    expect(isModded([])).toBe(false);
    expect(isModded([empty])).toBe(false);
    expect(isModded([empty, patched])).toBe(true);
    expect(isModded([], [{ command: { type: 'move' } }, { command: { type: 'overlay.apply', stack: [] } }])).toBe(false);
    expect(isModded([], [{ command: { type: 'overlay.apply', stack: [patched] } }])).toBe(true);
  });
});
