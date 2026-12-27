// What the report dialog says when the drop box answers 429 (its daily limit): the server was reached, so it must not be called unreachable. The package's dialog is stood
// in for, to press Send without a DOM.
import { MemoryOutboxStore, Outbox, createReporter } from '@report-intake/reporter';
import sodium from 'libsodium-wrappers';
import { describe, expect, it, vi } from 'vitest';
import type { DialogOptions } from '../../../packages/reporter/src/dialog';

const dialog = vi.hoisted(() => ({ options: null as unknown }));
vi.mock('../../../packages/reporter/src/dialog', () => ({ openReportDialog: (o: unknown) => { dialog.options = o; return {}; } }));

describe('a report over the send limit', () => {
  it('says the limit is reached and keeps the report to send later', async () => {
    await sodium.ready;
    const publicKey = sodium.to_base64(sodium.crypto_box_keypair().publicKey, sodium.base64_variants.ORIGINAL);
    const outbox = new Outbox(new MemoryOutboxStore());
    const reporter = createReporter(
      { app: 'threat_command', appVersion: '1', commit: 'abc', platform: 'test', categories: [{ id: 'ui', label: 'UI' }], endpoint: 'https://reports.example/v1/reports', publicKey, keyId: 1, signingKey: 'ab'.repeat(32), capture: async () => ({ png: new Uint8Array([1]), width: 1, height: 1 }) },
      { outbox, fetch: (async () => new Response('{}', { status: 429 })) as typeof fetch },
    );
    await reporter.open();
    const said = await (dialog.options as DialogOptions).onSend({ kind: 'bug', category: 'ui', notes: 'x', email: '', screenshot: new Uint8Array([1]), annotated: null });
    expect(said.ok).toBe(true);
    expect(said.message).toContain('Report limit reached');
    expect(said.message).not.toContain('Could not reach');
    expect(await outbox.count()).toBe(1);
  });
});
