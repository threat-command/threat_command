// "Play from this server's install" (docs/plans/release-prep.md section 4, R6): a PUBLIC build compiles the whole path out, so a public host cannot offer or probe a server's Zero Hour
// install; a PRIVATE build (GEN_PRIVATE_BUILD=1, what scripts/game-service.sh sets) keeps it. Both are built for real into temp folders, so this is the shipped shape and not a reading
// of the source (the same way as buildBundle.test.ts).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const dirs: string[] = [];

/** Every JS chunk of a game build, joined. `privateBuild` sets the flag; the public build runs with it removed from the environment. */
function build(privateBuild: boolean): string {
  const out = mkdtempSync(join(tmpdir(), privateBuild ? 'gen-bundle-private-' : 'gen-bundle-public-'));
  dirs.push(out);
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production' };
  delete env.GEN_PRIVATE_BUILD;
  if (privateBuild) env.GEN_PRIVATE_BUILD = '1';
  execFileSync('npx', ['vite', 'build', 'apps/game', '--outDir', out, '--emptyOutDir'], { shell: process.platform === 'win32', cwd: repo, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024, timeout: 240_000, env });
  const assets = join(out, 'assets');
  return readdirSync(assets).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(assets, f), 'utf8')).join('\n');
}

let publicJs = '';
let privateJs = '';
beforeAll(() => { publicJs = build(false); privateJs = build(true); }, 600_000);
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

// The probe's route, the front door's button label and its hook, and the status request: each is a literal that only the server-install path holds.
const PROBES = ['/__gen/data/', '__gen/data/status', "Play from this server's install", 'server-install', 'fd-server-note'];

describe('the server-install path in a build', () => {
  it('a public build contains none of it: no probe route, no button, no hook', () => {
    expect(publicJs.length).toBeGreaterThan(1_000_000); // the build really ran and is the whole game
    for (const needle of PROBES) expect(publicJs.includes(needle), needle).toBe(false);
  });

  it('a private build keeps all of it', () => {
    expect(privateJs.length).toBeGreaterThan(1_000_000);
    for (const needle of PROBES) expect(privateJs.includes(needle), needle).toBe(true);
  });
});
