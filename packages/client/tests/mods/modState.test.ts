// `gen.modstate/0`: validation (unknown keys are errors at every level), the bytes a store writes, history and versions, profiles, and the start stack.
import { describe, expect, it } from 'vitest';
import { validateOverlay } from '@threat-command/packs';
import {
  HISTORY_CAP, VERSIONS_CAP, VERSIONS_BYTE_BUDGET, addProfile, canRestore, deleteProfile, duplicateProfile, emptyModState, importProfile, parseModStateText, pruneVersions, recordStep, renameProfile,
  restoreEntry, serializeModState, setActive, startStack, toggleFavorite, uniqueId, validateModState, versionFor, withOverlay,
} from '../../src/mods';
import type { ModState } from '../../src/mods';
import { NOW, U2050_PACK, blank, stateWith, withPatches } from './helpers';

const issues = (doc: unknown): string[] => validateModState(doc, validateOverlay).map((i) => i.at);
const good = (): ModState => ({
  ...stateWith(withPatches([{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 700 }])),
  favorites: ['fx.Tank'],
  history: [{ at: NOW, kind: 'edit', title: 'Cost 800 -> 700', detail: 'Tank', profile: 'test-mod', changes: 1 }],
});

describe('mods.modState: validation', () => {
  it('a good state, and a new empty one, have no issues', () => {
    expect(issues(good())).toEqual([]);
    expect(issues(emptyModState('2050', ['cost']))).toEqual([]);
  });

  it.each<[string, (s: any) => void, string[]]>([
    ['unknown root key', (s) => { s.extra = 1; }, ['extra']],
    ['wrong schema', (s) => { s.schema = 'gen.modstate/1'; }, ['schema']],
    ['bad game', (s) => { s.game = 'Not A Game'; }, ['game']],
    ['negative rev', (s) => { s.rev = -1; }, ['rev']],
    ['fractional rev', (s) => { s.rev = 1.5; }, ['rev']],
    ['active names no profile', (s) => { s.active = 'ghost'; }, ['active']],
    ['unknown key in a profile', (s) => { s.profiles[0].note = 'x'; }, ['profiles[0].note']],
    ['bad updatedAt', (s) => { s.profiles[0].updatedAt = 'yesterday'; }, ['profiles[0].updatedAt']],
    ['a profile overlay with a bad op', (s) => { s.profiles[0].overlay.patches[0].op = 'zap'; }, ['profiles[0].overlay']],
    ['a duplicate profile id', (s) => { s.profiles.push(structuredClone(s.profiles[0])); }, ['profiles[1].overlay.id']],
    ['favorites with a number', (s) => { s.favorites = [3]; }, ['favorites']],
    ['favorites twice', (s) => { s.favorites = ['a', 'a']; }, ['favorites']],
    ['history kind', (s) => { s.history[0].kind = 'party'; }, ['history[0].kind']],
    ['history unknown key', (s) => { s.history[0].x = 1; }, ['history[0].x']],
    ['history changes', (s) => { s.history[0].changes = -2; }, ['history[0].changes']],
    ['settings density', (s) => { s.settings.density = 'tiny'; }, ['settings.density']],
    ['settings flag', (s) => { s.settings.live = 'yes'; }, ['settings.live']],
    ['settings unknown key', (s) => { s.settings.theme = 'dark'; }, ['settings.theme']],
    ['settings visible', (s) => { s.settings.visible = [1]; }, ['settings.visible']],
    ['versions entry', (s) => { s.versions = [{ hash: '', profile: 'p', at: NOW, overlay: s.profiles[0].overlay }]; }, ['versions[0].hash']],
  ])('%s is refused at the right place', (_name, mutate, want) => {
    const s = JSON.parse(JSON.stringify(good()));
    mutate(s);
    expect(issues(s)).toEqual(want);
  });

  it('not an object, and the caps: 501 history entries and 51 versions are refused', () => {
    expect(validateModState([], validateOverlay)).toEqual([{ at: '', message: 'not a JSON object' }]);
    const s = good();
    expect(issues({ ...s, history: Array.from({ length: HISTORY_CAP + 1 }, () => s.history[0]) })).toEqual(['history']);
    const v = { hash: 'h', profile: 'test-mod', at: NOW, overlay: s.profiles[0]!.overlay };
    expect(issues({ ...s, versions: Array.from({ length: VERSIONS_CAP + 1 }, () => v) })).toEqual(['versions']);
  });

  it('a warning in an overlay does not reject the state (repeated-path)', () => {
    const p = { op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 1 } as const;
    expect(issues(stateWith(withPatches([p, { ...p, value: 2 }])))).toEqual([]);
  });
});

describe('mods.modState: the bytes', () => {
  it('serialises in the documented key order with two-space indent and one trailing newline, and parses back to the same state', () => {
    const text = serializeModState(good());
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.split('\n').filter((l) => /^ {2}"[a-z]+":/.test(l)).map((l) => l.trim().split('"')[1])).toEqual(['schema', 'game', 'rev', 'active', 'profiles', 'favorites', 'history', 'versions', 'settings']);
    const back = parseModStateText(text);
    expect(back.ok && back.state).toEqual(good());
    expect(serializeModState((back as { state: ModState }).state)).toBe(text);
  });

  it('a text that is not JSON, or not a state, is refused with a message', () => {
    expect(parseModStateText('{nope')).toMatchObject({ ok: false });
    const r = parseModStateText(JSON.stringify({ ...good(), game: 'A' }));
    expect(r).toMatchObject({ ok: false });
    expect(r.ok ? '' : r.message).toBe('game: game is not a content set id');
  });
});

describe('mods.history', () => {
  const step = { kind: 'edit', title: 't', changes: 1, profile: 'test-mod' } as const;

  it('keeps the newest 500 entries, oldest dropped', () => {
    let s = emptyModState('skirmish');
    for (let i = 0; i < HISTORY_CAP + 20; i++) s = recordStep(s, { ...step, title: `step ${i}` }, NOW);
    expect([s.history.length, s.history[0]!.title, s.history[HISTORY_CAP - 1]!.title]).toEqual([HISTORY_CAP, 'step 20', `step ${HISTORY_CAP + 19}`]);
  });

  it('a step with an overlay keeps a version under its stackHash; the same overlay twice is one version; 51 distinct ones keep 50', () => {
    let s = stateWith(blank());
    const a = withPatches([{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 700 }]);
    s = recordStep(s, { ...step, overlay: a }, NOW);
    s = recordStep(s, { ...step, overlay: a }, NOW);
    expect(s.versions).toHaveLength(1);
    expect(s.history.map((h) => h.stackHash === s.versions[0]!.hash)).toEqual([true, true]);
    for (let i = 1; i <= VERSIONS_CAP; i++) s = recordStep(s, { ...step, overlay: withPatches([{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'cost.money', value: 700 + i }]) }, NOW);
    expect(s.versions).toHaveLength(VERSIONS_CAP);
    expect(s.versions[VERSIONS_CAP - 1]!.overlay.patches[0]).toMatchObject({ value: 750 });
    expect(canRestore(s, s.history[0]!)).toBe(false); // its version was pruned
    expect(canRestore(s, s.history[s.history.length - 1]!)).toBe(true);
    expect(issues(s)).toEqual([]);
  });

  it('versions are pruned to the byte budget, newest kept', () => {
    const fat = (n: number) => ({ hash: `h${n}`, profile: 'p', at: NOW, overlay: withPatches(Array.from({ length: 400 }, (_, i) => ({ op: 'set', kind: 'objects', entry: `fx.Unit${i}`, path: 'cost.money', value: n }) as const)) });
    const kept = pruneVersions(Array.from({ length: 30 }, (_, i) => fat(i)));
    expect(kept.length).toBeLessThan(30);
    expect(JSON.stringify(kept).length).toBeLessThanOrEqual(VERSIONS_BYTE_BUDGET + 200);
    expect(kept[kept.length - 1]!.hash).toBe('h29');
    expect(pruneVersions([fat(1)], 10)).toHaveLength(1);
  });
});

describe('mods.profiles', () => {
  const T1 = '2026-10-23T13:00:00Z';

  it('a new profile is empty, made for the pack, active, and marked as the mod app\'s', () => {
    const s = addProfile(emptyModState('2050'), 'Cheap Bisons!', U2050_PACK, '^6', T1);
    expect(s.active).toBe('cheap-bisons');
    expect(s.profiles).toHaveLength(1);
    expect(s.profiles[0]!.overlay).toEqual({ schema: 'gen.overlay/1', id: 'cheap-bisons', label: 'Cheap Bisons!', targets: { pack: 'u2050-rules', schema: '^6' }, source: { tool: 'mod-app', ref: null, exportedAt: T1 }, patches: [] });
    expect(s.history.map((h) => [h.kind, h.title, h.detail])).toEqual([['profile', 'New profile', 'Cheap Bisons!']]);
    expect(issues(s)).toEqual([]);
  });

  it('ids stay unique: the same label twice gives -2; an unusable label gives "mod"', () => {
    let s = addProfile(emptyModState('2050'), 'Same', U2050_PACK, '^6', T1);
    s = addProfile(s, 'Same', U2050_PACK, '^6', T1);
    s = addProfile(s, '!!!', U2050_PACK, '^6', T1);
    expect(s.profiles.map((p) => p.overlay.id)).toEqual(['same', 'same-2', 'mod']);
    expect(uniqueId(s, 'same')).toBe('same-3');
  });

  it('duplicate, rename (label only), activate, delete (active goes back to Vanilla, versions go)', () => {
    let s = addProfile(emptyModState('2050'), 'One', U2050_PACK, '^6', T1);
    s = withOverlay(s, withPatches([{ op: 'set', kind: 'objects', entry: 'u2050.Bison', path: 'cost.money', value: 1200 }], U2050_PACK, 'one'), T1);
    s = recordStep(s, { kind: 'edit', title: 'Cost', changes: 1, profile: 'one', overlay: s.profiles[0]!.overlay }, T1);
    s = duplicateProfile(s, 'one', T1);
    expect(s.profiles.map((p) => [p.overlay.id, p.overlay.label, p.overlay.patches.length])).toEqual([['one', 'Test mod', 1], ['one-copy', 'Test mod copy', 1]]);
    s = renameProfile(s, 'one-copy', '  Second  ', T1);
    expect(s.profiles[1]!.overlay).toMatchObject({ id: 'one-copy', label: 'Second' });
    expect(() => renameProfile(s, 'one-copy', '  ', T1)).toThrow('a profile needs a name');
    s = setActive(s, 'one-copy', T1);
    expect(s.active).toBe('one-copy');
    expect(setActive(s, 'one-copy', T1)).toBe(s);
    expect(s.versions).toHaveLength(1);
    s = deleteProfile(s, 'one-copy', T1);
    expect([s.active, s.profiles.map((p) => p.overlay.id)]).toEqual([null, ['one']]);
    s = deleteProfile(s, 'one', T1);
    expect([s.profiles, s.versions]).toEqual([[], []]);
    expect(issues(s)).toEqual([]);
  });

  it('import keeps the id when free and adds -2 when taken; restore puts a kept version back', () => {
    let s = addProfile(emptyModState('2050'), 'Mine', U2050_PACK, '^6', T1);
    const incoming = withPatches([{ op: 'set', kind: 'objects', entry: 'u2050.Bison', path: 'cost.money', value: 900 }], U2050_PACK, 'mine');
    const r = importProfile(s, incoming, T1);
    expect([r.id, r.state.profiles.map((p) => p.overlay.id), r.state.active]).toEqual(['mine-2', ['mine', 'mine-2'], 'mine']);
    s = r.state;
    const entry = s.history[s.history.length - 1]!;
    expect([entry.kind, canRestore(s, entry)]).toEqual(['import', true]);
    expect(versionFor(s, entry)!.overlay.patches).toHaveLength(1);
    // edit the imported profile, then restore the import
    s = withOverlay(s, { ...s.profiles[1]!.overlay, patches: [] }, T1);
    const back = restoreEntry(s, entry, T1)!;
    expect(back.profiles[1]!.overlay.patches).toHaveLength(1);
    expect(back.history[back.history.length - 1]).toMatchObject({ kind: 'profile', title: 'Restored version' });
    expect(restoreEntry(emptyModState('2050'), entry, T1)).toBeNull();
  });

  it('favourites toggle', () => {
    const s = toggleFavorite(toggleFavorite(emptyModState('2050'), 'u2050.Bison'), 'u2050.Anvil');
    expect(s.favorites).toEqual(['u2050.Bison', 'u2050.Anvil']);
    expect(toggleFavorite(s, 'u2050.Bison').favorites).toEqual(['u2050.Anvil']);
  });
});

describe('mods.startStack: what a game starts with', () => {
  const o = withPatches([{ op: 'set', kind: 'objects', entry: 'u2050.Bison', path: 'cost.money', value: 1200 }], U2050_PACK, 'cheap-bisons');

  it('no saved mods and Vanilla are the empty stack', () => {
    expect(startStack(null, U2050_PACK)).toEqual({ ok: true, stack: [], label: null });
    expect(startStack({ ...stateWith(o, '2050'), active: null }, U2050_PACK)).toEqual({ ok: true, stack: [], label: null });
  });

  it('an active profile is the stack [overlay]', () => {
    const r = startStack(stateWith(o, '2050'), U2050_PACK);
    expect(r).toEqual({ ok: true, stack: [o], label: 'Test mod' });
  });

  it('a profile made for the other game\'s pack is refused with pack-mismatch (AC7 model half), and an active id with no profile is missing-profile', () => {
    const zh = withPatches([], 'zh-rules', 'zh-mod');
    expect(startStack(stateWith(zh, '2050'), U2050_PACK)).toEqual({ ok: false, code: 'pack-mismatch', message: 'the mod "Test mod" is made for zh-rules, this game plays u2050-rules' });
    expect(startStack({ ...stateWith(o, '2050'), active: 'ghost' }, U2050_PACK)).toMatchObject({ ok: false, code: 'missing-profile' });
  });
});
