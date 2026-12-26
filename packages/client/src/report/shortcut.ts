// The in-game issue reporter's shortcut: Cmd+Ctrl+B on macOS, Ctrl+Alt+B elsewhere.
// Matched on the physical key (`code` KeyB) so a layout where Option+B types another character still opens it, with `key` as the fallback for synthetic events.
// Neither combination is claimed by Chrome, Brave or Safari on macOS (checked against their menus and the macOS symbolic hotkeys, see LAST_CHAT.md).

export interface KeyLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** True on macOS and iPadOS-with-keyboard; `platform` is `navigator.userAgentData?.platform ?? navigator.platform`. */
export const isMacPlatform = (platform: string | undefined): boolean => /mac|iphone|ipad/i.test(platform ?? '');

export function isReportShortcut(e: KeyLike, mac: boolean): boolean {
  const b = e.code === 'KeyB' || ((e.code === undefined || e.code === '') && e.key.toLowerCase() === 'b');
  if (!b || e.shiftKey) return false;
  return mac ? e.metaKey && e.ctrlKey && !e.altKey : e.ctrlKey && e.altKey && !e.metaKey;
}

/** What the combination is called for the user, in the dialog hint and the docs. */
export const shortcutLabel = (mac: boolean): string => (mac ? 'Cmd+Ctrl+B' : 'Ctrl+Alt+B');
