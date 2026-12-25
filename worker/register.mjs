// One-time, local GitHub App Manifest flow. Run in this directory on the
// administrator's machine. Never print the credentials or write them to disk.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
const origin = 'http://127.0.0.1:48922';
const state = randomBytes(32).toString('hex');
const name = 'Open Object Photos Rollhofen';
const manifest = {
  name, url: 'https://hydrantenjaeger.de/', public: false,
  redirect_url: origin + '/created',
  callback_urls: ['https://oop-photo-login.aedjaeger.workers.dev/callback'],
  hook_attributes: { active: false, url: 'https://oop-photo-login.aedjaeger.workers.dev/disabled' },
  default_permissions: { contents: 'write', pull_requests: 'write' }
};
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; form-action https://github.com");
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  const url = new URL(req.url, origin);
  if (req.method !== 'GET' || req.headers.host !== new URL(origin).host || busy) return res.writeHead(403).end();
  if (url.pathname === '/') {
    res.end(`<h1>${name}</h1><p>Private GitHub App für ff-rollhofen. Inhalte und Pull Requests lesen und schreiben. Nur auf fotos-quelle installieren.</p>
    <form method="post" action="https://github.com/organizations/ff-rollhofen/settings/apps/new?state=${state}">
    <input type="hidden" name="manifest" value='${JSON.stringify(manifest)}'>
    <button>Registrierung bei GitHub öffnen</button></form>`);
    return;
  }
  const code = url.searchParams.get('code');
  if (url.pathname !== '/created' || url.searchParams.get('state') !== state || !code || !/^[a-zA-Z0-9_-]+$/.test(code)) return res.writeHead(400).end();
  busy = true;
  try {
    const response = await fetch('https://api.github.com/app-manifests/' + code + '/conversions', {
      method: 'POST', redirect: 'error', headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'oop-registration' }
    });
    if (!response.ok) throw new Error();
    const app = await response.json();
    if (app.owner.login !== 'ff-rollhofen' || app.name !== name || !app.client_secret || !app.client_id ||
        !/^[a-z0-9-]+$/.test(app.slug)) throw new Error();
    const task = spawn('npx', ['--yes', 'wrangler@4.177.0', 'secret', 'bulk', '--config', 'wrangler.jsonc'], {
      stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }
    });
    task.stdin.end(JSON.stringify({ CLIENT_ID: app.client_id, CLIENT_SECRET: app.client_secret }));
    await new Promise((ok, fail) => {
      task.on('error', fail);
      task.on('exit', status => status === 0 ? ok() : fail());
    });
    console.log('Registered', app.slug);
    res.writeHead(303, { Location: 'https://github.com/apps/' + app.slug + '/installations/new' }).end();
  } catch {
    console.error('Registration or Worker secret setup failed. Check GitHub and Wrangler before retrying.');
    res.writeHead(500).end('Einrichtung nicht abgeschlossen.');
  } finally { server.close(); }
});
server.listen(48922, '127.0.0.1', () => console.log(origin));
setTimeout(() => server.close(), 30 * 60 * 1000).unref();
