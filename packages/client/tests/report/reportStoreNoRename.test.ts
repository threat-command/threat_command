// Windows pass D2: the report store staged a folder and renamed it into place; on Windows that rename fails with EPERM (a folder with fresh files in it, or a taken name),
// so every POST was a 500. The store now claims the folder with mkdir and writes into it, and never renames. Here `rename` throws EPERM the way Windows does, on any OS.
import { mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async (orig) => {
  const real = await orig<typeof import('node:fs/promises')>();
  return { ...real, rename: async () => { throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' }); } };
});

import { createReportStoreHandler } from '../../src/dev/reportStorePlugin';
import { makeZip } from '../../src/report/zip';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const zip = (): Uint8Array => makeZip([
  { name: 'notes.md', data: enc('Tags: ui\n\nhello\n') }, { name: 'context.json', data: enc(JSON.stringify({ schema: 'gen.report/1', createdAt: '2026-10-21T12:00:00.000Z' })) },
  { name: 'screenshot.png', data: PNG }, { name: 'annotated.png', data: PNG }, { name: 'commands.json', data: enc('{"commands":[]}') },
]);

let dir: string;
let server: http.Server;
let port: number;
beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'gen-report-norename-')));
  const handler = createReportStoreHandler({ dir, extraHosts: [], allowedHosts: [] }, () => new Date(2026, 9, 21, 15, 30, 12));
  server = http.createServer((req, res) => { void handler(req, res, () => { res.statusCode = 418; res.end(); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(dir, { recursive: true, force: true });
});

function post(): Promise<{ status: number; body: string }> {
  const body = zip();
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/__gen/reports/', method: 'POST', headers: { 'Content-Length': body.length, 'X-Gen-Report-Write': '1', Origin: `http://127.0.0.1:${port}`, 'X-Gen-Report-Slug': 'win' } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

describe('report store when renaming a folder is refused (Windows EPERM)', () => {
  it('still writes the report, and the next one gets -2', async () => {
    const a = await post();
    expect(a.status).toBe(200);
    expect((JSON.parse(a.body) as { id: string }).id).toBe('20261021-153012-win');
    const b = await post();
    expect(b.status).toBe(200);
    expect((JSON.parse(b.body) as { id: string }).id).toBe('20261021-153012-win-2');
    expect(readdirSync(dir).sort()).toEqual(['20261021-153012-win', '20261021-153012-win-2']);
    expect(readdirSync(join(dir, '20261021-153012-win')).sort()).toEqual(['annotated.png', 'commands.json', 'context.json', 'notes.md', 'screenshot.png']);
  });
});
