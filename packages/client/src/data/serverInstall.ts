// The "play from this server's install" path (docs/plans/release-prep.md section 4): a host that holds a Zero Hour install serves it read-only at
// `/__gen/data/` (src/dev/devDataPlugin.ts) and the front door offers it. A PUBLIC build compiles all of that out; only a private build, made with
// GEN_PRIVATE_BUILD=1, keeps it. apps/game/vite.config.ts defines `__GEN_SERVER_INSTALL__` from that variable. Where nothing defines it (the viewer's dev
// server, unit tests that run the source directly) the path stays on, because those never ship.
declare const __GEN_SERVER_INSTALL__: boolean | undefined;

export const SERVER_INSTALL_ENABLED: boolean = typeof __GEN_SERVER_INSTALL__ === 'undefined' ? true : __GEN_SERVER_INSTALL__;

/** The base URL of one directory of the server's install: `zh`, `base`, or a content set id. Only called once the status probe answered, which a public build never lets happen. */
export function devDataBase(origin: string, dir: string): string {
  if (!SERVER_INSTALL_ENABLED) throw new Error('this build has no server install');
  return `${origin}/__gen/data/${dir}/`;
}
