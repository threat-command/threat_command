import { deflateSync } from 'node:zlib';
import type { Deflate } from '@threat-command/formats';

/** zlib stream (RFC 1950) at level 9, for PNG encoding in the CLI. Deterministic for a given Node major. */
export const zlibDeflate: Deflate = (input) => new Uint8Array(deflateSync(input, { level: 9 }));
