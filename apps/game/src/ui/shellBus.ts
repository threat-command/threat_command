// The shell's events to whoever listens (the music subsystem). A module-level bus rather than a lookup of `window.__game.uiHost`, which exists only in the dev server and, there, is the QA
// report function: with that lookup the music director never saw a shell hook. `UiHost.shellEvent` and `UiHost.shellScreen` publish here.
export type ShellBusEvent =
  /** A shell hook of EA's `TheShellHookNames` (`ShellSkirmishOpened` ...). */
  | { kind: 'hook'; name: string }
  /** The loading or score screen came up; `side` is the skirmish choice of the local player (`usa`, `china`, `gla`). */
  | { kind: 'screen'; screen: 'loading' | 'score'; side: string };

class ShellBus {
  private readonly handlers = new Set<(e: ShellBusEvent) => void>();
  emit(e: ShellBusEvent): void { for (const h of [...this.handlers]) h(e); }
  on(handler: (e: ShellBusEvent) => void): () => void {
    this.handlers.add(handler);
    return () => { this.handlers.delete(handler); };
  }
  get listeners(): number { return this.handlers.size; }
}

export const shellBus = new ShellBus();
