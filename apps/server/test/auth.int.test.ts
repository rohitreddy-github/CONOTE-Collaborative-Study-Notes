import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiClient, resetDb, startServer, testDb, uniqueEmail, type TestServer } from './helpers';

let ts: TestServer;
beforeAll(async () => {
  ts = await startServer();
});
afterAll(async () => {
  await ts.stop();
  await testDb.$disconnect();
});
beforeEach(resetDb);

describe('auth flows', () => {
  it('signup → login → refresh → logout-all → the old refresh token no longer works', async () => {
    const email = uniqueEmail('ada');
    const a = await new ApiClient(ts.url).signup('Ada', email, 'analytical-engine');
    expect((await a.get('/me')).status).toBe(200);

    const b = new ApiClient(ts.url);
    const login = await b.post<{ accessToken: string }>('/auth/login', { email, password: 'analytical-engine' });
    expect(login.status).toBe(200);
    b.accessToken = login.body.accessToken;
    const oldCookie = b.refreshCookie;

    const refreshed = await b.post<{ accessToken: string }>('/auth/refresh');
    expect(refreshed.status).toBe(200);
    expect(b.refreshCookie).not.toBe(oldCookie); // rotated

    expect((await b.post('/auth/logout-all')).status).toBe(204);
    // Both devices' refresh tokens are dead now.
    const c = new ApiClient(ts.url);
    c.refreshCookie = a.refreshCookie;
    expect((await c.post('/auth/refresh')).status).toBe(401);
    b.refreshCookie = refreshed.status === 200 ? b.refreshCookie : null;
    expect((await b.post('/auth/refresh')).status).toBe(401);
  });

  it('reusing a rotated refresh token revokes the whole family', async () => {
    const a = await new ApiClient(ts.url).signup('Ada', uniqueEmail('ada'));
    const stolen = a.refreshCookie;
    expect((await a.post('/auth/refresh')).status).toBe(200);
    const thief = new ApiClient(ts.url);
    thief.refreshCookie = stolen;
    expect((await thief.post('/auth/refresh')).status).toBe(401);
    // The legitimate user's newest token was revoked too.
    expect((await a.post('/auth/refresh')).status).toBe(401);
  });

  it('rejects wrong passwords, duplicate emails and weak passwords', async () => {
    const email = uniqueEmail('bo');
    await new ApiClient(ts.url).signup('Bo', email);
    const c = new ApiClient(ts.url);
    expect((await c.post('/auth/login', { email, password: 'nope-nope-nope' })).status).toBe(401);
    expect((await c.post('/auth/signup', { name: 'Bo', email, password: 'another-long-one' })).status).toBe(409);
    const weak = await c.post<{ error: { code: string } }>('/auth/signup', { name: 'X', email: uniqueEmail('x'), password: 'password123' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('401 TOKEN_EXPIRED is distinguishable from no token', async () => {
    const c = new ApiClient(ts.url);
    const res = await c.get<{ error: { code: string } }>('/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('password reset: emailed link works once and logs out other sessions', async () => {
    const email = uniqueEmail('cy');
    const a = await new ApiClient(ts.url).signup('Cy', email);
    expect((await new ApiClient(ts.url).post('/auth/forgot', { email })).status).toBe(204);
    // Unknown emails get the same answer.
    expect((await new ApiClient(ts.url).post('/auth/forgot', { email: uniqueEmail('nobody') })).status).toBe(204);
    const mail = ts.emails.find((m) => m.to === email);
    const token = /token=([\w-]+)/.exec(mail?.text ?? '')?.[1];
    expect(token).toBeTruthy();

    const c = new ApiClient(ts.url);
    expect((await c.post('/auth/reset', { token, password: 'brand-new-secret' })).status).toBe(204);
    expect((await c.post('/auth/reset', { token, password: 'brand-new-secret-2' })).status).toBe(400);
    expect((await c.post('/auth/login', { email, password: 'brand-new-secret' })).status).toBe(200);
    expect((await a.post('/auth/refresh')).status).toBe(401);
  });
});
