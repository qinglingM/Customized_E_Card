import { platform } from './packages/server/platform.mjs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { convertCalendarPhoto, StyleError } from './packages/server/calendar-style.mjs';

const stylePath = '/api/calendar-style';
const maxBodyBytes = 8 * 1024 * 1024;
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

function staticPath(pathname) {
  if (pathname === '/') return '/index.html';
  if (/^\/apps\/(mobile|desktop|calendar)\/$/.test(pathname)) return pathname + 'index.html';
  if (
    pathname === '/index.html' ||
    ['/apps/calendar/pay.html','/apps/calendar/pay.css','/apps/calendar/pay.mjs','/apps/calendar/paypal-sdk.mjs'].includes(pathname) ||
    /^\/apps\/calendar\/(detail|editor)-cherry\.css$/.test(pathname) ||
    /^\/assets\/studio\/(cherries|wordmark|stripes|masthead)\.webp$/.test(pathname) ||
    /^\/apps\/(mobile|desktop|calendar)\/(index\.html|main\.mjs|styles\.css|editor\.mjs|admin\.mjs|drafts\.mjs)$/.test(
      pathname,
    ) ||
    /^\/packages\/(core|browser)\/[a-z-]+\.(mjs|css)$/.test(pathname) ||
    /^\/assets\/calendars\/[a-z-]+\.(png|svg|jpg)$/.test(pathname) ||
    pathname === '/assets/fonts/catalog.json' ||
    /^\/assets\/fonts\/[a-z0-9-]+\/[a-f0-9]+\/(font\.json|preview\.svg|LICENSE\.txt|[0-9]+-[0-9]+\.(woff2|ttf|otf))$/.test(
      pathname,
    )
  )
    return pathname;
  return null;
}

function json(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new StyleError(415, 'expected_json');
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      request.resume();
      throw new StyleError(413, 'photo_too_large');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new StyleError(400, 'invalid_json');
  }
}

export function createRitualsServer({
  apiKey = process.env.DASHSCOPE_API_KEY?.trim(),
  baseUrl = process.env.DASHSCOPE_BASE_URL?.trim() || undefined,
  model = process.env.LITTLE_RITUALS_IMAGE_MODEL?.trim() || undefined,
  requestImage,
  env = process.env,
  calendar,
} = {}) {
  const styleEnabled = Boolean(apiKey);
  const publicOrigin = env.PUBLIC_ORIGIN;
  if (
    publicOrigin &&
    (!publicOrigin.startsWith('https://') || new URL(publicOrigin).origin !== publicOrigin)
  )
    throw Error('PUBLIC_ORIGIN 必须是 HTTPS 源地址');
  const app = calendar ?? platform({ env, origin: publicOrigin, styleEnabled });
  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'strict-origin');
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' blob: data:; font-src 'self' data: blob:; connect-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    const host = request.headers.host;
    if (
      publicOrigin
        ? host !== new URL(publicOrigin).host
        : !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host ?? '')
    ) {
      return json(response, 403, { error: 'local_only' });
    }
    const origin = publicOrigin || `http://${host}`;
    const url = URL.parse(request.url, origin);
    if (!url || url.origin !== origin) return json(response, 400, { error: 'invalid_url' });

    if (url.pathname.startsWith('/api/calendar/')) return app.handle(request, response, url, origin);
    if (url.pathname === stylePath) {
      if (publicOrigin && styleEnabled) {
        const u = app.auth.user(request);
        if (!u || !app.store.owned(u.id).length)
          return json(response, 403, { error: 'purchase_required' });
        try {
          app.auth.limit('ai:' + u.id, 10, 86400000);
        } catch {
          return json(response, 429, { error: 'style_rate_limited' });
        }
      }
      if (request.method !== 'POST') return json(response, 405, { error: 'method_not_allowed' });
      if (request.headers.origin && request.headers.origin !== origin) {
        return json(response, 403, { error: 'origin_not_allowed' });
      }
      if (!styleEnabled) return json(response, 503, { error: 'style_unavailable' });

      const client = new AbortController();
      response.once('close', () => client.abort());
      try {
        const input = await readJson(request);
        const result = await convertCalendarPhoto(input, {
          apiKey,
          baseUrl,
          model,
          requestImage,
          signal: AbortSignal.any([client.signal, AbortSignal.timeout(110_000)]),
        });
        if (!response.destroyed) json(response, 200, result);
      } catch (error) {
        const failure = error instanceof StyleError ? error : new StyleError(500, 'style_failed');
        if (!response.destroyed) json(response, failure.status, { error: failure.message });
      }
      return;
    }

    if (!['GET', 'HEAD'].includes(request.method))
      return json(response, 405, { error: 'method_not_allowed' });
    const path = staticPath(url.pathname);
    if (!path) return json(response, 404, { error: 'not_found' });

    try {
      let body = await readFile(new URL('.' + path, import.meta.url));
      if (path === '/apps/calendar/pay.html') {
        const nonce = randomBytes(18).toString('base64');
        const hosts = 'https://*.paypal.com https://*.paypalobjects.com https://pay.google.com';
        response.setHeader('Referrer-Policy', 'no-referrer');
        response.setHeader('Content-Security-Policy', [
          "default-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
          "script-src 'self' 'nonce-" + nonce + "' " + hosts,
          "style-src 'self' 'unsafe-inline' " + hosts,
          "frame-src 'self' " + hosts,
          "connect-src 'self' " + hosts + ' https://www.google.com https://accounts.google.com',
          "img-src 'self' data: " + hosts + ' https://www.gstatic.com',
          "form-action 'self' https://*.paypal.com",
        ].join('; '));
        body = body.toString().replace('__PAY_NONCE__', nonce);
      }
      if (/^\/apps\/(mobile|desktop|calendar)\/index\.html$/.test(path))
        body = body
          .toString()
          .replace('</head>', '<meta name="calendar-service" content="online"></head>');
      if (styleEnabled && /^\/apps\/(mobile|desktop|calendar)\/index\.html$/.test(path)) {
        body = body
          .toString('utf8')
          .replace('</head>', `<meta name="calendar-style-endpoint" content="${stylePath}">\n  </head>`);
      }
      response.writeHead(200, {
        'Content-Type': contentTypes[extname(path)],
        'Cache-Control': path === '/apps/calendar/pay.html' ? 'private, no-store' : /^\/assets\/fonts\/[a-z0-9-]+\/[a-f0-9]+\//.test(path)
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch {
      json(response, 404, { error: 'not_found' });
    }
  });
  server.once('close', () => app.store.db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 8001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('请输入有效的本地端口');
  process.umask(0o077);
  if (!process.env.PAYMENT_PROVIDER && (process.env.PAYMENT_MODE || 'off') === 'off')
    process.env.PAYMENT_PROVIDER = 'paypal';
  if (!process.env.CALENDAR_DATA_DIR)
    console.warn('临时数据库，重启后清空。持久化请配置 CALENDAR_DATA_DIR。');
  createRitualsServer().listen(
    port,
    process.env.PUBLIC_ORIGIN ? process.env.BIND_HOST || '127.0.0.1' : '127.0.0.1',
    () => {
      console.log(`Little Rituals is ready at http://127.0.0.1:${port}/`);
    },
  );
}
