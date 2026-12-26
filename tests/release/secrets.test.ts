import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkSecretsDir, checkSecretsHistory } from '../../scripts/release/lib/secrets.mjs';
import { ALNUM, distinctRun, gitIn, haveBetterleaks, makeDir, removeDir, syntheticApiKey, tree, writeTree } from './fixtures.ts';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const HAVE = haveBetterleaks();
if (!HAVE) {
  console.warn('[release] SKIPPED check-secrets positive tests: betterleaks is not installed (brew install betterleaks). The fail-closed test still runs.');
}

describe('check-secrets fails closed', () => {
  it('reports an error, not a pass, when betterleaks cannot be run', async () => {
    const prior = process.env.BETTERLEAKS;
    process.env.BETTERLEAKS = '/nonexistent/betterleaks-for-test';
    try {
      const t = await tree({ 'a.txt': 'x' });
      cleanups.push(t.cleanup);
      await expect(checkSecretsDir(t.dir)).rejects.toThrow('cannot run');
    } finally {
      if (prior === undefined) delete process.env.BETTERLEAKS;
      else process.env.BETTERLEAKS = prior;
    }
  });
});

/**
 * A stand-in betterleaks: writes `report` (null: writes nothing) to the -r path, prints `stderr`, and exits
 * with `exitCode`. Lets each bad-scan case run without the real binary.
 */
async function withFakeBetterleaks(
  report: string | null,
  exitCode: number,
  stderr: string,
  body: () => Promise<void>,
): Promise<void> {
  const dir = await makeDir('tc-fake-betterleaks-');
  cleanups.push(() => removeDir(dir));
  // a node script, so the stand-in runs on every OS; Windows reaches it through a .cmd wrapper (check-secrets runs .cmd/.bat files through the shell)
  const script = join(dir, 'betterleaks.mjs');
  await writeFile(script, [
    '#!/usr/bin/env node',
    "import { writeFileSync } from 'node:fs';",
    'const a = process.argv.slice(2);',
    "const i = a.indexOf('-r');",
    `if (i >= 0 && ${JSON.stringify(report !== null)}) writeFileSync(a[i + 1], ${JSON.stringify(report ?? '')});`,
    stderr ? `process.stderr.write(${JSON.stringify(`${stderr}\n`)});` : '',
    `process.exit(${exitCode});`,
    '',
  ].join('\n'), { mode: 0o755 });
  let bin = script;
  if (process.platform === 'win32') {
    bin = join(dir, 'betterleaks.cmd');
    await writeFile(bin, `@"${process.execPath}" "${script}" %*\r\n`);
  }
  const prior = process.env.BETTERLEAKS;
  process.env.BETTERLEAKS = bin;
  try {
    await body();
  } finally {
    if (prior === undefined) delete process.env.BETTERLEAKS;
    else process.env.BETTERLEAKS = prior;
  }
}

describe('check-secrets: a scan that did not complete is a failure, not a clean result', () => {
  it('fails when betterleaks exits non-zero, even with a report that lists nothing', async () => {
    await withFakeBetterleaks('[]', 2, 'config: unknown key', async () => {
      const t = await tree({ 'a.txt': 'x' });
      cleanups.push(t.cleanup);
      await expect(checkSecretsDir(t.dir)).rejects.toThrow('exited 2');
      await expect(checkSecretsDir(t.dir)).rejects.toThrow('config: unknown key');
    });
  });

  it('fails when betterleaks exits 0 but writes an empty report', async () => {
    await withFakeBetterleaks('', 0, '', async () => {
      const t = await tree({ 'a.txt': 'x' });
      cleanups.push(t.cleanup);
      await expect(checkSecretsDir(t.dir)).rejects.toThrow('not JSON');
    });
  });

  it('fails when betterleaks exits 0 but writes no report at all', async () => {
    await withFakeBetterleaks(null, 0, '', async () => {
      const t = await tree({ 'a.txt': 'x' });
      cleanups.push(t.cleanup);
      await expect(checkSecretsDir(t.dir)).rejects.toThrow('wrote no report');
    });
  });

  it('fails when betterleaks writes null but exits non-zero (null is accepted only with exit 0)', async () => {
    await withFakeBetterleaks('null', 1, 'boom', async () => {
      const t = await tree({ 'a.txt': 'x' });
      cleanups.push(t.cleanup);
      await expect(checkSecretsDir(t.dir)).rejects.toThrow('exited 1');
    });
  });

  it('fails when the report is an object rather than a list', async () => {
    await withFakeBetterleaks('{"error":"x"}', 0, '', async () => {
      const t = await tree({ 'a.txt': 'x' });
      cleanups.push(t.cleanup);
      await expect(checkSecretsDir(t.dir)).rejects.toThrow('neither a list nor null');
    });
  });

  it('passes when betterleaks exits 0 and writes null, the one clean spelling of no findings', async () => {
    await withFakeBetterleaks('null', 0, '', async () => {
      const t = await tree({ 'a.txt': 'x' });
      cleanups.push(t.cleanup);
      const r = await checkSecretsDir(t.dir);
      expect(r.status).toBe('pass');
      expect(r.findings).toEqual([]);
    });
  });
});

describe.skipIf(!HAVE)('check-secrets: planted violations fail, shaped false positives pass', () => {
  it('flags a planted vendor token shape', async () => {
    const token = `ghp_${distinctRun(36, ALNUM, 11)}`;
    const t = await tree({ 'src/config.ts': `export const token = "${token}";\n` });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.status).toBe('fail');
    expect(r.findings).toEqual([expect.objectContaining({ rule: 'github-pat', path: 'src/config.ts:1' })]);
    expect(JSON.stringify(r)).not.toContain(token);
  });

  it('flags a planted generic API key', async () => {
    const t = await tree({ 'src/client.ts': `const api_key = "${syntheticApiKey()}";\n` });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.findings.map((f) => f.rule)).toEqual(['generic-api-key']);
  });

  // Built from fixed-entropy runs (distinctRun) and starting with a letter, so the kebab shape the allowlist used to carry
  // (^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$) would have matched each one.
  it('flags a UUID-shaped key that starts with a letter (the old kebab allowlist hid these)', async () => {
    const hex = '0123456789abcdef';
    const uuid = [distinctRun(1, 'abcdef', 2), distinctRun(7, hex, 3), distinctRun(4, hex, 9), distinctRun(4, hex, 1), distinctRun(4, hex, 12), distinctRun(12, hex, 5)].join('-');
    const t = await tree({ 'src/client.ts': `const api_key = "${uuid}";\n` });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.findings.map((f) => f.rule)).toEqual(['generic-api-key']);
  });

  it('flags a random hyphenated lowercase key (the old kebab allowlist hid these)', async () => {
    const lower = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const value = [distinctRun(6, lower, 4), distinctRun(6, lower, 14), distinctRun(6, lower, 20), distinctRun(6, lower, 29)].join('-');
    const t = await tree({ 'src/client.ts': `const api_key = "${value}";\n` });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.findings.map((f) => f.rule)).toEqual(['generic-api-key']);
  });

  it('passes the string-table and INI key shapes that the 2050 and Zero Hour data carry', async () => {
    const t = await tree({
      'content/packs/u2050-rules/ui/strings/en.json': JSON.stringify({
        'u2050.cmd_venompartisanriggeddoors.label': 'Rig the doors',
        'u2050.sentinel.ability.4': 'Sentinel',
      }, null, 1),
      'content/packs/u2050-rules/rules/objects.json': JSON.stringify({
        'pw.SignalScramble.e1': 1,
        'ab.VenomPartisanRiggedDoors.0': 2,
        'up.ScrapShrouds.0.1': 3,
      }, null, 1),
      'packages/importer/tests/ini.txt': 'VertexWaterXPosition1 = 4\nUse3WayTerrainBlends = 1\nCloseEnoughDist3D = 2\n',
      'scripts/notes.json': JSON.stringify({ scenario: 'zh.m6b-ai-usa-vs-nuke', rider: 'weaponRider1+weaponRider2', kind: 'float32-rounded', carry: 'carBomb+weaponRider3' }),
    });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.findings).toEqual([]);
    expect(r.status).toBe('pass');
  });

  it('does not let a tree planting its own .betterleaks.toml suppress a finding', async () => {
    const t = await tree({
      'src/client.ts': `const api_key = "${syntheticApiKey()}";\n`,
      '.betterleaks.toml': '[extend]\nuseDefault = true\n[[allowlists]]\npaths = [\'\'\'.*\'\'\']\n',
    });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.findings.map((f) => f.rule)).toContain('generic-api-key');
  });

  it('does not honour an inline gitleaks:allow comment or a planted .gitleaksignore', async () => {
    const key = syntheticApiKey();
    const t = await tree({
      'src/client.ts': `const api_key = "${key}"; // gitleaks:allow\n`,
      '.gitleaksignore': `${'x'.repeat(40)}\n`,
    });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.findings.map((f) => f.rule)).toContain('generic-api-key');
  });

  // The scanner reads an ignore file at the scan root whatever --gitleaks-ignore-path says. The
  // fingerprint is the real one (absolute path, rule, line): without the fix the finding vanishes and the gate passes.
  it.each(['.gitleaksignore', '.betterleaksignore'])('a %s at the tree root that lists the real finding fails the gate (the scanner honours it, so the file itself is the finding)', async (name) => {
    const t = await tree({ 'src/client.ts': `const api_key = "${syntheticApiKey()}";\n` });
    cleanups.push(t.cleanup);
    await writeTree(t.dir, { [name]: `${t.dir}/src/client.ts:generic-api-key:1\n` });
    const r = await checkSecretsDir(t.dir);
    expect(r.status).toBe('fail');
    expect(r.findings.map((f) => `${f.rule} ${f.path}`)).toEqual([`suppression-file ${name}`]);
  });

  it('a planted scanner config or nested ignore file fails the tree', async () => {
    const t = await tree({ 'src/a.ts': 'export const a = 1;\n', 'pkg/.gitleaksignore': 'x\n', '.betterleaks.toml': '[extend]\nuseDefault = true\n' });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.findings.map((f) => `${f.rule} ${f.path}`).sort()).toEqual(['suppression-file .betterleaks.toml', 'suppression-file pkg/.gitleaksignore']);
  });

  it('suppression file names match in any case (a case-insensitive filesystem reads them all)', async () => {
    const t = await tree({ '.GitLeaksIgnore': 'x\n', 'pkg/.BetterLeaks.TOML': 'x\n' });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.findings.map((f) => `${f.rule} ${f.path}`).sort()).toEqual(['suppression-file .GitLeaksIgnore', 'suppression-file pkg/.BetterLeaks.TOML']);
  });

  it('suppression file names match after Unicode folding: the Kelvin sign for "k" is still an ignore file', async () => {
    const kelvin = String.fromCodePoint(0x212a);
    // lower-casing alone folds the Kelvin sign; the long s (U+017F) and the fullwidth letters need NFKC
    const longS = String.fromCodePoint(0x17f);
    const wide = String.fromCodePoint(0xff47); // fullwidth g
    const t = await tree({ [`.gitlea${kelvin}signore`]: 'y\n', [`pkg/.betterlea${kelvin}s.toml`]: 'y\n', [`a/.gitleak${longS}ignore`]: 'y\n', [`b/.${wide}itleaksignore`]: 'y\n' });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.findings.map((f) => f.rule)).toEqual(['suppression-file', 'suppression-file', 'suppression-file', 'suppression-file']);
  });

  it('a history scan refuses a Kelvin-sign ignore file at the repository root', async () => {
    const dir = await makeDir('tc-secrets-ignore-kelvin-');
    cleanups.push(() => removeDir(dir));
    execFileSync('git', ['init', '-q', dir]);
    await writeTree(dir, { 'README.md': 'hello\n', [`.gitlea${String.fromCodePoint(0x212a)}signore`]: 'y\n' });
    gitIn(dir, ['add', '-A']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init']);
    const r = await checkSecretsHistory(dir, '--all');
    expect(r.findings.map((f) => f.rule)).toEqual(['suppression-file']);
  });

  it('a history scan refuses a mixed-case ignore file at the repository root', async () => {
    const dir = await makeDir('tc-secrets-ignore-case-');
    cleanups.push(() => removeDir(dir));
    execFileSync('git', ['init', '-q', dir]);
    await writeTree(dir, { 'README.md': 'hello\n', '.GitLeaksIgnore': 'x\n' });
    gitIn(dir, ['add', '-A']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init']);
    const r = await checkSecretsHistory(dir, '--all');
    expect(r.findings.map((f) => f.rule)).toEqual(['suppression-file']);
  });

  // The prefilter skips only the root's .git. A file named .git deeper down is scanned, and refused as well.
  it('flags a token in a file named .git below the root, and refuses that entry', async () => {
    const token = `ghp_${distinctRun(36, ALNUM, 17)}`;
    const t = await tree({ 'docs/.git': `${token}\n`, 'src/a.ts': 'export const a = 1;\n' });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.status).toBe('fail');
    expect(r.findings.map((f) => `${f.rule} ${f.path}`).sort()).toEqual(['github-pat docs/.git:1', 'nested-git docs/.git']);
    expect(JSON.stringify(r)).not.toContain(token);
  });

  it('a history scan refuses a repository whose root carries an ignore file', async () => {
    const dir = await makeDir('tc-secrets-ignore-');
    cleanups.push(() => removeDir(dir));
    execFileSync('git', ['init', '-q', dir]);
    await writeTree(dir, { 'README.md': 'hello\n', '.gitleaksignore': 'x\n' });
    gitIn(dir, ['add', '-A']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init']);
    const r = await checkSecretsHistory(dir, '--all');
    expect(r.findings.map((f) => f.rule)).toEqual(['suppression-file']);
  });

  // betterleaks' default path prefilter skips images (svg), lockfiles, node_modules and vendor folders.
  it('flags a token planted in an .svg, a lockfile, node_modules and a vendor folder', async () => {
    const token = `ghp_${distinctRun(36, ALNUM, 23)}`;
    const t = await tree({
      'public/logo.svg': `<svg xmlns="http://www.w3.org/2000/svg"><!-- ${token} --></svg>\n`,
      'package-lock.json': `{ "note": "${token}" }\n`,
      'node_modules/x/index.js': `const t = "${token}";\n`,
      'vendor/x.js': `const t = "${token}";\n`,
    });
    cleanups.push(t.cleanup);
    const r = await checkSecretsDir(t.dir);
    expect(r.findings.map((f) => `${f.rule} ${f.path}`).sort()).toEqual([
      'github-pat node_modules/x/index.js:1',
      'github-pat package-lock.json:1',
      'github-pat public/logo.svg:1',
      'github-pat vendor/x.js:1',
    ]);
    expect(JSON.stringify(r)).not.toContain(token);
  });

  it('scans the history of a repository and reports a key that was committed and removed', async () => {
    const dir = await makeDir('tc-secrets-history-');
    cleanups.push(() => removeDir(dir));
    execFileSync('git', ['init', '-q', dir]);
    await writeTree(dir, { 'src/client.ts': `const api_key = "${syntheticApiKey()}";\n` });
    gitIn(dir, ['add', '-A']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'add client']);
    gitIn(dir, ['rm', '-q', 'src/client.ts']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'remove client']);
    const r = await checkSecretsHistory(dir, '--all');
    expect(r.status).toBe('fail');
    expect(r.findings.map((f) => f.rule)).toContain('generic-api-key');
  });

  it('reports zero findings for a clean history', async () => {
    const dir = await makeDir('tc-secrets-clean-');
    cleanups.push(() => removeDir(dir));
    execFileSync('git', ['init', '-q', dir]);
    await writeTree(dir, { 'README.md': 'hello\n', 'content/rules.json': JSON.stringify({ 'pw.SignalScramble.e1': 1 }) });
    gitIn(dir, ['add', '-A']);
    gitIn(dir, ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init']);
    const r = await checkSecretsHistory(dir, '--all');
    expect(r.status).toBe('pass');
    expect(r.findings).toEqual([]);
  });
});
