// Hacking sounds' shared words (2050 game only): which upgrades are Firewalls, how a hack category names its announcer line, and the shape of the `hackEnded` event.
// Pure.

/** `u2050.Upgrade_FirewallI`, `Upgrade_FirewallII` and the Argent pair `Upgrade_MeshFirewallI`, `Upgrade_MeshFirewallII` (the ruleset's four Firewall upgrades). */
export const isFirewallUpgrade = (upgrade: string): boolean => /^[a-z][a-z0-9]*\.Upgrade_(Mesh)?FirewallI{1,2}$/.test(upgrade);

/** `u2050.Upgrade_ModeDefensive` / `Upgrade_ModeAggressive`: the hero mode a player is granted at tick 0 from the setup. It is a choice, not research: it never earns an "upgrade complete" line, for anyone. */
export const isModeGrant = (upgrade: string): boolean => /^[a-z][a-z0-9]*\.Upgrade_Mode(Defensive|Aggressive)$/.test(upgrade);

/** `defences` is `Defences`: the category as the announcer's event names it (`EvaArgent_HackedDefences`). Letters only; an empty category is ''. */
export const categoryWord = (category: string | undefined): string => {
  const c = (category ?? '').replace(/[^A-Za-z]/g, '');
  return c === '' ? '' : c[0]!.toUpperCase() + c.slice(1).toLowerCase();
};

/**
 * `hackEnded`: a hack on `target` by `by` has run its course (the sim's own clock, never the client's). Same visibility as `hackIncoming`: the two players in it. It is not
 * in the sim's `SimEvent` union yet (the core lane adds it); `cuesFor` reads it through this shape so the sound works the tick the sim starts to emit it.
 */
export interface HackEndedEvent { type: 'hackEnded'; tick: number; target: number; by: number; category: string }
export const asHackEnded = (e: { type: string }): HackEndedEvent | null => (e.type === 'hackEnded' ? (e as unknown as HackEndedEvent) : null);

/**
 * `u2050.Power_Hack`, `Power_MeshHack`, `Power_StreetHack`, `Power_WireHack`: the ruleset's hack powers (special power kind `hackPower`). Launching one raises its own `hack.launch`
 * cue from `hackIncoming` (the pack's `HackLaunch`), so the generic `power.initiate` of the same moment has no stand-in tone beside it.
 */
export const isHackPower = (power: string | undefined): boolean => power !== undefined && /^[a-z][a-z0-9]*\.Power_[A-Za-z]*Hack$/.test(power);

/** `u2050.Power_Blackout`: the Null Directive's Blackout. Its launch is voiced by `blackout.launch` (raised from `blackoutStarted`), so the generic `power.initiate` of the same moment gets no stand-in tone either. */
export const isBlackoutPower = (power: string | undefined): boolean => power !== undefined && /^[a-z][a-z0-9]*\.Power_Blackout$/.test(power);
