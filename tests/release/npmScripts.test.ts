// Windows pass D4/D5: npm scripts that only worked in a POSIX shell (`NAME=1 cmd`, a literal "$GEN_ZH_DATA", an extensionless script run directly).
// They now go through `node`, which behaves the same on Windows and POSIX; these pin that no script depends on shell syntax.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inventoryArgs } from '../../scripts/inventory.mjs';
import { parseWithEnv } from '../../scripts/with-env.mjs';

const root = join(__dirname, '..', '..');
const scripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;

describe('package.json scripts are shell-neutral', () => {
  it('test:real, inventory and release:preflight start with node', () => {
    for (const name of ['test:real', 'inventory', 'release:preflight']) expect(scripts[name], name).toMatch(/^node /);
  });
  it('no script starts with NAME=value or uses $VAR', () => {
    for (const [name, cmd] of Object.entries(scripts)) {
      expect(cmd, name).not.toMatch(/^[A-Z_][A-Z0-9_]*=/);
      expect(cmd, name).not.toMatch(/\$[A-Za-z_{]/);
    }
  });
});

describe('with-env', () => {
  it('parses assignments and the command', () => {
    expect(parseWithEnv(['A=1', 'B=x=y', '--', 'node', '-e', '1'])).toEqual({ assign: { A: '1', B: 'x=y' }, command: ['node', '-e', '1'] });
  });
  it('rejects a missing command or a bad assignment', () => {
    expect(() => parseWithEnv(['A=1'])).toThrow('usage');
    expect(() => parseWithEnv(['A=1', '--'])).toThrow('usage');
    expect(() => parseWithEnv(['oops', '--', 'node'])).toThrow('NAME=value');
  });
  it('runs the command with the variable set', () => {
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'with-env.mjs'), 'TC_WITH_ENV=hello', '--', 'node', '-e', 'process.stdout.write(process.env.TC_WITH_ENV ?? "unset")'], { encoding: 'utf8' });
    expect(r.stdout).toBe('hello');
    expect(r.status).toBe(0);
  });
  it('passes the exit code through', () => {
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'with-env.mjs'), 'X=1', '--', 'node', '-e', 'process.exit(3)']);
    expect(r.status).toBe(3);
  });
});

describe('inventory', () => {
  it('builds the importer argv from GEN_ZH_DATA, including a Windows path', () => {
    expect(inventoryArgs({ GEN_ZH_DATA: 'C:\\Games\\Zero Hour' })).toEqual(['--import', 'tsx', 'packages/importer/src/cli.ts', 'inventory', '--data', 'C:\\Games\\Zero Hour', '--profile', 'stock', '--out', 'docs/plans']);
  });
  it('refuses to run without GEN_ZH_DATA rather than passing an empty or literal path', () => {
    expect(() => inventoryArgs({})).toThrow('GEN_ZH_DATA is not set');
    expect(() => inventoryArgs({ GEN_ZH_DATA: '' })).toThrow('GEN_ZH_DATA is not set');
  });
});
