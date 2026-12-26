// Options → Import settings: the running page still holds the old values, so leaving the screen after an import (Accept, Cancel or Escape) must write none of them back.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OptionsScreen } from '../../src/ui/theme2050/screens/options';
import type { OptionPorts } from '../../src/ui/theme2050/optionsPorts';
import type { SupportPort } from '../../src/ui/theme2050/support';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';

let dom: ReturnType<typeof installFakeDom>;
let store: Map<string, string>;
beforeEach(() => {
  dom = installFakeDom();
  store = new Map([['gen.audio.volumes', '{"music":0.55}']]);
  (globalThis as { localStorage?: unknown }).localStorage = { setItem: (k: string, v: string) => store.set(k, v), getItem: (k: string) => store.get(k) ?? null };
});
afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; dom.restore(); });

const FILE = JSON.stringify({ schema: 'gen.settings-export/1', version: 1, values: { 'gen.audio.volumes': '{"music":0.12}', 'gen.2050.ui.scale': '1.3' } });

/** A screen over a live page that still holds music 0.55 and interface size 1, and persists whatever it is told, as the App's ports do. */
function screen() {
  const counts = { reloads: 0, done: 0 };
  const keep = (k: string, v: string): void => { store.set(k, v); };
  const ports = {
    audio: { getVolume: () => 0.55, setVolume: (k: string, v: number) => keep('gen.audio.volumes', `{"${k}":${v}}`) },
    colors: { get: () => ({ palette: 'standard', relations: false }), set: () => keep('gen.settings.colors', 'old') },
  } as unknown as OptionPorts;
  const o = new OptionsScreen(ports, { get: () => 1, set: (v) => keep('gen.2050.ui.scale', String(v)) }, null, { reload: () => { counts.reloads++; } } as unknown as SupportPort);
  const el = o.el as unknown as FakeElement;
  const q = (act: string): FakeElement => el.querySelector(`[data-act="${act}"]`) as FakeElement;
  const open = (inGame = false): void => o.open(inGame, () => { counts.done++; });
  return { o, el, q, open, counts };
}

const IMPORTED = [['gen.2050.ui.scale', '1.3'], ['gen.audio.volumes', '{"music":0.12}']];
const kept = (): string[][] => [...store].sort();

describe('leaving Options after an import', () => {
  it.each([
    ['Accept', (s: ReturnType<typeof screen>) => s.q('options-accept').fire('click')],
    ['Cancel', (s: ReturnType<typeof screen>) => s.q('options-cancel').fire('click')],
    ['Escape', (s: ReturnType<typeof screen>) => s.o.close()],
  ])('%s keeps the imported values and reloads', (_name, leave) => {
    const s = screen();
    s.open();
    expect(s.o.importSettings(FILE)).toBe(true);
    leave(s);
    expect(kept()).toEqual(IMPORTED);
    expect(s.counts).toEqual({ reloads: 1, done: 1 });
  });

  it('shuts the controls that write at once', () => {
    const s = screen();
    s.open();
    s.o.importSettings(FILE);
    expect((s.q('options-keys') as unknown as { disabled: boolean }).disabled).toBe(true);
  });

  it('without an import Accept applies and does not reload', () => {
    const s = screen();
    s.open();
    s.q('options-accept').fire('click');
    expect(store.get('gen.audio.volumes')).toBe('{"voice":0.55}');
    expect(s.counts).toEqual({ reloads: 0, done: 1 });
  });

  it('is refused in a game, where the reload would lose the match', () => {
    const s = screen();
    s.open(true);
    expect(s.o.importSettings(FILE)).toBe(false);
    expect(kept()).toEqual([['gen.audio.volumes', '{"music":0.55}']]);
  });
});
