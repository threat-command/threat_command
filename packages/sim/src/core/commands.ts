// The command queue: the only input to the sim (plan 5.4). Real (phase 0 kernel); owner: WP-A.
// `push` stamps a command for the next tick; `pushNow` stamps it for the tick being run (controllers, step 0); `drain` hands back
// that tick's commands: controller (`ai`) commands first, then human ones, each group in arrival order (decision M6-D1: EA runs the
// script engine before the command list). Every drained command goes to the log with its source, which is a valid scenario command list.

import type { Command, CommandSource, LoggedCommand } from '../contracts';
import { persistClasses } from '../persist/registry';

export interface QueuedCommand { command: Command; source: CommandSource }

export interface CommandQueue {
  /** Queue a command for tick `currentTick + 1`. */
  push(command: Command, currentTick: number, source?: CommandSource, silent?: boolean): void;
  // `silent`: a command that a unit's own AI state issues (the command-button hunt's special power) is a consequence of the world, not an input: it runs but is not logged, so replaying the log does not issue it twice.
  /** Queue a command for `tick` itself (a controller issuing in step 0 of that tick). */
  pushNow(command: Command, tick: number, source: CommandSource): void;
  /** Remove and return the commands stamped for `tick` or earlier: `ai` commands first, then `player` commands, each in arrival order; append them to the log. */
  drain(tick: number): QueuedCommand[];
  /** Commands waiting, in arrival order (for tests and the hash of a paused game). */
  pending(): readonly LoggedCommand[];
  log(): readonly LoggedCommand[];
}

type Entry = LoggedCommand & { silent?: true };

/** The queue as a class: what is waiting and the log are fields, so a checkpoint saves them (save/load stage 2). */
export class TickCommandQueue implements CommandQueue {
  queue: Entry[] = [];
  readonly entries: LoggedCommand[] = [];

  push(command: Command, currentTick: number, source: CommandSource = 'player', silent = false): void {
    this.queue.push({ tick: currentTick + 1, command, source, ...(silent ? { silent: true as const } : {}) });
  }

  pushNow(command: Command, tick: number, source: CommandSource): void {
    this.queue.push({ tick, command, source });
  }

  drain(tick: number): QueuedCommand[] {
    const due: Entry[] = [];
    const rest: Entry[] = [];
    for (const entry of this.queue) (entry.tick <= tick ? due : rest).push(entry);
    this.queue = rest;
    const ordered = [...due.filter((e) => e.source === 'ai'), ...due.filter((e) => e.source !== 'ai')];
    for (const e of ordered) if (e.silent !== true) this.entries.push({ tick, command: e.command, source: e.source });
    return ordered.map((e) => ({ command: e.command, source: e.source }));
  }

  pending(): readonly LoggedCommand[] {
    return this.queue;
  }

  log(): readonly LoggedCommand[] {
    return this.entries;
  }
}
persistClasses(TickCommandQueue);

export function createCommandQueue(): CommandQueue {
  return new TickCommandQueue();
}
