// Options → Colours (2050 review step 6, K7): the palette and relation colours are held until Accept like the rest of the screen, the strip shows the colours picked, Defaults
// puts the standard colours back, and a build without the port has no Colours group.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ColorOptions } from '@threat-command/client/ui/colorVision';
import { OptionsScreen } from '../../src/ui/theme2050/screens/options';
import type { OptionPorts } from '../../src/ui/theme2050/optionsPorts';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';

let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => { dom = installFakeDom(); });
afterEach(() => dom.restore());

const uiScale = { get: () => 1, set: () => undefined };
const STANDARD = ['#ffc21f', '#e0382c', '#2f6de0', '#2fb34c', '#f08a22', '#29c4d6', '#8a45c8', '#ec6fb1'];
const SAFE = ['#ffe100', '#d42a1f', '#6386ff', '#228959', '#ec861e', '#3cd0e6', '#803fc0', '#af72a1'];

function screen(start: ColorOptions = { palette: 'standard', relations: false }) {
  let now = start;
  const sets: ColorOptions[] = [];
  const o = new OptionsScreen({ colors: { get: () => now, set: (c) => { sets.push(c); now = c; } } } as OptionPorts, uiScale);
  const el = o.el as unknown as FakeElement;
  const q = (sel: string): FakeElement => el.querySelector(sel) as FakeElement;
  const strip = (): string[] => q('.sh-palette').children.map((sw) => /background:(#[0-9a-f]{6})/.exec(sw.attrs.get('style') ?? '')?.[1] ?? '');
  const seg = (v: string): FakeElement => el.querySelectorAll('[data-opt="palette"]').find((b) => b.attrs.get('data-value') === v) as FakeElement;
  return { o, el, q, strip, seg, sets };
}

describe('the Options screen\'s colours', () => {
  it('shows the palette in force as eight swatches, and the safe one when it is picked, before Accept', () => {
    const { o, strip, seg, sets } = screen();
    o.open(false, () => undefined);
    expect(strip()).toEqual(STANDARD);
    seg('safe').fire('click');
    expect(strip()).toEqual(SAFE);
    expect(seg('safe').attrs.get('aria-checked')).toBe('true');
    expect(o.currentColors).toEqual({ palette: 'safe', relations: false });
    expect(sets).toEqual([]);
  });

  it('applies on Accept; Cancel drops the change', () => {
    const { o, q, seg, sets, strip } = screen();
    o.open(false, () => undefined);
    seg('safe').fire('click');
    q('[data-opt="relations"]').fire('click');
    q('[data-act="options-cancel"]').fire('click');
    expect(sets).toEqual([]);
    o.open(false, () => undefined);
    expect(strip()).toEqual(STANDARD);
    expect(q('[data-opt="relations"]').attrs.get('aria-checked')).toBe('false');
    seg('safe').fire('click');
    q('[data-opt="relations"]').fire('click');
    q('[data-act="options-accept"]').fire('click');
    expect(sets).toEqual([{ palette: 'safe', relations: true }]);
  });

  it('opens on what is kept, and Defaults puts the standard colours back (applied on Accept)', () => {
    const { o, q, strip, sets } = screen({ palette: 'safe', relations: true });
    o.open(false, () => undefined);
    expect(strip()).toEqual(SAFE);
    expect(q('[data-opt="relations"]').attrs.get('aria-checked')).toBe('true');
    q('[data-act="options-defaults"]').fire('click');
    expect(strip()).toEqual(STANDARD);
    expect(q('[data-opt="relations"]').attrs.get('aria-checked')).toBe('false');
    q('[data-act="options-accept"]').fire('click');
    expect(sets).toEqual([{ palette: 'standard', relations: false }]);
  });

  it('names the relation colours under their switch', () => {
    const { q } = screen();
    expect(q('.sh-relkey').children.map((li) => li.textContent)).toEqual(['You', 'Allies', 'Enemies']);
  });

  it('has no Colours group without the port (the screen is built the same otherwise)', () => {
    const o = new OptionsScreen({} as OptionPorts, uiScale);
    expect((o.el as unknown as FakeElement).querySelector('.sh-palette')).toBeNull();
  });
});
