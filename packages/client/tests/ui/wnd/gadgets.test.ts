// WP-D: the gadget models and EA's choice of draw-data slots (W3DPushButton.cpp, W3DCheckBox.cpp, W3DRadioButton.cpp, W3DHorizontalSlider.cpp, W3DProgressBar.cpp).
import { describe, expect, it } from 'vitest';
import { IDLE, buttonLook, checkBoxImage, chooseRadio, drawStateFor, drawStateOf, isClick, listColumnWidths, listKey, listScrollBar, passesInput, progressWidth, radioImages, reduceGadget, revealTop, scrollToShow, sliderBoxes, sliderValueAt, textColorOf } from '../../../src/ui/wnd/gadgets';
import type { GadgetState } from '../../../src/ui/wnd/gadgets';
import { draws, win } from '../../fixtures/lookD';

const S = (p: Partial<GadgetState>): GadgetState => ({ ...IDLE, ...p });

describe('NOINPUT', () => {
  it('ControlBar.wnd\'s Munkee (STATUS ENABLED+IMAGE+NOINPUT+NOFOCUS, imported as enabled, image, noinput, nofocus) lets the pointer through to the battlefield', () => {
    expect(passesInput(['enabled', 'image', 'noinput', 'nofocus'])).toBe(true);
  });

  it('the bar\'s body panels (STATUS ENABLED) take it', () => {
    expect(passesInput(['enabled'])).toBe(false);
    expect(passesInput(['enabled', 'seeThru'])).toBe(false);
  });
});

describe('reduceGadget and isClick', () => {
  it('hover, push and release; leaving drops the push', () => {
    let s = reduceGadget(IDLE, { type: 'enter' });
    expect(s.hover).toBe(true);
    s = reduceGadget(s, { type: 'down' });
    expect(s.pushed).toBe(true);
    expect(isClick(s, { type: 'up' }, false)).toBe(true);
    s = reduceGadget(reduceGadget(s, { type: 'leave' }), { type: 'up' });
    expect(s).toEqual(IDLE);
  });

  it('a mouse-down button clicks on the press, a plain one on the release over it', () => {
    expect(isClick(S({ hover: true }), { type: 'down' }, true)).toBe(true);
    expect(isClick(S({ hover: true }), { type: 'down' }, false)).toBe(false);
    expect(isClick(S({ hover: false, pushed: true }), { type: 'up' }, false)).toBe(false);
  });

  it('a disabled gadget is never pushed and never clicks', () => {
    const off = S({ enabled: false, hover: true });
    expect(reduceGadget(off, { type: 'down' }).pushed).toBe(false);
    expect(isClick(off, { type: 'down' }, true)).toBe(false);
    expect(isClick(off, { type: 'key', key: 'Enter' }, false)).toBe(false);
    expect(drawStateOf(off)).toBe('disabled');
  });
});

describe('buttonLook', () => {
  const std = draws(['L', null, null, null, null, 'M', 'R'], ['HL', 'PL', null, 'PM', 'PR', 'HM', 'HR'], ['DL', null, null, null, null, 'DM', 'DR']);

  it('draws three parts: enabled 0/5/6, hilite 0/5/6, pushed hilite 1/3/4, disabled 0/5/6', () => {
    expect(buttonLook(std, IDLE)).toEqual({ kind: 'three', left: 'L', middle: 'M', right: 'R' });
    expect(buttonLook(std, S({ hover: true }))).toEqual({ kind: 'three', left: 'HL', middle: 'HM', right: 'HR' });
    expect(buttonLook(std, S({ hover: true, pushed: true }))).toEqual({ kind: 'three', left: 'PL', middle: 'PM', right: 'PR' });
    expect(buttonLook(std, S({ enabled: false }))).toEqual({ kind: 'three', left: 'DL', middle: 'DM', right: 'DR' });
  });

  it('draws one image and its hilite and pushed variants', () => {
    const one = draws(['Up'], ['Over', 'Down'], ['Off']);
    expect(buttonLook(one, IDLE)).toEqual({ kind: 'one', image: 'Up', grey: false });
    expect(buttonLook(one, S({ hover: true }))).toEqual({ kind: 'one', image: 'Over', grey: false });
    expect(buttonLook(one, S({ hover: true, pushed: true }))).toEqual({ kind: 'one', image: 'Down', grey: false });
    expect(buttonLook(one, S({ enabled: false }))).toEqual({ kind: 'one', image: 'Off', grey: false });
  });

  it('an overlay-state button (a cameo) keeps its image and greys it when disabled', () => {
    expect(buttonLook(draws(), S({ enabled: false }), { overlay: true, image: 'SACommandCenter' })).toEqual({ kind: 'one', image: 'SACommandCenter', grey: true });
    expect(buttonLook(draws(), IDLE, { overlay: true, image: null })).toEqual({ kind: 'none' });
  });

  it('falls back to the colour and border of slot 0 without images (transparent is none)', () => {
    const d = draws();
    d.enabled[0] = { image: null, color: [2, 2, 2, 193], border: [47, 55, 168, 255] };
    expect(buttonLook(d, IDLE)).toEqual({ kind: 'color', fill: [2, 2, 2, 193], border: [47, 55, 168, 255] });
    d.enabled[0] = { image: null, color: [0, 0, 0, 0], border: null };
    expect(buttonLook(d, IDLE)).toEqual({ kind: 'color', fill: null, border: null });
  });

  it('a button with the IMAGE status never draws a colour: the promotion panel\'s Done button is its text over the panel art (W3DGadgetPushButtonImageDraw)', () => {
    // GeneralsExpPoints.wnd:ButtonExit: STATUS ENABLED+IMAGE, ENABLEDDRAWDATA slot 0 NoImage in red 255 0 0 with border 255 128 128, slot 5 NoImage (so the one-image draw),
    // HILITEDRAWDATA slot 0 NoImage, DISABLEDDRAWDATA slot 0 NoImage, the three-part art only in the pushed and disabled slots
    const done = draws([null], [null, null, null, 'Buttons-Pushed-Middle', 'Buttons-Pushed-Right', 'Buttons-HiLite-Middle', 'Buttons-HiLite-Right'], [null, null, null, null, null, 'Buttons-Disabled-Middle', 'Buttons-Disabled-Right']);
    done.enabled[0] = { image: null, color: [255, 0, 0, 255], border: [255, 128, 128, 255] };
    done.hilite[0] = { image: null, color: [209, 253, 4, 255], border: [59, 60, 52, 255] };
    expect(buttonLook(done, IDLE, { imageDraw: true })).toEqual({ kind: 'none' });
    expect(buttonLook(done, S({ hover: true }), { imageDraw: true })).toEqual({ kind: 'none' });
    // the same draw data without the IMAGE status is W3DGadgetPushButtonDraw: the red rectangle
    expect(buttonLook(done, IDLE, { imageDraw: false })).toEqual({ kind: 'color', fill: [255, 0, 0, 255], border: [255, 128, 128, 255] });
  });

  it('text colours follow disabled, then hilite, then enabled', () => {
    const w = win('x', null, 'button', [0, 0, 1, 1]);
    expect(textColorOf(w.textColors, 'hilite')).toEqual({ color: [200, 255, 0, 255], drop: [0, 0, 0, 255] });
    expect(textColorOf(null, 'enabled')).toEqual({ color: null, drop: null });
  });
});

describe('check box and radio button', () => {
  const box = draws([null, 'Unchecked', 'Checked'], [null, 'HiUnchecked', 'HiChecked'], [null, 'OffUnchecked', 'OffChecked']);
  it('the box is slot 1 unchecked or 2 checked of the state list', () => {
    expect(checkBoxImage(box, IDLE)).toBe('Unchecked');
    expect(checkBoxImage(box, S({ checked: true, hover: true }))).toBe('HiChecked');
    expect(checkBoxImage(box, S({ checked: true, enabled: false }))).toBe('OffChecked');
  });

  const radio = draws(['L', 'M', 'R'], ['HL', 'HM', 'HR', 'SL', 'SM', 'SR'], ['DL', 'DM', 'DR']);
  it('a chosen radio draws the hilite list 3/4/5 first, else the state list 0/1/2', () => {
    expect(radioImages(radio, IDLE)).toEqual(['L', 'M', 'R']);
    expect(radioImages(radio, S({ hover: true }))).toEqual(['HL', 'HM', 'HR']);
    expect(radioImages(radio, S({ checked: true }))).toEqual(['SL', 'SM', 'SR']);
    expect(radioImages(radio, S({ enabled: false }))).toEqual(['DL', 'DM', 'DR']);
  });

  it('choosing a radio clears the others of its group and parent only', () => {
    const ws = [
      win('p', null, 'user', [0, 0, 1, 1]),
      win('a', null, 'radio', [0, 0, 1, 1], { parent: 0, data: { kind: 'radio', group: 1 } }),
      win('b', null, 'radio', [0, 0, 1, 1], { parent: 0, data: { kind: 'radio', group: 1 } }),
      win('c', null, 'radio', [0, 0, 1, 1], { parent: 0, data: { kind: 'radio', group: 2 } }),
    ];
    expect([...chooseRadio(ws, new Set([1, 3]), 2)].sort()).toEqual([2, 3]);
  });
});

describe('slider, progress bar and lists', () => {
  it('lays out the slider boxes and fills them to the value', () => {
    expect(sliderBoxes(90, 8, 5, 0, 10)).toEqual({ boxes: 9, filled: 5, inset: 0, step: 10 });
    expect(sliderBoxes(90, 8, 0, 0, 10).filled).toBe(0);
    expect(sliderBoxes(90, 8, 10, 0, 10).filled).toBe(9);
    expect(sliderValueAt(45, 90, 0, 100)).toBe(50);
    expect(sliderValueAt(-5, 90, 0, 100)).toBe(0);
  });

  it('fills the progress bar to its percent', () => {
    expect(progressWidth(200, 37)).toBe(74);
    expect(progressWidth(200, 140)).toBe(200);
  });

  it('keys and scroll keep the selection in view', () => {
    expect(listKey(3, 10, 'ArrowDown')).toBe(4);
    expect(listKey(0, 10, 'ArrowUp')).toBe(0);
    expect(listKey(2, 10, 'End')).toBe(9);
    expect(scrollToShow(0, 9, 5, 20)).toBe(5);
    expect(scrollToShow(6, 2, 5, 20)).toBe(2);
  });
});

describe('hilite and list boxes (W3DGameWinDefaultDraw, GadgetListBox.cpp, MapUtil.cpp)', () => {
  it('only gadgets whose input sets WIN_STATE_HILITED light up under the pointer', () => {
    expect(drawStateFor('button', S({ hover: true }))).toBe('hilite');
    expect(drawStateFor('combo', S({ hover: true }))).toBe('hilite');
    // the score screen's backdrop is a USER window: hovering it must keep its enabled colour
    expect(drawStateFor('user', S({ hover: true }))).toBe('enabled');
    expect(drawStateFor('text', S({ hover: true, pushed: true }))).toBe('enabled');
    expect(drawStateFor('user', S({ enabled: false, hover: true }))).toBe('disabled');
  });

  it('places the scroll bar 21 x 22 buttons 2 pixels in from the right, the track between them', () => {
    const sb = listScrollBar(400, 200);
    expect(sb.up).toEqual({ x: 377, y: 2, width: 21, height: 22 });
    expect(sb.down).toEqual({ x: 377, y: 176, width: 21, height: 22 });
    expect(sb.track).toEqual({ x: 377, y: 25, width: 21, height: 150 });
    expect(sb.thumbHeight).toBe(22);
  });

  it('sizes columns: one column is the width less the scroll bar and 2, several are percentages of the width less the scroll bar', () => {
    expect(listColumnWidths(400, 1, [], 21)).toEqual([377]);
    expect(listColumnWidths(400, 1, [], 0)).toEqual([400]);
    // the map list: 2 columns, 10 and 90 percent of (400 - 21)
    expect(listColumnWidths(400, 2, [10, 90], 21)).toEqual([37, 341]);
    expect(listColumnWidths(400, 2, [10, 90], 0)).toEqual([40, 360]);
  });

  it('scrolls a selection below the last row to half a page above it, and leaves a visible one alone', () => {
    expect(revealTop(0, 30, 10, 40)).toBe(25);
    expect(revealTop(0, 5, 10, 40)).toBe(0);
    expect(revealTop(12, 3, 10, 40)).toBe(3);
    expect(revealTop(0, 39, 10, 40)).toBe(30);
    expect(revealTop(0, 1, 1, 5)).toBe(0);
  });
});
