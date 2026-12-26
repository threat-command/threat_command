// Minimal argument parsing shared by the release gates.
// Flags: --require-fingerprint, --install <dir>, --rev <range>, --help.

import { stat } from 'node:fs/promises';

export function parseArgs(argv) {
  const opts = { positional: [], requireFingerprint: false, install: null, rev: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--require-fingerprint') opts.requireFingerprint = true;
    else if (a === '--install') opts.install = requireValue(argv, ++i, a);
    else if (a === '--rev') opts.rev = requireValue(argv, ++i, a);
    else if (a === '-h' || a === '--help') opts.help = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else opts.positional.push(a);
  }
  return opts;
}

function requireValue(argv, i, flag) {
  if (i >= argv.length || argv[i].startsWith('--')) throw new Error(`${flag} needs a value`);
  return argv[i];
}

/**
 * The install directory for the byte fingerprint: --install, else GEN_ZH_DATA, else null (skipped).
 * A value that is set but is not a directory is an error, not a skip: it means the wrong path.
 */
export async function resolveInstall(opts, env = process.env) {
  const raw = (opts.install ?? env.GEN_ZH_DATA ?? '').trim();
  if (raw === '') return null;
  let st;
  try {
    st = await stat(raw);
  } catch {
    throw new Error(`install path does not exist: ${raw} (GEN_ZH_DATA or --install)`);
  }
  if (!st.isDirectory()) throw new Error(`install path is not a directory: ${raw}`);
  return raw;
}
