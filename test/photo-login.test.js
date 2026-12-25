import { afterEach, expect, it, vi } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import worker, { Handoff } from '../worker/index.js';
import { parseToken } from '../packages/redact/github.js';

const host = 'https://oop-photo-login.aedjaeger.workers.dev';
const origin = 'https://hydrantenjaeger.de';
const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const env = { CLIENT_ID: 'test', CLIENT_SECRET: 'private', HANDOFF: {
  idFromName: id => id,
  get(id) {
    if (!this[id]) {
      const storage = Object.assign(new Map(), {
        setAlarm() {}, transaction(fn) { return fn(this); }, put(k,v) { this.set(k,v); }, deleteAll() { this.clear(); }
      });
      const object = new Handoff({ storage });
      this[id] = { fetch: (url, init) => object.fetch(new Request(url, init)) };
    }
    return this[id];
  }
} };
const post = (path, body, Origin = origin) => worker.fetch(new Request(host + path, {
  method: 'POST', headers: { Origin, 'Content-Length': String(body.length) }, body
}), env);
async function begin() {
  const start = await post('/begin', 'challenge=' + challenge);
  const cookie = start.headers.get('Set-Cookie').split(';')[0];
  const state = cookie.split('=')[1].split('.')[0];
  expect(await start.text()).toContain('code_challenge=' + challenge + '&code_challenge_method=S256');
  return (params, value = state) => worker.fetch(new Request(host + '/callback?state=' + value + '&' + params, { headers: { cookie } }), env);
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('binds state, PKCE and origin, returns only a short-lived user token once', async () => {
  expect((await post('/begin', 'challenge=' + challenge, 'https://example.org')).status).toBe(403);
  const callback = await begin();
  expect((await callback('code=testcode','wrong')).status).toBe(403);
  const redirect = await callback('code=testcode');
  expect(redirect.headers.get('Location')).toBe(origin + '/#photo-return');
  expect((await post('/finish','x'.repeat(43))).status).toBe(202);
  const token = 'ghu_' + 'a'.repeat(36);
  expect(parseToken(token)).toBe(token);
  const exchange = vi.fn(async () => Response.json({ access_token: token, expires_in: 28800, refresh_token: 'unused' }));
  vi.stubGlobal('fetch', exchange);
  const result = await post('/finish',verifier);
  expect(await result.json()).toEqual({ access_token: token, expires_in: 28800 });
  expect(exchange.mock.calls[0][1].body.get('code_verifier')).toBe(verifier);
  expect((await post('/finish',verifier)).status).toBe(202);
});
it('handles denial and expiry without exchanging codes', async () => {
  vi.useFakeTimers();
  const callback = await begin();
  await callback('error=access_denied');
  expect((await post('/finish',verifier)).status).toBe(403);
  await callback('code=testcode');
  vi.advanceTimersByTime(180001);
  expect((await post('/finish',verifier)).status).toBe(202);
});
