// The special orders a bare click can issue (EA CommandXlat.cpp:1880-2201): which of the selection's control-bar buttons are hijack, car bomb, sabotage, capture or a hack, as data for the
// click ladder (`context.ts`). Pure: it reads the buttons the sim already posts and decides nothing about a rule beyond which button is which. The click confirms through the same
// `confirmCommand` the button's targeting mode uses, so the command is the one the button would have sent.
import type { ButtonInfo, ButtonClick } from '../ui/controlBarModel';
import { clickFor } from '../ui/controlBarModel';

/** What a special click does: the three enter-type orders, the capture of a building, and the three hacks. */
export type SpecialRung = 'hijack' | 'carBomb' | 'sabotage' | 'tap' | 'latch' | 'capture' | 'hackVehicle' | 'stealCash' | 'hackBuilding';

export interface ContextSpecial {
  rung: SpecialRung;
  /** The button's command id, for the targeting state the confirmation is built from. */
  command: string;
  /** The button's click: an `enter` or a (non-shortcut) `power` with a target. */
  click: Extract<ButtonClick, { kind: 'enter' | 'power' }>;
}

/** The special-power module modes (the `power` token of the special-power template, `SpecialPowerFacts.mode`) that are a click rung. */
const MODE_RUNG: Readonly<Record<string, SpecialRung>> = {
  infantryCaptureBuilding: 'capture',
  blackLotusCaptureBuilding: 'capture',
  // 2050 Kiln Levy's hold-to-claim (docs/components/hold-to-claim.md): the same click, a claim held over time instead of a capture on contact
  holdToClaim: 'capture',
  blackLotusDisableVehicleHack: 'hackVehicle',
  blackLotusStealCashHack: 'stealCash',
  hackerDisableBuilding: 'hackBuilding',
};

/** The click rungs among the selection's buttons, in the buttons' order. A button that is not ready (recharging, restricted, hidden) offers none, as EA's `canXxx` checks `getPercentReady`. */
export function specialsOf(buttons: readonly ButtonInfo[]): ContextSpecial[] {
  const out: ContextSpecial[] = [];
  for (const b of buttons) {
    if (b.state !== 'active') continue;
    const click = clickFor(b);
    if (click.kind === 'enter') out.push({ rung: click.enter, command: b.command, click });
    else if (click.kind === 'power' && !click.shortcut && b.power?.mode != null) {
      const rung = MODE_RUNG[b.power.mode];
      if (rung !== undefined) out.push({ rung, command: b.command, click });
    }
  }
  return out;
}
