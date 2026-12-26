// check-no-ea-data: no Electronic Arts game data, extracted or converted, in a release tree or history.
//
// Four checks (docs/plans/release-prep.md section 4):
//   1. path and extension denylist, plus symlinks (a link can point at an install);
//   2. container and media signatures (BIG archives, CSF string tables, Bink, WAV, MP3, DDS, TGA);
//   3. byte fingerprint against an install (GEN_ZH_DATA): an identical file, or an identical entry
//      inside one of its .big archives, is a hit. Skipped with a loud notice when GEN_ZH_DATA is unset;
//   4. converted-pack marker: pack.json with generator.name "gen-importer" or an id starting "zh-",
//      and index.json entries with such ids.

import { createHash } from 'node:crypto';
import { open, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { treeEntries } from './source.mjs';

export const NAME = 'no-ea-data';

export const DENIED_EXTENSIONS = new Set([
  '.big', '.w3d', '.dds', '.tga', '.ini', '.str', '.csf', '.wnd', '.map',
  '.bik', '.wav', '.mp3', '.exe', '.dll', '.scb',
]);

// Gitignored outputs that hold converted data (packs/) and the EA source reference clone (.ref/).
const DENIED_PATH = /^(?:packs|\.ref)(?:\/|$)/;

// Archive entries smaller than this collide by chance, so they are not fingerprinted.
export const MIN_FINGERPRINT_BYTES = 64;

export function signatureOf(head, tail) {
  if (head.length >= 4) {
    const m4 = head.subarray(0, 4).toString('latin1');
    if (m4 === 'BIGF' || m4 === 'BIG4') return 'BIG archive';
    if (m4 === ' FSC') return 'CSF string table';
    if (/^BIK[a-z]$/.test(m4)) return 'Bink video';
    if (m4 === 'DDS ') return 'DDS texture';
    if (m4 === 'RIFF' && head.length >= 12 && head.subarray(8, 12).toString('latin1') === 'WAVE') return 'WAV audio';
  }
  if (head.length >= 3 && head.subarray(0, 3).toString('latin1') === 'ID3') return 'MP3 (ID3 tag)';
  if (head.length >= 3 && isMpegFrameHeader(head)) return 'MPEG audio frame';
  if (tail.length >= 18 && tail.subarray(tail.length - 18).toString('latin1') === 'TRUEVISION-XFILE.\0') {
    return 'TGA (v2 footer)';
  }
  return null;
}

// MPEG audio frame sync with valid version, layer, bitrate and sample-rate fields.
function isMpegFrameHeader(head) {
  if (head[0] !== 0xff || (head[1] & 0xe0) !== 0xe0) return false;
  const version = (head[1] >> 3) & 3;
  const layer = (head[1] >> 1) & 3;
  const bitrate = head[2] >> 4;
  const rate = (head[2] >> 2) & 3;
  return version !== 1 && layer !== 0 && bitrate !== 0 && bitrate !== 15 && rate !== 3;
}

function packMarkerReason(name, json) {
  if (name === 'pack.json') {
    if (json?.generator?.name === 'gen-importer') return 'converted Zero Hour pack (generator gen-importer)';
    if (typeof json?.id === 'string' && json.id.startsWith('zh-')) return `converted Zero Hour pack (id ${json.id})`;
    return null;
  }
  if (name === 'index.json' && Array.isArray(json?.packs)) {
    const zh = json.packs.find((p) => typeof p?.id === 'string' && p.id.startsWith('zh-'));
    if (zh) return `index lists a converted Zero Hour pack (id ${zh.id})`;
  }
  return null;
}

async function readRange(abs, offset, length) {
  const fh = await open(abs, 'r');
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, offset);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/**
 * Index an install directory by size. Loose files and every entry of every BIG archive are
 * candidates. Hashing is lazy: a candidate is hashed only when a target file has its size.
 */
export async function indexInstall(installDir) {
  const bySize = new Map();
  let files = 0;
  let archives = 0;
  let entries = 0;
  const add = (size, candidate) => {
    if (size < MIN_FINGERPRINT_BYTES) return;
    if (!bySize.has(size)) bySize.set(size, []);
    bySize.get(size).push(candidate);
  };
  for await (const e of treeEntries(installDir)) {
    if (e.symlink || e.refused) continue;
    files++;
    const abs = join(installDir, e.path);
    add(e.size, { label: e.path, size: e.size, read: () => readFile(abs), hash: null });
    if (e.size < 16) continue;
    const magic = (await e.head(4)).toString('latin1');
    if (magic !== 'BIGF' && magic !== 'BIG4') continue;
    archives++;
    const data = await readFile(abs);
    const count = data.readUInt32BE(8);
    let off = 16;
    for (let i = 0; i < count; i++) {
      const offset = data.readUInt32BE(off);
      const size = data.readUInt32BE(off + 4);
      off += 8;
      const nul = data.indexOf(0, off);
      const name = data.subarray(off, nul).toString('latin1');
      off = nul + 1;
      entries++;
      add(size, {
        label: `${e.path}:${name}`,
        size,
        read: () => readRange(abs, offset, size),
        hash: null,
      });
    }
  }
  return { bySize, files, archives, entries, candidates: [...bySize.values()].reduce((n, l) => n + l.length, 0) };
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/**
 * Run the four checks over a source of entries (from treeEntries or gitEntries).
 * @param {AsyncIterable<object>} entries
 * @param {{ installDir?: string|null, requireFingerprint?: boolean }} opts
 */
export async function checkNoEaData(entries, { installDir = null, requireFingerprint = false } = {}) {
  const findings = [];
  const warnings = [];
  const fingerprint = { ran: false, reason: '' };
  let index = null;
  if (installDir) {
    index = await indexInstall(installDir);
    fingerprint.ran = true;
    fingerprint.reason = `${index.archives} archives, ${index.entries} entries, ${index.candidates} candidates >= ${MIN_FINGERPRINT_BYTES} B`;
  } else {
    fingerprint.reason = 'GEN_ZH_DATA is not set';
    const notice = 'byte fingerprint NOT RUN: GEN_ZH_DATA is not set. A clean result here does not cover '
      + 'EA files that were copied byte for byte. Run on hoth, where the install is, or pass --require-fingerprint.';
    warnings.push(notice);
  }
  if (requireFingerprint && !fingerprint.ran) {
    findings.push({ path: '(install)', rule: 'fingerprint-required', detail: 'the byte fingerprint was required but GEN_ZH_DATA is not set' });
  }

  let files = 0;
  for await (const e of entries) {
    files++;
    if (e.symlink) {
      findings.push({ path: e.path, rule: 'symlink', detail: 'symlinks are not allowed in a release tree (a link can point at an install)' });
      continue;
    }
    if (e.refused) {
      findings.push({ path: e.path, rule: e.refused, detail: 'a git repository inside the tree carries its own history, which the release gates do not judge' });
      continue;
    }
    if (DENIED_PATH.test(e.path)) {
      findings.push({ path: e.path, rule: 'path', detail: 'path is gitignored output or the EA source reference clone' });
    }
    const ext = extname(e.path).toLowerCase();
    if (DENIED_EXTENSIONS.has(ext)) {
      findings.push({ path: e.path, rule: 'extension', detail: `extension ${ext} is EA game data` });
    }

    if (e.size > 0) {
      const head = await e.head(32);
      const tail = await e.tail(18);
      const sig = signatureOf(head, tail);
      if (sig) findings.push({ path: e.path, rule: 'signature', detail: sig });
    }

    const base = e.path.split('/').pop();
    if ((base === 'pack.json' || base === 'index.json') && e.size > 0 && e.size < 4 * 1024 * 1024) {
      let json = null;
      try {
        json = JSON.parse((await e.read()).toString('utf8'));
      } catch {
        json = null;
      }
      const reason = packMarkerReason(base, json);
      if (reason) findings.push({ path: e.path, rule: 'pack-marker', detail: reason });
    }

    if (index && index.bySize.has(e.size)) {
      const candidates = index.bySize.get(e.size);
      const digest = sha256(await e.read());
      for (const c of candidates) {
        if (c.hash === null) c.hash = sha256(await c.read());
        if (c.hash === digest) {
          findings.push({ path: e.path, rule: 'fingerprint', detail: `byte-identical to install file ${c.label}` });
          break;
        }
      }
    }
  }

  return {
    name: NAME,
    status: findings.length > 0 ? 'fail' : 'pass',
    files,
    findings,
    warnings,
    fingerprint,
  };
}
