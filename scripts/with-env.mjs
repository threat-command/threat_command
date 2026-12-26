// Runs a command with environment variables set, so an npm script means the same on Windows (cmd.exe has no `NAME=1 cmd`) and POSIX shells:
//
//   node scripts/with-env.mjs GEN_REAL_REQUIRED=1 -- node node_modules/vitest/vitest.mjs run <paths>
//
// `node` as the command means this node binary. No shell is involved, so arguments reach the command exactly as written.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Splits `argv` into the NAME=value assignments before `--` and the command after it. */
export function parseWithEnv(argv) {
  const sep = argv.indexOf('--');
  if (sep < 0 || sep === argv.length - 1) throw new Error('usage: with-env [NAME=value ...] -- <command> [args...]');
  const assign = {};
  for (const a of argv.slice(0, sep)) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(a);
    if (!m) throw new Error(`not a NAME=value assignment: ${a}`);
    assign[m[1]] = m[2];
  }
  return { assign, command: argv.slice(sep + 1) };
}

function main() {
  const { assign, command } = parseWithEnv(process.argv.slice(2));
  const [cmd, ...args] = command;
  const r = spawnSync(cmd === 'node' ? process.execPath : cmd, args, { stdio: 'inherit', env: { ...process.env, ...assign } });
  if (r.error) throw r.error;
  return r.status ?? 1;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { process.exitCode = main(); } catch (e) { console.error(`with-env: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 2; }
}
