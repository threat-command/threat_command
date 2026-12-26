// The per-tick event buffer (plan 5.9). Components emit events without a tick; the buffer stamps the current one and
// hands the list out once per step, in emission order.

import type { SimEvent, SimEventInput } from '../contracts';
import { persistClasses } from '../persist/registry';

export interface EventBuffer {
  emit(tick: number, event: SimEventInput): void;
  /** Returns everything emitted since the last drain and starts a new list. */
  drain(): SimEvent[];
}

/** The buffer as a class: the events emitted since the last drain are a field, so a checkpoint saves them (save/load stage 2). */
export class TickEventBuffer implements EventBuffer {
  events: SimEvent[] = [];

  emit(tick: number, event: SimEventInput): void {
    this.events.push({ ...event, tick } as SimEvent);
  }

  drain(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }
}
persistClasses(TickEventBuffer);

export function createEventBuffer(): EventBuffer {
  return new TickEventBuffer();
}
