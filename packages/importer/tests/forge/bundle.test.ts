// forge.bundle: the vendored single-file bundle (decision M7-D5) builds twice to the same bytes, loads, works, and its declarations stand alone.
// This runs `scripts/build-forge-bridge.mjs --check`; the script is the specification (see its header).
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('forge.bundle', () => {
  it('node scripts/build-forge-bridge.mjs --check passes: reproducible, the API loads and works, declarations are self-contained', () => {
    // `--out` switches off the "is dist/forge-bridge stale" check, which depends on what a developer built last, not on the code
    const out = execFileSync(process.execPath, [join(root, 'scripts/build-forge-bridge.mjs'), '--check', '--out', join(tmpdir(), 'forge-bridge-test-out')], { cwd: root, encoding: 'utf8', timeout: 120_000 });
    expect(out).toMatch(/forge-bridge: check ok \(\d+ bytes, sha256 [0-9a-f]{12}, reproducible, API 7 names, declarations self-contained, smoke ok\)/);
  }, 150_000);
});
