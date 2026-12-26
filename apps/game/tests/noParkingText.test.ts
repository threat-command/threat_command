import { describe, expect, it } from 'vitest';
import { reasonText } from '../src/ui/controlBar';

describe('the refusal for a full airfield', () => {
  it('is said in words, not as the reason code', () => expect(reasonText('noParking')).toBe('The airfield is full'));
});
