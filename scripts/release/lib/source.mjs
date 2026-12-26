// File sources for the release gates.
//
// treeEntries(dir): every file under a directory. The root's .git is git metadata and is skipped.
// A .git anywhere below the root is a repository inside the tree: it is yielded as a refused entry
// (refused: 'nested-git') and not descended into, so the gates can report it. Symlinks are yielded
// with symlink: true, so a check can refuse them. Nothing is filtered by .gitignore: a release tree
// is what is on disk, and the gates judge all of it.
//
// gitEntries(repo, rev): the blobs reachable from a git revision range, one entry per (blob, path)
// pair the blob appears under in any commit's diff. A blob that was once committed as zz.ini and
// later renamed to a.txt is yielded under both paths, so path and extension rules see every name it
// has carried. Deleted paths are not yielded: the blob is judged under the names it had while present.
//
// Entry shape (both sources):
//   { path, size, symlink, refused, read(), head(n), tail(n) }
// read/head/tail return Buffers and may be called more than once. Consumers must skip symlink and
// refused entries before reading them (both throw).

import { spawn, execFile } from 'node:child_process';
import { open, readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

function run(cmd, args, { input, maxBuffer = 1 << 30 } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = execFile(cmd, args, { encoding: 'buffer', maxBuffer }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} ${args.join(' ')}: ${err.message}\n${stderr.toString('utf8')}`));
      else resolvePromise(stdout);
    });
    if (input !== undefined) child.stdin.end(input);
  });
}

function memoRead(load) {
  let cached = null;
  return () => {
    if (!cached) cached = load();
    return cached;
  };
}

async function fileEntry(abs, path) {
  const { size } = await stat(abs);
  const read = memoRead(() => readFile(abs));
  return {
    path,
    size,
    symlink: false,
    refused: null,
    read,
    async head(n) {
      const fh = await open(abs, 'r');
      try {
        const buf = Buffer.alloc(Math.min(n, size));
        const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
        return buf.subarray(0, bytesRead);
      } finally {
        await fh.close();
      }
    },
    async tail(n) {
      const fh = await open(abs, 'r');
      try {
        const len = Math.min(n, size);
        const buf = Buffer.alloc(len);
        const { bytesRead } = await fh.read(buf, 0, len, size - len);
        return buf.subarray(0, bytesRead);
      } finally {
        await fh.close();
      }
    },
  };
}

// An entry with no readable content: a symlink, or a refused path such as a nested .git.
function unreadable(path, { symlink = false, refused = null }) {
  const fail = () => {
    throw new Error(`entry has no content to read: ${path}`);
  };
  return { path, size: 0, symlink, refused, read: fail, head: fail, tail: fail };
}

/** Every file under `dir` (sorted, depth-first). The root's .git is skipped; a nested .git is refused. */
export async function* treeEntries(dir) {
  const base = resolve(dir);
  if (!(await stat(base)).isDirectory()) throw new Error(`not a directory: ${dir}`);
  const pending = [''];
  while (pending.length > 0) {
    const rel = pending.pop();
    const dirents = (await readdir(rel ? join(base, rel) : base, { withFileTypes: true }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const d of dirents) {
      const path = rel ? `${rel}/${d.name}` : d.name;
      if (d.name === '.git') {
        if (rel === '') continue;
        yield unreadable(path, { refused: 'nested-git' });
        continue;
      }
      if (d.isSymbolicLink()) yield unreadable(path, { symlink: true });
      else if (d.isDirectory()) pending.push(path);
      else if (d.isFile()) yield await fileEntry(join(base, path), path);
    }
  }
}

/** Minimal sequential reader over one long-running `git cat-file --batch`. */
class CatFile {
  constructor(repo) {
    this.child = spawn('git', ['-C', repo, 'cat-file', '--batch'], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.buf = Buffer.alloc(0);
    this.ended = false;
    this.wake = null;
    this.stderr = '';
    this.queue = Promise.resolve();
    this.child.stderr.on('data', (c) => { this.stderr += c; });
    this.child.stdout.on('data', (c) => {
      this.buf = this.buf.length === 0 ? c : Buffer.concat([this.buf, c]);
      this.poke();
    });
    this.child.stdout.on('end', () => {
      this.ended = true;
      this.poke();
    });
  }

  poke() {
    const w = this.wake;
    this.wake = null;
    if (w) w();
  }

  async more() {
    if (this.ended) throw new Error(`git cat-file ended early: ${this.stderr}`);
    await new Promise((r) => { this.wake = r; });
  }

  async line() {
    let i;
    while ((i = this.buf.indexOf(0x0a)) < 0) await this.more();
    const s = this.buf.subarray(0, i).toString('utf8');
    this.buf = this.buf.subarray(i + 1);
    return s;
  }

  async bytes(n) {
    while (this.buf.length < n + 1) await this.more();
    const out = Buffer.from(this.buf.subarray(0, n));
    this.buf = this.buf.subarray(n + 1);
    return out;
  }

  read(sha) {
    const job = this.queue.then(async () => {
      this.child.stdin.write(`${sha}\n`);
      const header = (await this.line()).split(' ');
      if (header.length < 3 || header[1] === 'missing') throw new Error(`git object missing: ${sha}`);
      return this.bytes(Number(header[2]));
    });
    this.queue = job.catch(() => {});
    return job;
  }

  close() {
    this.child.stdin.end();
  }
}

/**
 * (blob sha, path) pairs for every non-deleted path that a commit in `rev` adds, modifies, renames
 * or copies to. `git log --raw -z` lists each commit's diff against its first parent, so every blob
 * in every reachable tree appears at least once, under each path it was given.
 */
export function parseRawLog(out) {
  const parts = out.toString('utf8').split('\0');
  const pairs = [];
  let i = 0;
  while (i < parts.length) {
    const meta = parts[i++];
    if (!meta.startsWith(':')) continue; // trailing empty token after the last record
    // meta: ":<srcmode> <dstmode> <srcsha> <dstsha> <status>"
    const [, dstMode, , dstSha, status] = meta.split(' ');
    const n = status[0] === 'R' || status[0] === 'C' ? 2 : 1;
    const paths = parts.slice(i, i + n);
    i += n;
    if (dstMode === '000000') continue; // a deletion: the blob is not present in this commit
    pairs.push({ sha: dstSha, path: paths[paths.length - 1] });
  }
  return pairs;
}

/** Blobs reachable from `rev` (default --all) in `repo`, one entry per path they appear under. */
export async function* gitEntries(repo, rev = '--all') {
  const log = await run('git', [
    '-C', repo, 'log', rev, '--root', '--raw', '-z', '--no-abbrev', '--format=', '--diff-merges=first-parent',
  ]);
  const pairs = parseRawLog(log);
  const seen = new Set();
  const unique = pairs.filter((p) => {
    const key = `${p.sha}\0${p.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const shas = [...new Set(unique.map((p) => p.sha))];
  const sizes = new Map();
  if (shas.length > 0) {
    const info = await run('git', ['-C', repo, 'cat-file', '--batch-check'], { input: `${shas.join('\n')}\n` });
    for (const line of info.toString('utf8').split('\n')) {
      const [sha, type, size] = line.split(' ');
      if (type === 'blob') sizes.set(sha, Number(size));
    }
  }
  const cat = new CatFile(repo);
  const reads = new Map(); // sha -> memoised read, shared by every path the blob appears under
  const readBlob = (sha) => {
    if (!reads.has(sha)) reads.set(sha, memoRead(() => cat.read(sha)));
    return reads.get(sha)();
  };
  try {
    for (const { sha, path } of unique) {
      if (!sizes.has(sha)) continue; // not a blob (a submodule commit)
      yield {
        path,
        size: sizes.get(sha),
        symlink: false,
        refused: null,
        read: () => readBlob(sha),
        async head(n) { return (await readBlob(sha)).subarray(0, n); },
        async tail(n) { const b = await readBlob(sha); return b.subarray(Math.max(0, b.length - n)); },
      };
    }
  } finally {
    cat.close();
  }
}
