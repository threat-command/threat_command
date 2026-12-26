// A red placement ghost explains itself by the pointer; the error message at the top of the screen is for a refused click only, and does not outlive the placement (4.2 and 4.3
// playtest, 12/22: "Core is in the way" stood on screen before any click, and after the building was placed and paid for). The app's own per-frame and HUD steps run on a stand-in
// host.
import { describe, expect, it } from 'vitest';
import { NO_TOAST, clearToast, sayToast } from '@threat-command/client/ui/hudModel';
import type { ToastState } from '@threat-command/client/ui/hudModel';
import { movePointer, nextQuery, onAnswer, pressAnchor, releaseAnchor, startPlacement } from '@threat-command/client/ui/placement';
import type { PlacementState } from '@threat-command/client/ui/placement';
import { App } from '../src/app';

interface Host { placement: PlacementState | null; pointer: { x: number; y: number; inside: boolean } }
const proto = App.prototype as unknown as { updateHud(this: Host): void; updatePlacement(this: Host, dt: number): void };

function hostWithGhost(): { host: Host; toast: () => string; sent: unknown[] } {
  let toast: ToastState = NO_TOAST;
  const sent: unknown[] = [];
  const nothing = (): void => undefined;
  const host = Object.assign(Object.create(App.prototype) as Host, {
    placement: startPlacement('u2050.Reactor', 7),
    pointer: { x: 100, y: 100, inside: true },
    gs: { groundAt: (x: number, y: number) => ({ x, y }), canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }) } },
    client: { askPlacement: nothing, commands: (c: unknown[]) => sent.push(...c), stats: null, lastHash: null, store: { tick: 0, cur: new Map(), players: [] } },
    hud: { say: (t: string, _ms?: number, tag: string | null = null) => { toast = sayToast(t, tag); }, clearSaid: (tag: string) => { toast = clearToast(toast, tag); }, setStatus: nothing, setSelection: nothing },
    nameOf: () => 'Core', ghost: null, placementHints3d: null, reasonLabel: { show: nothing }, meshNote: null,
    selected: new Set<number>(), inspected: null, skirmishLive: true, fps: 60, armedAttackMove: false, armedPatrol: null, armedGuard: null,
  });
  return { host, toast: () => toast.text, sent };
}

/** The sim's answer for wherever the ghost is now. */
function answer(host: Host, x: number, y: number, blocked: boolean): void {
  host.pointer = { x, y, inside: true };
  const asked = nextQuery(movePointer(host.placement!, { x, y }));
  const why = { blockers: blocked ? [{ id: 1, kind: 'footprint' as const, template: 'u2050.Core', x, y, yaw: 0 }] : [], ownLane: null };
  host.placement = onAnswer(asked.state, asked.query!.id, blocked ? 'objectsInTheWay' : 'ok', why);
}

/** A left press and release on the ground at x, y, and the frame that acts on it. */
function click(host: Host, x: number, y: number): void {
  host.placement = releaseAnchor(pressAnchor(host.placement!, { x, y }, { x, y }));
  proto.updatePlacement.call(host, 0.016);
}

describe('the reason of a red ghost', () => {
  it('is only the label by the pointer while the pointer hovers', () => {
    const { host, toast } = hostWithGhost();
    answer(host, 100, 100, true);
    proto.updatePlacement.call(host, 0.016);
    proto.updateHud.call(host);
    expect(toast()).toBe('');
  });

  it('is said at the top for a refused click, and comes down when the building is then placed', () => {
    const { host, toast, sent } = hostWithGhost();
    answer(host, 100, 100, true);
    click(host, 100, 100);
    expect(toast()).toBe('Core is in the way');
    expect(sent).toEqual([]);
    answer(host, 400, 400, false);
    click(host, 400, 400);
    expect(sent).toMatchObject([{ type: 'build', template: 'u2050.Reactor', pos: { x: 400, y: 400 } }]);
    expect(host.placement).toBeNull();
    expect(toast()).toBe('');
  });
});
