import { decodeLatin1 } from '../binary/text';

/**
 * Decodes INI bytes as latin1 (one char per byte), so every byte survives a round trip.
 * Stock Zero Hour INI is plain ASCII with CRLF line ends; this never fails on other bytes.
 */
export function decodeIniText(bytes: Uint8Array): string {
  return decodeLatin1(bytes);
}

/**
 * Splits one INI line into tokens the way `INI::readLine` plus `strtok(m_seps)` do:
 * everything from the first ';' is a comment, and any char below 0x21 (space, tab, CR, control
 * bytes) or '=' separates tokens, so the '=' in `Key = Value` is optional. Case is kept.
 */
export function tokenizeIniLine(raw: string): string[] {
  const semi = raw.indexOf(';');
  const line = semi === -1 ? raw : raw.slice(0, semi);
  const tokens: string[] = [];
  let start = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    const sep = c <= 0x20 || c === 0x3d;
    if (sep) {
      if (start !== -1) {
        tokens.push(line.slice(start, i));
        start = -1;
      }
    } else if (start === -1) {
      start = i;
    }
  }
  if (start !== -1) tokens.push(line.slice(start));
  return tokens;
}
