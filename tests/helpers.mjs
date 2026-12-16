import { Readable } from 'node:stream';
import { createRitualsServer } from '../server.mjs';
import { platform } from '../packages/server/platform.mjs';
import { readFile, readdir } from 'node:fs/promises';
import { strict as assert } from 'node:assert';

// Run the same request listener with streams. Never opens a port or calls payment providers.
export async function harness(t, channels = {}, path = ':memory:') {
  const app = platform({ path, env: {}, channels });
  await app.ready;
  const server = createRitualsServer({ calendar: app, apiKey: '', env: {} });
  t.after(() => app.store.db.close());
  const request = server.listeners('request')[0];
  const host = 'localhost:8001',
    origin = 'http://' + host;
  function client() {
    let cookie = '';
    return async (route, input, status = 200, extra = {}) => {
      const headers = { host, origin, cookie, 'content-type': 'application/json', ...extra };
      const data = typeof input === 'string' ? input : JSON.stringify(input);
      const req = Object.assign(Readable.from(data ? [Buffer.from(data)] : []), {
        url: route.startsWith('/') ? route : '/api/calendar/' + route,
        headers,
        method: data ? 'POST' : 'GET',
        socket: { remoteAddress: 'local' },
      });
      const res = {
        headers: {},
        setHeader(k, v) {
          this.headers[k] = v;
        },
        writeHead(code, h) {
          this.code = code;
          Object.assign(this.headers, h);
        },
        end(b) {
          this.body = b;
        },
      };
      await request(req, res);
      if (res.headers['Set-Cookie']) cookie = res.headers['Set-Cookie'].split(';')[0];
      assert.equal(res.code, status, route + ' ' + res.code + ' ' + String(res.body).slice(0, 160));
      return res.headers['Content-Type'].startsWith('application/json') ? JSON.parse(res.body) : res.body;
    };
  }
  return { app, client };
}

// Use existing, visually unrelated files only in disposable test databases.
export async function fixture(store) {
  const dir = new URL('../assets/calendars/', import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.jpg')).slice(0, 12);
  const ids = [];
  for (const f of files) ids.push(await store.asset(await readFile(new URL(f, dir))));
  for (const c of store.catalog().collections) {
    if (c.source) continue;
    for (const s of c.slots)
      store.run('UPDATE calendar_templates SET asset=?,approved=1 WHERE id=?', ids[s.month - 1], s.id);
    store.publish(c.id, 'live');
  }
}
