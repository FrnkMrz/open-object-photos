// One short-lived authorization code per PKCE challenge. No photo data or
// access/refresh tokens in durable storage. The original PWA holds the verifier.
const app = 'https://hydrantenjaeger.de';
const host = 'https://oop-photo-login.aedjaeger.workers.dev';
const callback = host + '/callback';
const key = /^[a-zA-Z0-9_-]{43}$/;
const headers = {
  'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Access-Control-Allow-Origin': app, 'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'Content-Type'
};
function reply(status, data = {}) { return Response.json(data, { status, headers }); }
function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
function random() { return encode(crypto.getRandomValues(new Uint8Array(32))); }
const cookie = (value, age) => '__Host-oop=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age;
const redirectHome = () => new Response(null, { status: 303, headers: {
  ...headers, Location: app + '/#photo-return', 'Set-Cookie': cookie('', 0)
} });

export class Handoff {
  constructor(ctx) { this.storage = ctx.storage; }
  async fetch(request) {
    if (request.method === 'POST') {
      const code = await request.text();
      await this.storage.setAlarm(Date.now() + 180000);
      await this.storage.put('pending', { code, until: Date.now() + 180000 });
      return reply(200);
    }
    const pending = await this.storage.transaction(async txn => {
      const item = await txn.get('pending');
      if (item) await txn.delete('pending');
      return item;
    });
    if (!pending || pending.until <= Date.now()) return reply(202);
    return reply(200, { code: pending.code });
  }
  async alarm() { await this.storage.deleteAll(); }
}

function mailbox(env, challenge) {
  return env.HANDOFF.get(env.HANDOFF.idFromName(challenge));
}

async function handle(request, env) {
  const url = new URL(request.url);
  if (url.origin !== host) return reply(404);
  if (url.pathname === '/health') return reply(200, { configured: Boolean(env.CLIENT_ID && env.CLIENT_SECRET) });
  if (url.pathname === '/callback' && request.method === 'GET') {
    const [state, challenge] = (request.headers.get('Cookie')?.match(/(?:^|; )__Host-oop=([^;]+)/)?.[1] || '').split('.');
    if (!key.test(state) || !key.test(challenge) || state !== url.searchParams.get('state')) return reply(403);
    const code = url.searchParams.get('code');
    const result = code && /^[a-zA-Z0-9_-]{8,256}$/.test(code) ? code : '';
    await mailbox(env, challenge).fetch('https://handoff/', { method: 'POST', body: result });
    return redirectHome();
  }
  if (request.headers.get('Origin') !== app) return reply(403);
  if (request.method === 'OPTIONS') return reply(200);
  if (request.method !== 'POST' || Number(request.headers.get('Content-Length') || Infinity) > 1024) return reply(400);
  if (!env.CLIENT_ID || !env.CLIENT_SECRET) return reply(503);
  if (url.pathname === '/begin') {
    const challenge = new URLSearchParams(await request.text()).get('challenge');
    if (!key.test(challenge)) return reply(400);
    const state = random();
    const authorize = new URL('https://github.com/login/oauth/authorize');
    authorize.search = new URLSearchParams({ client_id: env.CLIENT_ID, redirect_uri: callback, state,
      code_challenge: challenge, code_challenge_method: 'S256' });
    // Finish the form navigation before opening GitHub so the app's form CSP
    // can remain restricted to this endpoint.
    const nonce = random();
    return new Response(`<!doctype html><meta charset="utf-8"><title>GitHub</title><script nonce="${nonce}">location.replace(${JSON.stringify(authorize.href)})</script>`,
      { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': cookie(state + '.' + challenge, 600),
        'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; script-src 'nonce-" + nonce + "'" } });
  }
  if (url.pathname !== '/finish') return reply(404);
  const verifier = await request.text();
  if (!key.test(verifier)) return reply(400);
  const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const result = await mailbox(env, challenge).fetch('https://handoff/');
  if (result.status !== 200) return reply(202);
  const { code } = await result.json();
  if (!code) return reply(403);
  const body = new URLSearchParams({ client_id: env.CLIENT_ID, client_secret: env.CLIENT_SECRET,
    code, redirect_uri: callback, code_verifier: verifier }).toString();
  let exchange;
  try {
    exchange = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST', redirect: 'manual', body, headers: {
        Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'open-object-photos'
      }
    });
  } catch { return reply(502, { error: 'exchange_unreachable' }); }
  // Never forward GitHub's body, which can contain credentials.
  if (!exchange.ok) return reply(502, { error: 'exchange_http', status: exchange.status });
  let token;
  try { token = await exchange.json(); }
  catch { return reply(502, { error: 'exchange_format' }); }
  if (!/^ghu_[a-zA-Z0-9_]{20,255}$/.test(token.access_token) || !(token.expires_in > 0 && token.expires_in <= 28800)) return reply(403);
  return reply(200, { access_token: token.access_token, expires_in: token.expires_in });
}

export default { async fetch(request, env) {
  try { return await handle(request, env); } catch { return reply(502); }
} };
