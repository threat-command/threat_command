/**
 * The VFS key for a path: lowercase, '\' to '/', runs of '/' collapsed, leading './' and '/' removed.
 * The game's directory tree is case-insensitive (keys are lowercased), so this is the identity of a file.
 */
export function normalizeVfsPath(p: string): string {
  let s = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  for (;;) {
    if (s.startsWith('./')) s = s.slice(2);
    else if (s.startsWith('/')) s = s.slice(1);
    else break;
  }
  return s;
}
