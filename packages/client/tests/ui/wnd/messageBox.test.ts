import { describe, expect, it } from 'vitest';
import { messageButtonRects, messageButtonSlots } from '../../../src/ui/wnd/messageBox';
import type { MessageButton, Rect4 } from '../../../src/ui/wnd/messageBox';

// A synthetic message-box layout: the three slots are where ok, no and cancel sit; yes starts somewhere else (and bigger), as in EA's MessageBox.wnd.
const OWN: Record<MessageButton, Rect4> = { ok: [100, 200, 80, 30], no: [250, 210, 80, 30], cancel: [400, 220, 80, 30], yes: [10, 10, 90, 35] };

describe('message box button placement (EA gogoMessageBox)', () => {
  it('Yes / No: Yes takes the first slot, No the third', () => {
    expect(messageButtonRects(['yes', 'no'], OWN)).toEqual({ yes: [100, 200, 90, 35], no: [400, 220, 80, 30] });
  });
  it('OK alone takes the first slot', () => {
    expect(messageButtonRects(['ok'], OWN)).toEqual({ ok: [100, 200, 80, 30] });
  });
  it('OK / Cancel: OK in the first slot, Cancel in the third', () => {
    expect(messageButtonRects(['ok', 'cancel'], OWN)).toEqual({ ok: [100, 200, 80, 30], cancel: [400, 220, 80, 30] });
  });
  it('No with Cancel: No in the middle slot, Cancel in the third', () => {
    expect(messageButtonRects(['no', 'cancel'], OWN)).toEqual({ no: [250, 210, 80, 30], cancel: [400, 220, 80, 30] });
  });
  it('Cancel alone and No alone take the right-most slot', () => {
    expect(messageButtonSlots(['cancel'])).toEqual({ cancel: 2 });
    expect(messageButtonSlots(['no'])).toEqual({ no: 2 });
  });
  it('shows no button that was not asked for', () => {
    expect(Object.keys(messageButtonRects(['yes', 'no'], OWN)).sort()).toEqual(['no', 'yes']);
  });
});
