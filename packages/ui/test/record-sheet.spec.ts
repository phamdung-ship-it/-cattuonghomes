import { describe, expect, it } from 'vitest';
import { writeThenDone } from '../src/components/record-sheet';

describe('writeThenDone', () => {
  it('hands the saved record to onDone so a new record can be opened', async () => {
    let got: unknown;
    await writeThenDone(async () => ({ id: 'new-id' }), undefined, (saved) => { got = saved; });
    expect(got).toEqual({ id: 'new-id' });
  });
});
