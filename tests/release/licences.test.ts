import { afterEach, describe, expect, it } from 'vitest';
import { checkLicences, packageNameOf } from '../../scripts/release/lib/licences.mjs';
import { tree } from './fixtures.ts';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const GPL3 = 'GNU GENERAL PUBLIC LICENSE\n                       Version 3, 29 June 2007\n\nText of the licence.\n';
const ALLOW = { '@babylonjs/core': 'Apache-2.0', 'babylonjs-gltf2interface': 'Apache-2.0' };

function lockfile(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': { name: 'root', dependencies: { '@babylonjs/core': '9.28.0' } },
      'apps/game': { name: '@threat-command/game', version: '0.1.0', dependencies: {} },
      'node_modules/@threat-command/sim': { resolved: 'packages/sim', link: true },
      'node_modules/@babylonjs/core': { version: '9.28.0', license: 'Apache-2.0' },
      'node_modules/babylonjs-gltf2interface': { version: '9.31.0', license: 'Apache-2.0', peer: true },
      'node_modules/typescript': { version: '7.0.2', license: 'Apache-2.0', dev: true },
      'node_modules/lightningcss': { version: '1.0.0', license: 'MPL-2.0', dev: true },
      ...extra,
    },
  }, null, 1);
}

const clean = (): Record<string, string> => ({
  'package.json': JSON.stringify({ name: 'root', license: 'GPL-3.0-or-later', private: true }),
  'apps/game/package.json': JSON.stringify({ name: '@threat-command/game', license: 'GPL-3.0-or-later' }),
  'packages/sim/package.json': JSON.stringify({ name: '@threat-command/sim', license: 'GPL-3.0-or-later' }),
  'LICENSE': GPL3,
  'NOTICE': 'Copyright 2025 Electronic Arts Inc. Derived from its GPL release.\n',
  'package-lock.json': lockfile(),
});

async function run(files: Record<string, string>) {
  const t = await tree(files);
  cleanups.push(t.cleanup);
  return checkLicences(t.dir, { allowlist: ALLOW });
}

describe('check-licences: a licensed tree passes', () => {
  it('passes a tree with licences, licence files and an allowlisted runtime lockfile', async () => {
    const r = await run(clean());
    expect(r.findings).toEqual([]);
    expect(r.status).toBe('pass');
  });

  it('ignores package.json files under node_modules', async () => {
    const r = await run({ ...clean(), 'node_modules/some-dep/package.json': JSON.stringify({ name: 'some-dep' }) });
    expect(r.status).toBe('pass');
  });

  it('reads the package name from a nested lockfile key', () => {
    expect(packageNameOf('node_modules/a/node_modules/@scope/b')).toBe('@scope/b');
  });
});

describe('check-licences: planted violations fail', () => {
  it('flags a package.json with no licence field', async () => {
    const r = await run({ ...clean(), 'packages/sim/package.json': JSON.stringify({ name: '@threat-command/sim' }) });
    expect(r.findings).toEqual([expect.objectContaining({ path: 'packages/sim/package.json', rule: 'package-licence' })]);
  });

  it('flags an empty licence field', async () => {
    const r = await run({ ...clean(), 'apps/game/package.json': JSON.stringify({ name: 'g', license: '  ' }) });
    expect(r.findings.map((f) => f.rule)).toContain('package-licence');
  });

  it('flags a missing LICENSE', async () => {
    const files = clean();
    delete (files as Record<string, string>).LICENSE;
    const r = await run(files);
    expect(r.findings).toEqual([expect.objectContaining({ path: 'LICENSE', rule: 'licence-file' })]);
  });

  it('flags a LICENSE that is not the GPL-3.0 text', async () => {
    const r = await run({ ...clean(), LICENSE: 'MIT License\n' });
    expect(r.findings).toEqual([expect.objectContaining({ path: 'LICENSE', rule: 'licence-file' })]);
  });

  it('flags a missing NOTICE', async () => {
    const files = clean();
    delete (files as Record<string, string>).NOTICE;
    const r = await run(files);
    expect(r.findings).toEqual([expect.objectContaining({ path: 'NOTICE', rule: 'licence-file' })]);
  });

  it('flags a shipped dependency that is not on the allowlist', async () => {
    const r = await run({
      ...clean(),
      'package-lock.json': lockfile({ 'node_modules/gpl-only-lib': { version: '1.0.0', license: 'GPL-2.0-only' } }),
    });
    expect(r.findings).toEqual([expect.objectContaining({ path: 'package-lock.json', rule: 'runtime-dependency' })]);
    expect(r.findings[0].detail).toContain('gpl-only-lib');
  });

  it('flags an installed package under our scope that is not a workspace link (the scope is no exemption)', async () => {
    const r = await run({
      ...clean(),
      'package-lock.json': lockfile({ 'node_modules/@threat-command/evil': { version: '1.0.0', license: 'GPL-2.0-only' } }),
    });
    expect(r.findings).toEqual([expect.objectContaining({ path: 'package-lock.json', rule: 'runtime-dependency' })]);
    expect(r.findings[0].detail).toContain('@threat-command/evil');
  });

  it('flags an allowlisted dependency whose lockfile licence changed', async () => {
    const r = await run({
      ...clean(),
      'package-lock.json': lockfile({ 'node_modules/@babylonjs/core': { version: '9.28.0', license: 'MIT' } }),
    });
    expect(r.findings).toEqual([expect.objectContaining({ rule: 'runtime-licence' })]);
  });

  it('flags a shipped dependency with no licence in the lockfile', async () => {
    const r = await run({
      ...clean(),
      'package-lock.json': lockfile({ 'node_modules/babylonjs-gltf2interface': { version: '9.31.0', peer: true } }),
    });
    expect(r.findings.map((f) => f.rule)).toContain('runtime-licence');
  });

  it('does not check dev-only packages, which are not shipped', async () => {
    const r = await run({
      ...clean(),
      'package-lock.json': lockfile({ 'node_modules/build-tool': { version: '1.0.0', license: 'GPL-2.0-only', dev: true } }),
    });
    expect(r.status).toBe('pass');
  });

  it('flags a missing lockfile, because runtime licences cannot then be verified', async () => {
    const files = clean();
    delete (files as Record<string, string>)['package-lock.json'];
    const r = await run(files);
    expect(r.findings).toEqual([expect.objectContaining({ path: 'package-lock.json', rule: 'lockfile' })]);
  });
});
