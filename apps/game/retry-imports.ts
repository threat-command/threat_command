// A dynamic import() whose download failed is remembered by the browser for the life of the page: asking again for the same URL is refused without a request, so a
// connection cut of a few seconds during a load left that file unavailable until a reload (Babylon's shaders and material modules, every `?url` glob entry). In a build,
// each import() of a chunk goes through the function below, which asks under a new URL (`?retry=N`) once the plain one is refused.
import type { Plugin } from 'vite';

/**
 * The browser side, as source text because it is written into the chunks. `load` imports a URL, `wait` pauses. Only a failed download is retried; a module that
 * throws while it runs fails at once. The plain URL is tried first every time, so a browser that does forget a failure never ends up with two copies of a module.
 * A chunk whose own static import failed cannot be had this way (that import is remembered too): the retries run out and the caller offers Reload.
 */
export const RETRY_IMPORT_SOURCE = `(load, wait) => {
  const pauses = [500, 2000, 5000, 10000];
  const unfetched = /dynamically imported module|importing a module script failed/i;
  const spent = new Map(), good = new Map();
  return async (path, base) => {
    const url = new URL(path, base).href;
    for (let tries = 0; ; tries++) {
      let failure;
      const known = good.get(url);
      if (known !== undefined) return load(known);
      try { return await load(url); } catch (e) { if (!unfetched.test(String(e && e.message))) throw e; failure = e; }
      const n = spent.get(url) || 0;
      if (n > 0) {
        const other = url + '?retry=' + n;
        try { const m = await load(other); good.set(url, other); return m; } catch (e) {
          if (!unfetched.test(String(e && e.message))) throw e;
          failure = e;
          if (spent.get(url) === n) spent.set(url, n + 1);
        }
      } else spent.set(url, 1);
      if (tries >= pauses.length) throw failure;
      await wait(pauses[tries]);
    }
  };
}`;

/** `import(` of a relative chunk, as the bundler writes it. */
const CHUNK_IMPORT = /(?<![.\w$])import\((?=\s*(["'`])\.\.?\/[^"'`$]+?\.js\1\s*\))/g;

/** A chunk's code with its chunk imports sent through the retry; null when it has none. The new name is as long as `import(`, so the source map stays true. */
export function withRetriedImports(code: string): string | null {
  const next = code.replace(CHUNK_IMPORT, '__tcI_(');
  if (next === code) return null;
  const helper = `function __tcI_(p){return(globalThis.__tcImport||(globalThis.__tcImport=(${RETRY_IMPORT_SOURCE})((u)=>import(u),(ms)=>new Promise((r)=>setTimeout(r,ms)))))(p,import.meta.url)}\n`;
  const map = next.lastIndexOf('\n//# sourceMappingURL=');
  return map < 0 ? `${next}\n${helper}` : `${next.slice(0, map + 1)}${helper}${next.slice(map + 1)}`;
}

/** After Vite's own `generateBundle` (`order: 'post'`), which finds the `import()`s to write their preload lists. */
export function retryImportsPlugin(): Plugin {
  return {
    name: 'gen-retry-imports',
    apply: 'build',
    enforce: 'post',
    augmentChunkHash: () => RETRY_IMPORT_SOURCE,
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type !== 'chunk') continue;
          const code = withRetriedImports(file.code);
          if (code !== null) file.code = code;
        }
      },
    },
  };
}
