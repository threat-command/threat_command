// scripts/look-compare.mjs and scripts/look-capture.mjs end to end on synthetic PNGs in a temp dir (Look milestone phase 0). Nothing is written inside the repo.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodePng } from '@threat-command/formats';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const run = (script: string, args: string[]): { status: number | null; out: string } => {
  const r = spawnSync(process.execPath, [join(root, 'scripts', script), ...args], { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};

function png(w: number, h: number, shift = 0, flipLeft = false): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = ((x * 5 + y * 3 + (((x >> 2) + (y >> 2)) % 2) * 60) & 255);
      if (flipLeft && x < w / 2) v = 255 - v;
      data.set([Math.min(255, v + shift), Math.min(255, v + shift), Math.min(255, v + shift), 255], (y * w + x) * 4);
    }
  }
  return encodePng({ width: w, height: h, data });
}

describe('look-compare.mjs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'look-compare-'));
  const write = (name: string, bytes: Uint8Array): string => { const p = join(dir, name); writeFileSync(p, bytes); return p; };

  it('an identical capture passes (exit 0), a half-inverted one fails (exit 1) and leaves a diff image beside it', () => {
    const base = write('base.png', png(128, 96));
    const same = run('look-compare.mjs', [base, write('same.png', png(128, 96))]);
    expect(same.status).toBe(0);
    expect(same.out).toMatch(/^PASS ssim=1\.0000/);
    const bad = write('bad.png', png(128, 96, 0, true));
    const fail = run('look-compare.mjs', [base, bad]);
    expect(fail.status).toBe(1);
    expect(fail.out).toMatch(/^FAIL/);
    expect(existsSync(bad.replace(/\.png$/, '.diff.png'))).toBe(true);
  });

  it('a different size fails, a missing file and no arguments are usage errors (exit 2)', () => {
    const base = write('b2.png', png(64, 48));
    expect(run('look-compare.mjs', [base, write('c2.png', png(32, 24))]).status).toBe(1);
    expect(run('look-compare.mjs', [base, join(dir, 'nope.png')]).status).toBe(2);
    expect(run('look-compare.mjs', []).status).toBe(2);
  });

  it('--frame compares baseline/<id>.png with capture/<id>.png in the look dir', () => {
    const look = mkdtempSync(join(tmpdir(), 'look-dir-'));
    const cap = run('look-capture.mjs', ['save', 'f01-desert-afternoon', write('cap.png', png(1920, 1080)), '--dir', look]);
    expect(cap.status).toBe(0);
    expect(run('look-capture.mjs', ['approve', 'f01', '--dir', look]).status).toBe(0);
    const r = run('look-compare.mjs', ['--frame', 'f01-desert-afternoon', '--dir', look]);
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/^PASS/);
  });
});

describe('look-capture.mjs', () => {
  it('saves a PNG and a data URL, refuses a wrong size, and never writes inside the repo', () => {
    const look = mkdtempSync(join(tmpdir(), 'look-cap-'));
    const file = join(look, 'in.png');
    writeFileSync(file, png(1920, 1080));
    expect(run('look-capture.mjs', ['save', 'f02-crusaders-firing', file, '--dir', look]).status).toBe(0);
    expect(existsSync(join(look, 'capture/f02-crusaders-firing.png'))).toBe(true);
    const url = join(look, 'in.txt');
    writeFileSync(url, `data:image/png;base64,${Buffer.from(png(1920, 1080)).toString('base64')}\n`);
    expect(run('look-capture.mjs', ['save', 'f03-war-factory-burning', url, '--dir', look]).status).toBe(0);
    expect([...readFileSync(join(look, 'capture/f03-war-factory-burning.png')).subarray(0, 4)]).toEqual([137, 80, 78, 71]);
    const small = join(look, 'small.png');
    writeFileSync(small, png(640, 360));
    const refused = run('look-capture.mjs', ['save', 'f04-tank-death', small, '--dir', look]);
    expect(refused.status).toBe(1);
    expect(refused.out).toContain('expected 1920x1080');
    expect(existsSync(join(look, 'capture/f04-tank-death.png'))).toBe(false);
    expect(run('look-capture.mjs', ['save', 'f04-tank-death', small, '--size', '640x360', '--dir', look]).status).toBe(0);
  });

  it('list names all 16 frames and what exists; plan prints a URL with the render size; an unknown frame is a usage error', () => {
    const look = mkdtempSync(join(tmpdir(), 'look-list-'));
    const list = run('look-capture.mjs', ['list', '--dir', look]);
    expect(list.status).toBe(0);
    expect(list.out.trim().split('\n')).toHaveLength(16);
    expect(list.out).toContain('f13-control-bars');
    const plan = run('look-capture.mjs', ['plan', 'f13', '--base', 'http://127.0.0.1:7121']);
    expect(plan.status).toBe(0);
    expect(plan.out).toContain('http://127.0.0.1:7121/?dev-data=1&');
    expect(plan.out).toContain('res=1920x1080');
    expect(plan.out.match(/faction=(usa|china|gla)/g)).toHaveLength(3); // the three variants of the control bar frame
    expect(run('look-capture.mjs', ['plan', 'f99']).status).toBe(2);
  });
});
