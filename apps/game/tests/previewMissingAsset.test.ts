// The game service serves the build with `vite preview` (scripts/game-service.sh). A build file that is not there must be a 404, not the app's HTML with 200: a page left open across a deploy
// then fails at once and offers Reload (src/boot/staleBuild.ts). The real vite.config.ts serves a tiny hand-written build folder on a free port.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer as createViteServer, preview } from 'vite';
import type { PreviewServer, ViteDevServer } from 'vite';

const freePort = (): Promise<number> => new Promise((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => done(port)); });
});

describe('vite preview of the game build', () => {
  const dist = mkdtempSync(join(tmpdir(), 'gen-preview-'));
  let server: PreviewServer;
  let base: string;

  beforeAll(async () => {
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), '<title>game</title>');
    writeFileSync(join(dist, 'mod.html'), '<title>mod</title>');
    writeFileSync(join(dist, 'assets/real.js'), 'export const real = 1;');
    const port = await freePort();
    const app = fileURLToPath(new URL('..', import.meta.url));
    server = await preview({ root: app, configFile: join(app, 'vite.config.ts'), logLevel: 'silent', build: { outDir: dist }, preview: { port } });
    base = `http://127.0.0.1:${port}`;
  }, 60_000);
  afterAll(async () => { await server?.close(); rmSync(dist, { recursive: true, force: true }); });

  const get = async (path: string): Promise<{ status: number; body: string }> => {
    const res = await fetch(base + path, { headers: { accept: '*/*' } });
    return { status: res.status, body: await res.text() };
  };

  it('answers 404 for a build file that is not there', async () => {
    for (const path of ['/assets/x.js', '/assets/x.js?v=1', '/assets/gone/y.css']) expect((await get(path)).status, path).toBe(404);
  });

  it('serves a real build file and both pages', async () => {
    expect(await get('/assets/real.js')).toEqual({ status: 200, body: 'export const real = 1;' });
    expect(await get('/')).toEqual({ status: 200, body: '<title>game</title>' });
    expect(await get('/mod.html')).toEqual({ status: 200, body: '<title>mod</title>' });
  });
});

// The service's fallback when the build fails (scripts/game-service.sh): the same page left open must get the same 404.
describe('vite dev server of the game', () => {
  let server: ViteDevServer;
  let base: string;

  beforeAll(async () => {
    const port = await freePort();
    const app = fileURLToPath(new URL('..', import.meta.url));
    server = await createViteServer({ root: app, configFile: join(app, 'vite.config.ts'), logLevel: 'silent', server: { port, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
    await server.listen();
    base = `http://127.0.0.1:${port}`;
  }, 60_000);
  afterAll(async () => { await server?.close(); });

  it('answers 404 for a build file, and still serves a page route', async () => {
    for (const path of ['/assets/x.js', '/assets/gone/y.css']) expect((await fetch(base + path, { headers: { accept: '*/*' } })).status, path).toBe(404);
    expect((await fetch(`${base}/some/page`, { headers: { accept: 'text/html' } })).status).toBe(200);
  });
});
