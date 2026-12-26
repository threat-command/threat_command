// Manage's status line takes no room until it has something to say (it showed as an empty paragraph on the sheet).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installFakeDom } from './theme2050/fakeDom';
import type { FakeElement } from './theme2050/fakeDom';

vi.mock('../src/intake/intake.css', () => ({}));
vi.mock('../src/intake/library', () => ({ GAME: 'zh', canChooseFolder: () => false, attachExistingFolder: () => Promise.resolve(null), forgetLibrary: () => Promise.resolve(), inspectLibrary: () => Promise.resolve({ kind: 'none' }) }));
import { mountManage } from '../src/intake/manage';

let restore = (): void => undefined;
afterEach(() => restore());

describe('the Manage sheet with nothing installed', () => {
  it('shows no empty paragraph', () => {
    const dom = installFakeDom();
    restore = dom.restore;
    mountManage({ parent: dom.body as unknown as HTMLElement, state: { kind: 'none' }, onClose: () => undefined, onPlay: () => undefined, onIntake: () => undefined });
    const paragraphs = dom.body.querySelectorAll('p') as FakeElement[];
    expect(paragraphs.map((p) => p.textContent)).toContain('Nothing is installed yet.');
    expect(paragraphs.filter((p) => !p.hidden && p.textContent === '')).toEqual([]);
  });
});
