import { describe, expect, it } from 'vitest';
import { buttonAriaLabel } from '../src/ui/controlBarModel';

describe('control bar button accessible name', () => {
  it('spells the hotkey out instead of gluing the badge to the label', () => {
    expect(buttonAriaLabel({ text: 'Depot', hotkey: 'J' })).toBe('Depot, hotkey J');
  });
  it('has no override when the button has no key', () => {
    expect(buttonAriaLabel({ text: 'Depot', hotkey: null })).toBeNull();
  });
});
