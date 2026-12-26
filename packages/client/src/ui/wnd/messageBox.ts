// Owner: WP-D (The original UI and shell). Where a message box puts its buttons: EA `GameWindowManager::gogoMessageBox` (GameWindowManager.cpp:1670-1800). The layout
// (MessageBox.wnd / QuitMessageBox.wnd) has three button slots, taken from the positions of `ButtonOk` (first), `ButtonNo` (second) and `ButtonCancel` (third); the Yes button
// has no slot of its own. Buttons shown are moved to a slot (a button keeps its own size), the rest stay hidden:
//   * OK, or else Yes: the first slot;
//   * No together with Cancel: No in the second slot, Cancel in the third;
//   * No alone, or Cancel alone: the third (right-most) slot.
// So Yes / No is the first and third slots, OK / Cancel the same, OK alone the first. Pure: rectangles in, rectangles out.
export type MessageButton = 'ok' | 'yes' | 'no' | 'cancel';
export type Rect4 = readonly [number, number, number, number];

/** The slot (0 first, 1 second, 2 third) each shown button takes; a button not shown has none. */
export function messageButtonSlots(shown: readonly MessageButton[]): Partial<Record<MessageButton, 0 | 1 | 2>> {
  const has = (b: MessageButton): boolean => shown.includes(b);
  const out: Partial<Record<MessageButton, 0 | 1 | 2>> = {};
  if (has('ok')) out.ok = 0;
  else if (has('yes')) out.yes = 0;
  if (has('no') && has('cancel')) { out.no = 1; out.cancel = 2; }
  else if (has('no')) out.no = 2;
  else if (has('cancel')) out.cancel = 2;
  return out;
}

/**
 * The rectangle of every shown button: its slot's position (the layout's `ok`, `no`, `cancel` rectangles, in the same coordinate space) with the button's own size. `own` holds
 * the layout rectangle of each of the four buttons.
 */
export function messageButtonRects(shown: readonly MessageButton[], own: Readonly<Record<MessageButton, Rect4>>): Partial<Record<MessageButton, Rect4>> {
  const slotPos = [own.ok, own.no, own.cancel];
  const out: Partial<Record<MessageButton, Rect4>> = {};
  for (const [b, slot] of Object.entries(messageButtonSlots(shown)) as [MessageButton, 0 | 1 | 2][]) {
    const at = slotPos[slot] as Rect4;
    out[b] = [at[0], at[1], own[b][2], own[b][3]];
  }
  return out;
}
