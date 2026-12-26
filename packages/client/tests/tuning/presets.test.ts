// The tuning stack (M7 WP-B, plan 9.2 and 9.5): switch, enable, disable, reorder, and Vanilla in one click. Mutation B2 (Vanilla sends the
// current stack) fails the first test.
import { describe, expect, it } from 'vitest';
import { edit } from '../../src/tuning/model';
import { StackController, VANILLA_HUD, activeOf, effective, loadLastStack, loadPausePreference, saveLastStack, savePausePreference, stackLabel } from '../../src/tuning/presets';
import type { KeyValueStore } from '../../src/tuning/presets';
import { CRUSADER, overlay } from './fixtureDocs';

/** What a new overlay targets: the stock game's rules pack and the schema range the tuning panel sends. */
const RULESET = { pack: 'zh-rules', schema: '^3' };
const buff = overlay('owner-crusader-buff', [{ op: 'set', kind: 'objects', entry: CRUSADER, path: 'cost.money', value: 675 }], 'Crusader buff');
const forge = overlay('forge-sample', [{ op: 'mul', kind: 'weapons', entry: 'zh.TomahawkMissileWeapon', path: 'range', value: 1.15 }], 'Forge sample');

describe('tuning.presets', () => {
  it('Vanilla sends an empty stack', () => {
    const c = new StackController(RULESET);
    c.open(buff);
    expect(c.send()).toEqual([buff]);
    const sent = c.vanilla();
    expect(sent).toEqual([]);
    expect(c.sent).toEqual([]);
    expect(c.working).toEqual([]);
    expect(stackLabel(sent)).toBe(VANILLA_HUD);
    // the preset is still known, so switching back is one more click
    expect(c.library.get(buff.id)).toEqual(buff);
    expect(c.switchTo(buff.id)).toEqual([buff]);
  });

  it('the active overlay is the top of the stack; an edit on Vanilla starts a new overlay there', () => {
    const c = new StackController(RULESET);
    c.open(forge);
    c.open(buff);
    expect(c.active?.id).toBe(buff.id);
    expect(effective(c.stack).map((o) => o.id)).toEqual([forge.id, buff.id]);
    const v = new StackController(RULESET);
    const fresh = v.ensureActive();
    expect([fresh.id, fresh.source?.tool, fresh.patches]).toEqual(['untitled-tuning', 'game-panel', []]);
    v.setActive(edit(fresh, { template: CRUSADER, kind: 'objects', entry: CRUSADER, path: 'cost.money', sites: [], users: [] }, 700));
    expect(activeOf(v.stack)?.patches).toHaveLength(1);
    expect(v.dirty).toBe(true);
    v.send();
    expect(v.dirty).toBe(false);
  });

  it('enable, disable and reorder change what applies; a disabled layer is left out', () => {
    const c = new StackController(RULESET);
    c.open(forge);
    c.open(buff);
    c.setEnabled(forge.id, false);
    expect(c.working.map((o) => o.id)).toEqual([buff.id]);
    c.setEnabled(forge.id, true);
    c.move(forge.id, 1);
    expect(c.working.map((o) => o.id)).toEqual([buff.id, forge.id]);
    expect(c.active?.id).toBe(forge.id); // the top is where edits go
    c.move(forge.id, 1); // already on top: no change
    expect(c.working.map((o) => o.id)).toEqual([buff.id, forge.id]);
    c.remove(buff.id);
    expect(c.working.map((o) => o.id)).toEqual([forge.id]);
    expect(c.library.has(buff.id)).toBe(true);
  });

  it('opening an overlay already in the stack moves it to the top instead of doubling it (duplicate-overlay)', () => {
    const c = new StackController(RULESET);
    c.open(buff);
    c.open(forge);
    c.open(buff);
    expect(c.working.map((o) => o.id)).toEqual([forge.id, buff.id]);
  });

  it('Save as gives the active overlay a free id from its new name; the HUD label is the top overlay\'s', () => {
    const c = new StackController(RULESET);
    c.ensureActive();
    c.library.set('crusader-buff', buff);
    const renamed = c.renameActive('Crusader buff');
    expect([renamed.id, renamed.label]).toEqual(['crusader-buff-2', 'Crusader buff']);
    expect(stackLabel([forge, renamed])).toBe('Crusader buff +1');
  });

  it('New puts an empty overlay on top with a free id; edits then go into it, not the preset under it', () => {
    const c = new StackController(RULESET);
    c.open(buff);
    const a = c.create();
    const b = c.create();
    expect([a.id, b.id]).toEqual(['untitled-tuning', 'untitled-tuning-2']);
    expect(c.active?.id).toBe('untitled-tuning-2');
    expect(c.working.map((o) => o.id)).toEqual([buff.id, 'untitled-tuning', 'untitled-tuning-2']);
    expect(() => new StackController(RULESET).switchTo('nope')).toThrow(/no preset/);
  });

  it('a new world resets what the game runs to its setup stack', () => {
    const c = new StackController(RULESET);
    c.open(buff);
    c.send();
    c.worldStarted([]);
    expect(c.sent).toEqual([]);
    expect(c.dirty).toBe(true);
  });

  it('the last stack and the pause toggle survive in localStorage, and a throwing or missing store is harmless', () => {
    const mem = new Map<string, string>();
    const store: KeyValueStore = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) };
    const c = new StackController(RULESET);
    c.open(buff);
    c.setEnabled(buff.id, false);
    saveLastStack(store, c.stack);
    expect(loadLastStack(store).layers).toEqual([{ overlay: buff, enabled: false }]);
    expect(loadPausePreference(store)).toBe(false);
    savePausePreference(store, true);
    expect(loadPausePreference(store)).toBe(true);
    const broken: KeyValueStore = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(() => saveLastStack(broken, c.stack)).not.toThrow();
    expect(loadLastStack(broken).layers).toEqual([]);
    expect(loadLastStack(null).layers).toEqual([]);
    mem.set('gen.tuning.stack/1', '{"not":"a list"}');
    expect(loadLastStack(store).layers).toEqual([]);
  });
});
