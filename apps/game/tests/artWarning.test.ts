// Missing art is never silent: the line shows while any model is failing and offers a reload.
import { describe, expect, it, vi } from 'vitest';
import { artFailed, artRecovered } from '../src/render/artFailures';
import { ART_WARNING_TEXT, mountArtWarning } from '../src/ui/artWarning';
import { installFakeDom } from './theme2050/fakeDom';

describe('the missing-art warning', () => {
  it('shows from the first failure to the last recovery, with a Reload button', () => {
    const reload = vi.fn();
    const dom = installFakeDom();
    const off = mountArtWarning(dom.body as unknown as HTMLElement, reload);
    const bar = dom.body.all('gen-art-warning')[0]!;
    expect(bar.hidden).toBe(true);
    const a = {}, b = {};
    artFailed(a);
    artFailed(b);
    expect(bar.hidden).toBe(false);
    expect(bar.textContent).toContain(ART_WARNING_TEXT);
    bar.querySelector('button')!.fire('click');
    expect(reload).toHaveBeenCalledOnce();
    artRecovered(a);
    expect(bar.hidden).toBe(false);
    artRecovered(b);
    expect(bar.hidden).toBe(true);
    off();
    dom.restore();
  });
});
