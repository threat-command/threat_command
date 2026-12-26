// AWS Signature Version 4 for the S3-compatible API (Cloudflare R2 uses region `auto`). Written here with node:crypto so the tools add no dependency.
// tests/sigv4.test.ts checks it against the signed example in the S3 documentation.
import { createHash, createHmac } from 'node:crypto';

export interface SigV4Input {
  method: string;
  url: URL;
  /** Headers to send and sign, names in any case. `host` and `x-amz-date` are added here. */
  headers: Record<string, string>;
  /** The payload's SHA-256 in hex, or `UNSIGNED-PAYLOAD`. Sent as `x-amz-content-sha256`. */
  payloadSha256: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  service: string;
  now: Date;
}

const hex = (b: Buffer): string => b.toString('hex');
const sha256hex = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');
const hmac = (key: Buffer | string, s: string): Buffer => createHmac('sha256', key).update(s, 'utf8').digest();

/** The amz date (`20130524T000000Z`) and the date stamp (`20130524`). */
export function amzDates(now: Date): { amzDate: string; dateStamp: string } {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}

/** Returns every header to send: the input headers plus host, x-amz-date, x-amz-content-sha256 and authorization. */
export function signV4(i: SigV4Input): Record<string, string> {
  const { amzDate, dateStamp } = amzDates(i.now);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(i.headers)) headers[k.toLowerCase()] = v.trim();
  headers.host = i.url.host;
  headers['x-amz-date'] = amzDate;
  headers['x-amz-content-sha256'] = i.payloadSha256;
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n]}\n`).join('');
  const signedHeaders = names.join(';');
  const query = [...i.url.searchParams.entries()].sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : av > bv ? 1 : 0) : a < b ? -1 : 1));
  const canonicalQuery = query.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const canonicalRequest = [i.method, i.url.pathname || '/', canonicalQuery, canonicalHeaders, signedHeaders, i.payloadSha256].join('\n');
  const scope = `${dateStamp}/${i.region}/${i.service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${i.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, i.region);
  const kService = hmac(kRegion, i.service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = hex(hmac(kSigning, stringToSign));
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${i.accessKeyId}/${scope},SignedHeaders=${signedHeaders},Signature=${signature}` };
}
