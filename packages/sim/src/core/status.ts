// Bit-set helpers for object status and model conditions (plan 5.1). Real (phase 0 kernel); owner: WP-A.

import { CONDITION_WORDS, STATUS_WORDS, conditionBit, statusBit } from '@threat-command/packs/sim';
import type { BitWords } from '../contracts';

export function newConditionBits(): BitWords {
  return new Uint32Array(CONDITION_WORDS);
}

export function newStatusBits(): BitWords {
  return new Uint32Array(STATUS_WORDS);
}

export function hasBit(words: BitWords, bit: number): boolean {
  return ((words[bit >>> 5] ?? 0) & (1 << (bit & 31))) !== 0;
}

export function setBit(words: BitWords, bit: number): void {
  const i = bit >>> 5;
  words[i] = (words[i] ?? 0) | (1 << (bit & 31));
}

export function clearBit(words: BitWords, bit: number): void {
  const i = bit >>> 5;
  words[i] = (words[i] ?? 0) & ~(1 << (bit & 31));
}

export function hasCondition(words: BitWords, name: string): boolean {
  return hasBit(words, conditionBit(name));
}

export function setCondition(words: BitWords, name: string, on = true): void {
  if (on) setBit(words, conditionBit(name));
  else clearBit(words, conditionBit(name));
}

export function hasStatus(words: BitWords, name: string): boolean {
  return hasBit(words, statusBit(name));
}

export function setStatus(words: BitWords, name: string, on = true): void {
  if (on) setBit(words, statusBit(name));
  else clearBit(words, statusBit(name));
}
