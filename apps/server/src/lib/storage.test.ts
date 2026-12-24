import { describe, expect, it } from 'vitest';
import { storageHeaders } from './storage';

describe('storageHeaders', () => {
  it('sends a legacy service_role JWT as apikey and Bearer token', () => {
    const jwt = ['header', 'payload', 'signature'].join('.'); // the JWT shape: three dot-separated parts
    expect(storageHeaders(jwt)).toEqual({ apikey: jwt, Authorization: `Bearer ${jwt}` });
  });

  it('sends a new sb_secret key as apikey only (it is not a JWT)', () => {
    expect(storageHeaders('sb_secret_abc123')).toEqual({ apikey: 'sb_secret_abc123' });
  });
});
